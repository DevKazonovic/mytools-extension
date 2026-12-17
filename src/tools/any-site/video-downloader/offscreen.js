import { parseDash } from './dash.js'
import { parseHls } from './hls.js'
import { audioStsd, avcStsd, parseFragments, parseInit, readBoxes, writeMp4 } from './mp4.js'
import { demuxTs, isPackedAudio, isTs, packedAudio, readSps, tsState } from './ts.js'

const LIMIT = 6
const running = new Map()
const recordings = new Map()
const saved = new Map()
const keys = new Map()

class ProtectedError extends Error {
  constructor() {
    super('This video is protected (DRM), so it can’t be saved.')
    this.protected = true
  }
}

class HttpError extends Error {
  constructor(status) {
    super(`The server answered ${status} for a piece of the video.`)
    this.status = status
  }
}

function tell(type, fields) {
  return chrome.runtime.sendMessage({ type: `video-downloader:${type}`, ...fields }).catch(() => undefined)
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    }, { once: true })
  })
}

async function load(url, { range = null, signal = null, text = false, attempts = 4 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal, credentials: 'include', cache: 'no-store', headers: range ? { Range: `bytes=${range.start}-${range.end}` } : {} })
      if (!response.ok) throw new HttpError(response.status)
      if (text) return await response.text()
      const bytes = new Uint8Array(await response.arrayBuffer())
      return range && response.status === 200 ? bytes.slice(range.start, range.end + 1) : bytes
    } catch (error) {
      if (signal?.aborted) throw signal.reason
      const retry = !(error instanceof HttpError) || error.status >= 500 || error.status === 408 || error.status === 429
      if (!retry || attempt >= attempts) throw error
      await sleep(500 * 3 ** (attempt - 1), signal)
    }
  }
}

async function ordered(items, fetchOne, handle) {
  const pending = new Map()
  let started = 0
  for (let index = 0; index < items.length; index += 1) {
    while (started < items.length && started < index + LIMIT) {
      const promise = fetchOne(items[started])
      promise.catch(() => undefined)
      pending.set(started, promise)
      started += 1
    }
    const value = await pending.get(index)
    pending.delete(index)
    await handle(value, items[index])
  }
}

function hex(text) {
  const clean = text.replace(/^0x/i, '').padStart(32, '0')
  return Uint8Array.from(clean.match(/../g), (pair) => parseInt(pair, 16))
}

async function decrypt(bytes, segment, signal) {
  const { key } = segment
  if (!key) return bytes
  if (key.method !== 'AES-128' || key.format !== 'identity' || !key.url) throw new ProtectedError()
  if (!keys.has(key.url)) {
    const loading = load(key.url, { signal }).then((raw) => crypto.subtle.importKey('raw', raw, 'AES-CBC', false, ['decrypt']))
    loading.catch(() => keys.delete(key.url))
    keys.set(key.url, loading)
  }
  const iv = key.iv ? hex(key.iv) : new Uint8Array(16)
  if (!key.iv) new DataView(iv.buffer).setUint32(12, segment.sequence)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, await keys.get(key.url), bytes))
}

function progressOf(job) {
  const state = { bytes: 0, done: 0, total: 0, seconds: 0 }
  const recent = []
  let last = 0
  let trailing = 0
  const send = (force) => {
    const now = Date.now()
    clearTimeout(trailing)
    if (!force && now - last < 400) {
      trailing = setTimeout(() => send(true), 400 - (now - last))
      return
    }
    last = now
    while (recent.length && recent[0][0] < now - 3000) recent.shift()
    const speed = recent.reduce((sum, [, count]) => sum + count, 0) / 3
    tell('progress', { job: { id: job.id, state: 'running', bytes: state.bytes, progress: state.total ? state.done / state.total : null, speed, seconds: state.seconds } })
  }
  return {
    state,
    bytes(count) {
      state.bytes += count
      recent.push([Date.now(), count])
      send(false)
    },
    step(seconds) {
      state.done += 1
      state.seconds += seconds
      send(false)
    },
    send,
  }
}

class Track {
  constructor(kind, timescale) {
    Object.assign(this, { kind, timescale, width: 0, height: 0, stsd: null, durations: [], ctos: [], sizes: [], keys: [], chunks: [], lead: 0, mediaTime: 0 })
  }

  add(samples, time) {
    if (!samples.length) return
    let size = 0
    for (const sample of samples) {
      this.durations.push(sample.duration)
      this.ctos.push(sample.cto)
      this.sizes.push(sample.data.length)
      this.keys.push(sample.key)
      size += sample.data.length
    }
    this.chunks.push({ blob: new Blob(samples.map((sample) => sample.data)), samples: samples.length, size, time })
  }

  addChunk(chunk, time) {
    for (let index = 0; index < chunk.sizes.length; index += 1) {
      this.durations.push(chunk.durations[index])
      this.ctos.push(chunk.ctos[index])
      this.sizes.push(chunk.sizes[index])
      this.keys.push(chunk.keys[index])
    }
    this.chunks.push({ blob: chunk.blob, samples: chunk.sizes.length, size: chunk.size, time })
  }
}

class TsVideo {
  constructor() {
    this.track = new Track('video', 90000)
    this.last = null
    this.shift = 0
    this.delta = 3003
    this.first = null
  }

  add(samples, time) {
    const list = []
    for (const sample of samples) {
      if (this.last === null && !sample.key) continue
      let dts = sample.dts + this.shift
      let pts = sample.pts + this.shift
      if (this.last === null) this.first = { dts, pts }
      else {
        while (dts < this.last - 2 ** 32) {
          dts += 2 ** 33
          pts += 2 ** 33
          this.shift += 2 ** 33
        }
        let delta = dts - this.last
        if (delta <= 0 || delta > 90000 * 5) {
          const fix = this.last + this.delta - dts
          this.shift += fix
          dts += fix
          pts += fix
          delta = this.delta
        }
        if (list.length) list[list.length - 1].duration = delta
        else this.track.durations[this.track.durations.length - 1] = delta
        this.delta = delta
      }
      list.push({ duration: this.delta, cto: pts - dts, key: sample.key, data: sample.data })
      this.last = dts
    }
    this.track.add(list, time)
  }

  part(state) {
    const info = readSps(state.sps)
    Object.assign(this.track, { stsd: avcStsd(state.sps, state.pps, info), width: info.width, height: info.height })
    return { track: this.track, start: this.first.pts / 90000, mediaTime: this.first.pts - this.first.dts }
  }
}

class TsAudio {
  constructor(config) {
    this.config = config
    this.track = new Track('audio', config.sampleRate)
    this.start = null
  }

  add(frames, pts, time) {
    if (!frames.length) return
    this.start ??= pts ?? 0
    this.track.add(frames.map((data) => ({ duration: this.config.frameSamples, cto: 0, key: true, data })), time)
  }

  part() {
    this.track.stsd = audioStsd(this.config)
    return { track: this.track, start: this.start / 90000, mediaTime: 0 }
  }
}

class FragmentTrack {
  constructor(info) {
    this.track = new Track(info.kind, info.timescale)
    Object.assign(this.track, { stsd: info.stsd, width: info.width, height: info.height })
    this.first = null
  }

  add(samples, time) {
    if (!samples.length) return
    this.first ??= samples[0]
    this.track.add(samples, time)
  }

  addChunk(chunk, time) {
    this.first ??= { dts: chunk.dts, cto: chunk.ctos[0] }
    this.track.addChunk(chunk, time)
  }

  part() {
    return { track: this.track, start: (this.first.dts + this.first.cto) / this.track.timescale, mediaTime: this.first.cto }
  }
}

function assemble(parts) {
  const used = parts.filter((part) => part.track.sizes.length).sort((a, b) => (a.track.kind === 'video' ? 0 : 1) - (b.track.kind === 'video' ? 0 : 1))
  if (!used.length) throw new Error('No video data came in, so there is nothing to save.')
  const start = Math.min(...used.map((part) => part.start))
  for (const part of used) {
    part.track.lead = Math.max(0, part.start - start)
    part.track.mediaTime = Math.max(0, part.mediaTime)
  }
  return writeMp4(used.map((part) => part.track))
}

class Rendition {
  constructor(url, role, context) {
    Object.assign(this, { url, role, context, state: tsState(), mode: null, video: null, audio: null, fragments: new Map(), init: null, initUrl: null, times: new Map(), raw: [], clock: 0, last: -1 })
  }

  async run() {
    const { signal, progress } = this.context
    let playlist = parseHls(await load(this.url, { signal, text: true }), this.url)
    if (playlist.master) throw new Error('This playlist only points to other playlists.')
    if (playlist.protected) throw new ProtectedError()
    if (!playlist.live) {
      progress.state.total += playlist.segments.length
      await this.take(playlist.segments)
      return
    }
    this.context.live = true
    let segments = playlist.segments.slice(-3)
    let failures = 0
    while (!this.context.stopped) {
      await this.take(segments.filter((segment) => segment.sequence > this.last))
      if (!playlist.live || this.context.stopped) break
      try {
        await sleep(Math.max(1000, playlist.targetDuration * 500), this.context.wait)
      } catch {
        break
      }
      try {
        playlist = parseHls(await load(this.url, { signal, text: true, attempts: 2 }), this.url)
        segments = playlist.segments
        failures = 0
      } catch (error) {
        if (signal.aborted) throw error
        failures += 1
        if (failures >= 8) {
          this.context.note = 'The stream stopped answering, so the recording ends there.'
          break
        }
      }
    }
  }

  async take(segments) {
    const { signal, progress } = this.context
    await ordered(
      segments,
      async (segment) => {
        try {
          const bytes = await load(segment.url, { range: segment.range, signal, attempts: this.context.live ? 2 : 4 })
          progress.bytes(bytes.length)
          return await decrypt(bytes, segment, signal)
        } catch (error) {
          if (this.context.live && !signal.aborted && error instanceof HttpError) return null
          throw error
        }
      },
      async (bytes, segment) => {
        if (bytes) await this.handle(bytes, segment)
        this.last = segment.sequence
        this.clock += segment.duration
        progress.step(this.role === 'main' ? segment.duration : 0)
      },
    )
  }

  async handle(bytes, segment) {
    const time = this.clock
    this.mode ??= segment.map ? 'fmp4' : isTs(bytes) ? 'ts' : isPackedAudio(bytes) ? 'packed' : 'unknown'
    if (this.mode === 'fmp4') {
      if (this.initUrl !== segment.map.url) {
        const init = parseInit(await load(segment.map.url, { range: segment.map.range, signal: this.context.signal }))
        if (init.tracks.some((track) => track.protected)) throw new ProtectedError()
        this.init = init
        this.initUrl = segment.map.url
        for (const track of init.tracks) if (track.kind !== 'other' && !this.fragments.has(track.id)) this.fragments.set(track.id, new FragmentTrack(track))
      }
      for (const [id, samples] of parseFragments(bytes, this.init, this.times)) this.fragments.get(id)?.add(samples, time)
    } else if (this.mode === 'ts') {
      const out = demuxTs(bytes, this.state)
      if (this.raw.length || this.state.video === 'hevc' || ['latm', 'ac3', 'eac3'].includes(this.state.audio)) {
        this.raw.push(new Blob([bytes]))
        return
      }
      if (out.video.length && !this.context.audioOnly) (this.video ??= new TsVideo()).add(out.video, time)
      if (out.audio.length && this.state.audioConfig) (this.audio ??= new TsAudio(this.state.audioConfig)).add(out.audio, out.audioPts, time)
    } else if (this.mode === 'packed') {
      const frames = packedAudio(bytes, this.state)
      if (frames.length) (this.audio ??= new TsAudio(this.state.audioConfig)).add(frames, 0, time)
    } else throw new Error('This stream uses a format MyTools can’t read yet. Use Record mode instead.')
  }

  parts() {
    const list = [...this.fragments.values()].filter((fragment) => fragment.first).map((fragment) => fragment.part())
    if (this.video?.track.sizes.length && this.state.sps && this.state.pps) list.push(this.video.part(this.state))
    if (this.audio?.track.sizes.length) list.push(this.audio.part())
    return list
  }
}

async function runHls(job, context) {
  const top = parseHls(await load(job.url, { signal: context.signal, text: true }), job.url)
  let main = job.url
  let audio = null
  if (top.master) {
    if (top.protected) throw new ProtectedError()
    const byQuality = [...top.variants].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)
    const variant = (job.audioOnly ? byQuality.at(-1) : byQuality.find((each) => each.url === job.choice)) ?? byQuality[0]
    main = variant.url
    const group = variant.audio ? top.media.filter((media) => media.type === 'AUDIO' && media.group === variant.audio && media.url) : []
    audio = (group.find((media) => media.isDefault) ?? group[0])?.url ?? null
  }
  const renditions = []
  if (!(job.audioOnly && audio)) renditions.push(new Rendition(main, 'main', context))
  if (audio) renditions.push(new Rendition(audio, 'audio', context))
  let failure = null
  await Promise.all(renditions.map((rendition) => rendition.run().catch((error) => {
    failure ??= error
    if (context.live) context.halt()
    else context.abort()
  })))
  if (failure) {
    const recorded = renditions.some((rendition) => rendition.parts().length)
    if (!context.live || context.canceled || failure.protected || !recorded) throw failure
    context.note = `The stream stopped with an error, so the file ends there: ${failure.message}`
  }
  const raw = renditions.find((rendition) => rendition.raw.length)
  if (raw) return { blob: new Blob(raw.raw, { type: 'video/mp2t' }), extension: 'ts' }
  const separate = renditions.some((rendition) => rendition.role === 'audio')
  let parts = renditions.flatMap((rendition) => rendition.parts().filter((part) => !(separate && rendition.role === 'main' && part.track.kind === 'audio')))
  if (job.audioOnly) parts = parts.filter((part) => part.track.kind === 'audio')
  return { blob: assemble(parts), extension: job.audioOnly ? 'm4a' : 'mp4' }
}

async function representationParts(representation, counted, context) {
  const { signal, progress } = context
  let init = representation.init ? parseInit(await load(representation.init.url, { range: representation.init.range, signal })) : null
  const tracks = new Map()
  const times = new Map()
  let clock = 0
  await ordered(
    representation.segments,
    async (segment) => {
      const bytes = await load(segment.url, { range: segment.range, signal })
      progress.bytes(bytes.length)
      return bytes
    },
    async (bytes, segment) => {
      init ??= parseInit(bytes)
      if (init.tracks.some((track) => track.protected)) throw new ProtectedError()
      for (const track of init.tracks) if (track.kind !== 'other' && !tracks.has(track.id)) tracks.set(track.id, new FragmentTrack(track))
      const samples = parseFragments(bytes, init, times)
      if (representation.single && !samples.size) throw new Error('This stream is one plain MP4 file MyTools can’t split. Use Record mode instead.')
      for (const [id, list] of samples) tracks.get(id)?.add(list, clock)
      clock += segment.duration
      progress.step(counted ? segment.duration : 0)
    },
  )
  return [...tracks.values()].filter((track) => track.first).map((track) => track.part())
}

async function runDash(job, context) {
  const manifest = parseDash(await load(job.url, { signal: context.signal, text: true }), job.url)
  if (manifest.protected) throw new ProtectedError()
  if (manifest.live) throw new Error('Live DASH streams can’t be saved directly. Use Record mode while the stream plays.')
  const byQuality = [...manifest.video].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)
  const video = job.audioOnly ? null : (byQuality.find((each) => each.id === job.choice) ?? byQuality[0] ?? null)
  const audio = [...manifest.audio].sort((a, b) => b.bandwidth - a.bandwidth)[0] ?? null
  const chosen = [video, audio].filter(Boolean)
  if (!chosen.length) throw new Error('This stream has no video or audio MyTools can save.')
  if (chosen.some((representation) => representation.mime.includes('webm'))) throw new Error('This stream is WebM, which MyTools can’t save yet.')
  context.progress.state.total = chosen.reduce((sum, representation) => sum + representation.segments.length, 0)
  const parts = await Promise.all(chosen.map((representation) => representationParts(representation, representation === (video ?? audio), context)))
  return { blob: assemble(parts.flat()), extension: video ? 'mp4' : 'm4a' }
}

async function start(job) {
  const controller = new AbortController()
  const wait = new AbortController()
  const context = { signal: controller.signal, wait: wait.signal, stopped: false, canceled: false, live: false, note: '', audioOnly: job.audioOnly, progress: progressOf(job) }
  context.halt = () => {
    context.stopped = true
    wait.abort(new DOMException('Stopped', 'AbortError'))
  }
  context.abort = () => controller.abort(new DOMException('Stopped after an error', 'AbortError'))
  running.set(job.id, { controller, wait, context })
  try {
    const { blob, extension } = await (job.kind === 'dash' ? runDash : runHls)(job, context)
    context.progress.send(true)
    save(job.id, blob, extension, context.note)
  } catch (error) {
    controller.abort()
    if (context.canceled) tell('progress', { job: { id: job.id, state: 'canceled' } })
    else tell('progress', { job: { id: job.id, state: 'failed', error: error?.message ?? String(error), protected: Boolean(error?.protected) } })
  } finally {
    running.delete(job.id)
  }
}

function save(jobId, blob, extension, note) {
  const url = URL.createObjectURL(blob)
  saved.set(jobId, url)
  tell('save', { jobId, url, extension, size: blob.size, note })
}

function signatureOf(info) {
  return info.tracks.map((track) => `${track.id}:${track.timescale}:${track.width}x${track.height}:${Array.from(track.stsd, (byte) => byte.toString(16)).join('')}`).join('|')
}

function concat(first, second) {
  if (!first.length) return second
  const out = new Uint8Array(first.length + second.length)
  out.set(first)
  out.set(second, first.length)
  return out
}

function chunkOf(samples) {
  const last = samples[samples.length - 1]
  return {
    dts: samples[0].dts,
    end: last.dts + last.duration,
    durations: samples.map((sample) => sample.duration),
    ctos: samples.map((sample) => sample.cto),
    keys: samples.map((sample) => sample.key),
    sizes: samples.map((sample) => sample.data.length),
    size: samples.reduce((sum, sample) => sum + sample.data.length, 0),
    blob: new Blob(samples.map((sample) => sample.data)),
  }
}

function captured(source) {
  const group = source.current
  if (!group) return 0
  const [track] = group.info.tracks
  const chunks = group.tracks.get(track?.id) ?? []
  if (!chunks.length) return 0
  return (Math.max(...chunks.map((chunk) => chunk.end)) - Math.min(...chunks.map((chunk) => chunk.dts))) / track.timescale
}

async function takeChunk(recording, { buffer, mime, data }) {
  const bytes = new Uint8Array(await (await fetch(data)).arrayBuffer())
  recording.progress.bytes(bytes.length)
  let source = recording.sources.get(buffer)
  if (!source) {
    source = { mime, pending: new Uint8Array(0), groups: new Map(), current: null, times: new Map(), unsupported: !/mp4/i.test(mime) }
    recording.sources.set(buffer, source)
  }
  if (source.unsupported) return
  const all = concat(source.pending, bytes)
  const boxes = readBoxes(all)
  let consumed = 0
  for (let index = 0; index < boxes.length; index += 1) {
    const box = boxes[index]
    if (box.type === 'moov') {
      const info = parseInit(all.subarray(box.start, box.end))
      const signature = signatureOf(info)
      if (!source.groups.has(signature)) source.groups.set(signature, { info, tracks: new Map() })
      source.current = source.groups.get(signature)
      source.times = new Map()
      if (info.tracks.some((track) => track.protected)) recording.protected = true
    } else if (box.type === 'moof') {
      const mdat = boxes[index + 1]
      if (!mdat) break
      index += 1
      if (mdat.type === 'mdat' && source.current) {
        for (const [id, samples] of parseFragments(all.subarray(box.start, mdat.end), source.current.info, source.times)) {
          if (!samples.length) continue
          const list = source.current.tracks.get(id) ?? []
          list.push(chunkOf(samples))
          source.current.tracks.set(id, list)
        }
      }
    }
    consumed = boxes[index].end
  }
  source.pending = all.slice(consumed)
  recording.progress.state.seconds = Math.max(0, ...[...recording.sources.values()].map(captured))
  recording.progress.send(false)
}

function recordingParts(recording) {
  const best = {}
  for (const source of recording.sources.values()) {
    const groups = [...source.groups.values()]
    const length = (group) => [...group.tracks.values()].flat().reduce((sum, chunk) => sum + (chunk.end - chunk.dts), 0)
    const group = groups.sort((a, b) => length(b) - length(a))[0]
    if (!group) continue
    for (const info of group.info.tracks) {
      if (info.kind === 'other' || info.protected) continue
      const builder = new FragmentTrack(info)
      let end = -Infinity
      let seconds = 0
      for (const chunk of (group.tracks.get(info.id) ?? []).sort((a, b) => a.dts - b.dts)) {
        if (chunk.dts < end - 1) continue
        builder.addChunk(chunk, chunk.dts / info.timescale)
        end = chunk.end
        seconds += (chunk.end - chunk.dts) / info.timescale
      }
      if (builder.first && seconds > (best[info.kind]?.seconds ?? 0)) best[info.kind] = { part: builder.part(), seconds }
    }
  }
  return [best.video, best.audio].filter(Boolean).map((entry) => entry.part)
}

async function finishRecording(jobId) {
  const recording = recordings.get(jobId)
  if (!recording) return
  try {
    await recording.queue
    const parts = recordingParts(recording).filter((part) => !recording.audioOnly || part.track.kind === 'audio')
    if (!parts.length) {
      if (recording.protected) throw new ProtectedError()
      if ([...recording.sources.values()].some((source) => source.unsupported)) throw new Error('This player sends WebM video, which Record mode can’t save yet.')
      throw new Error('MyTools caught no video data. Start recording, play the video, then press Stop and save.')
    }
    recording.progress.send(true)
    save(jobId, assemble(parts), parts.some((part) => part.track.kind === 'video') ? 'mp4' : 'm4a', '')
  } catch (error) {
    tell('progress', { job: { id: jobId, state: 'failed', error: error?.message ?? String(error), protected: Boolean(error?.protected) } })
  } finally {
    recordings.delete(jobId)
  }
}

async function analyze(item) {
  if (item.kind === 'hls') {
    const top = parseHls(await load(item.url, { text: true, attempts: 2 }), item.url)
    if (!top.master) return { qualities: [], children: [], duration: top.duration, live: top.live, protected: top.protected, bandwidth: 0 }
    const sorted = [...top.variants].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)
    let playlist = null
    try {
      playlist = sorted[0] ? parseHls(await load(sorted[0].url, { text: true, attempts: 2 }), sorted[0].url) : null
    } catch {
      playlist = null
    }
    return {
      qualities: sorted.map((variant) => ({ choice: variant.url, height: variant.height, bandwidth: variant.bandwidth })),
      children: [...top.variants.map((variant) => variant.url), ...top.media.flatMap((media) => (media.url ? [media.url] : []))],
      duration: playlist?.duration ?? null,
      live: Boolean(playlist?.live),
      protected: top.protected || Boolean(playlist?.protected),
    }
  }
  const manifest = parseDash(await load(item.url, { text: true, attempts: 2 }), item.url)
  const sorted = [...manifest.video].sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)
  const webm = [...manifest.video, ...manifest.audio].some((representation) => representation.mime.includes('webm'))
  return {
    qualities: sorted.map((representation) => ({ choice: representation.id, height: representation.height, bandwidth: representation.bandwidth + (manifest.audio[0]?.bandwidth ?? 0) })),
    children: [],
    duration: manifest.duration || null,
    live: manifest.live,
    protected: manifest.protected,
    audio: manifest.audio.length > 0,
    unsupported: webm ? 'This stream is WebM, which MyTools can’t save yet.' : manifest.live ? 'Live DASH streams can only be saved with Record mode.' : '',
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const job = running.get(message?.jobId)
  switch (message?.type) {
    case 'video-downloader:inspect':
      analyze(message.item).then(
        (info) => respond({ info }),
        (error) => respond({ error: error?.message ?? String(error), protected: Boolean(error?.protected) }),
      )
      return true
    case 'video-downloader:start':
      start(message.job)
      break
    case 'video-downloader:abort':
      if (job) {
        job.context.canceled = true
        job.controller.abort(new DOMException('Canceled', 'AbortError'))
      }
      if (recordings.delete(message.jobId)) tell('progress', { job: { id: message.jobId, state: 'canceled' } })
      break
    case 'video-downloader:finish':
      job?.context.halt()
      if (recordings.has(message.jobId)) finishRecording(message.jobId)
      break
    case 'video-downloader:record-start':
      recordings.set(message.job.id, { sources: new Map(), protected: false, audioOnly: Boolean(message.job.audioOnly), queue: Promise.resolve(), progress: progressOf(message.job) })
      break
    case 'video-downloader:chunk': {
      const recording = recordings.get(message.jobId)
      if (recording) recording.queue = recording.queue.then(() => takeChunk(recording, message)).catch((error) => console.warn('MyTools could not read a piece of the recording.', error))
      break
    }
    case 'video-downloader:release':
      if (saved.has(message.jobId)) {
        URL.revokeObjectURL(saved.get(message.jobId))
        saved.delete(message.jobId)
      }
      break
  }
  return undefined
})
