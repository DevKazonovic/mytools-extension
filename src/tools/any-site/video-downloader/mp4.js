const ascii = (text) => [...text].map((letter) => letter.charCodeAt(0))
const u16 = (value) => [(value >> 8) & 255, value & 255]
const u32 = (value) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
const u64 = (value) => [...u32(Math.floor(value / 2 ** 32)), ...u32(value % 2 ** 32)]
const zeros = (count) => new Array(count).fill(0)
const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(u32)

function bytesOf(parts) {
  const arrays = parts.map((part) => (part instanceof Uint8Array ? part : Uint8Array.from(part)))
  const out = new Uint8Array(arrays.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of arrays) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function box(type, ...parts) {
  const body = bytesOf(parts)
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(ascii(type), 4)
  out.set(body, 8)
  return out
}

function full(type, version, flags, ...parts) {
  return box(type, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...parts)
}

function table(type, version, entries, width, write) {
  const out = new Uint8Array(16 + entries.length * width)
  const view = new DataView(out.buffer)
  view.setUint32(0, out.length)
  out.set(ascii(type), 4)
  view.setUint32(8, version << 24)
  view.setUint32(12, entries.length)
  entries.forEach((entry, index) => write(view, 16 + index * width, entry))
  return out
}

function runs(values) {
  const list = []
  for (const value of values) {
    const last = list[list.length - 1]
    if (last && last[1] === value) last[0] += 1
    else list.push([1, value])
  }
  return list
}

export function readBoxes(bytes, start = 0, end = bytes.length) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const list = []
  let at = start
  while (at + 8 <= end) {
    let size = view.getUint32(at)
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7])
    let header = 8
    if (size === 1) {
      if (at + 16 > end) break
      size = Number(view.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    if (size < header || at + size > end) break
    list.push({ type, start: at, end: at + size, body: at + header })
    at += size
  }
  return list
}

function child(bytes, parent, type) {
  return readBoxes(bytes, parent.body, parent.end).find((box) => box.type === type) ?? null
}

function descend(bytes, parent, ...types) {
  return types.reduce((current, type) => current && child(bytes, current, type), parent)
}

export function parseInit(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const moov = readBoxes(bytes).find((box) => box.type === 'moov')
  if (!moov) throw new Error('The stream has no MP4 header.')
  const trex = new Map()
  const mvex = child(bytes, moov, 'mvex')
  if (mvex) {
    for (const each of readBoxes(bytes, mvex.body, mvex.end).filter((box) => box.type === 'trex')) {
      const at = each.body + 4
      trex.set(view.getUint32(at), { duration: view.getUint32(at + 8), size: view.getUint32(at + 12), flags: view.getUint32(at + 16) })
    }
  }
  const tracks = []
  for (const trak of readBoxes(bytes, moov.body, moov.end).filter((box) => box.type === 'trak')) {
    const tkhd = child(bytes, trak, 'tkhd')
    const mdia = child(bytes, trak, 'mdia')
    const mdhd = mdia && child(bytes, mdia, 'mdhd')
    const hdlr = mdia && child(bytes, mdia, 'hdlr')
    const stsd = mdia && descend(bytes, mdia, 'minf', 'stbl', 'stsd')
    if (!tkhd || !mdhd || !hdlr || !stsd) continue
    const id = view.getUint32(tkhd.body + (bytes[tkhd.body] === 1 ? 20 : 12))
    const handler = String.fromCharCode(...bytes.subarray(hdlr.body + 8, hdlr.body + 12))
    const format = readBoxes(bytes, stsd.body + 8, stsd.end)[0]?.type ?? ''
    tracks.push({
      id,
      kind: handler === 'vide' ? 'video' : handler === 'soun' ? 'audio' : 'other',
      timescale: view.getUint32(mdhd.body + (bytes[mdhd.body] === 1 ? 20 : 12)),
      width: view.getUint32(tkhd.end - 8) >>> 16,
      height: view.getUint32(tkhd.end - 4) >>> 16,
      stsd: bytes.slice(stsd.start, stsd.end),
      format,
      protected: format === 'encv' || format === 'enca',
      defaults: trex.get(id) ?? { duration: 0, size: 0, flags: 0 },
    })
  }
  return { tracks }
}

export function parseFragments(bytes, init, times = new Map()) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const result = new Map()
  for (const moof of readBoxes(bytes).filter((box) => box.type === 'moof')) {
    for (const traf of readBoxes(bytes, moof.body, moof.end).filter((box) => box.type === 'traf')) {
      const tfhd = child(bytes, traf, 'tfhd')
      if (!tfhd) continue
      const flags = (bytes[tfhd.body + 1] << 16) | (bytes[tfhd.body + 2] << 8) | bytes[tfhd.body + 3]
      let at = tfhd.body + 4
      const trackId = view.getUint32(at)
      at += 4
      const track = init.tracks.find((each) => each.id === trackId)
      if (!track) continue
      let base = moof.start
      if (flags & 0x1) {
        base = Number(view.getBigUint64(at))
        at += 8
      }
      if (flags & 0x2) at += 4
      let duration = track.defaults.duration
      let size = track.defaults.size
      let sampleFlags = track.defaults.flags
      if (flags & 0x8) {
        duration = view.getUint32(at)
        at += 4
      }
      if (flags & 0x10) {
        size = view.getUint32(at)
        at += 4
      }
      if (flags & 0x20) sampleFlags = view.getUint32(at)
      const tfdt = child(bytes, traf, 'tfdt')
      let time = tfdt ? (bytes[tfdt.body] === 1 ? Number(view.getBigUint64(tfdt.body + 4)) : view.getUint32(tfdt.body + 4)) : (times.get(trackId) ?? 0)
      const samples = result.get(trackId) ?? []
      let next = base
      for (const trun of readBoxes(bytes, traf.body, traf.end).filter((box) => box.type === 'trun')) {
        const version = bytes[trun.body]
        const trunFlags = (bytes[trun.body + 1] << 16) | (bytes[trun.body + 2] << 8) | bytes[trun.body + 3]
        let p = trun.body + 4
        const count = view.getUint32(p)
        p += 4
        let offset = next
        if (trunFlags & 0x1) {
          offset = base + view.getInt32(p)
          p += 4
        }
        let firstFlags = null
        if (trunFlags & 0x4) {
          firstFlags = view.getUint32(p)
          p += 4
        }
        for (let index = 0; index < count; index += 1) {
          let sampleDuration = duration
          let sampleSize = size
          let flagsValue = index === 0 && firstFlags !== null ? firstFlags : sampleFlags
          let cto = 0
          if (trunFlags & 0x100) {
            sampleDuration = view.getUint32(p)
            p += 4
          }
          if (trunFlags & 0x200) {
            sampleSize = view.getUint32(p)
            p += 4
          }
          if (trunFlags & 0x400) {
            flagsValue = view.getUint32(p)
            p += 4
          }
          if (trunFlags & 0x800) {
            cto = version === 0 ? view.getUint32(p) : view.getInt32(p)
            p += 4
          }
          if (offset + sampleSize > bytes.length) throw new Error('A piece of the stream ended early.')
          samples.push({ dts: time, duration: sampleDuration, cto, key: track.kind !== 'video' || !(flagsValue & 0x10000), data: bytes.subarray(offset, offset + sampleSize) })
          time += sampleDuration
          offset += sampleSize
        }
        next = offset
      }
      times.set(trackId, time)
      result.set(trackId, samples)
    }
  }
  return result
}

function descriptor(tag, ...parts) {
  const body = bytesOf(parts)
  const length = body.length
  return bytesOf([[tag, 0x80 | ((length >> 21) & 0x7f), 0x80 | ((length >> 14) & 0x7f), 0x80 | ((length >> 7) & 0x7f), length & 0x7f], body])
}

export function avcStsd(sps, pps, info) {
  const extra = [100, 110, 122, 144].includes(info.profile) ? [0xfc | info.chromaFormat, 0xf8 | info.bitDepthLuma, 0xf8 | info.bitDepthChroma, 0] : []
  const avcC = box('avcC', [1, info.profile, info.compatibility, info.level, 0xff, 0xe1], u16(sps.length), sps, [1], u16(pps.length), pps, extra)
  const entry = box('avc1', zeros(6), u16(1), zeros(16), u16(info.width), u16(info.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), zeros(32), u16(0x0018), u16(0xffff), avcC)
  return full('stsd', 0, 0, u32(1), entry)
}

export function audioStsd(config) {
  const aac = config.codec === 'aac'
  const specific = aac ? descriptor(5, [(config.objectType << 3) | (config.rateIndex >> 1), ((config.rateIndex & 1) << 7) | (config.channels << 3)]) : []
  const decoder = descriptor(4, [aac ? 0x40 : config.mpeg1 ? 0x6b : 0x69, 0x15, 0, 0, 0], u32(0), u32(0), specific)
  const esds = full('esds', 0, 0, descriptor(3, u16(0), [0], decoder, descriptor(6, [2])))
  const rate = config.sampleRate <= 65535 ? config.sampleRate * 65536 : 0
  const entry = box('mp4a', zeros(6), u16(1), zeros(8), u16(config.channels || 2), u16(16), u16(0), u16(0), u32(rate), esds)
  return full('stsd', 0, 0, u32(1), entry)
}

function sampleTable(track, offsets, large) {
  const tables = [track.stsd, table('stts', 0, runs(track.durations), 8, (view, at, [count, delta]) => {
    view.setUint32(at, count)
    view.setUint32(at + 4, delta)
  })]
  if (track.ctos.some(Boolean)) {
    tables.push(table('ctts', track.ctos.some((value) => value < 0) ? 1 : 0, runs(track.ctos), 8, (view, at, [count, offset]) => {
      view.setUint32(at, count)
      view.setInt32(at + 4, offset)
    }))
  }
  if (track.keys.some((key) => !key)) {
    tables.push(table('stss', 0, track.keys.flatMap((key, index) => (key ? [index + 1] : [])), 4, (view, at, number) => view.setUint32(at, number)))
  }
  const chunkRuns = []
  track.chunks.forEach((chunk, index) => {
    if (chunkRuns[chunkRuns.length - 1]?.[1] !== chunk.samples) chunkRuns.push([index + 1, chunk.samples])
  })
  tables.push(table('stsc', 0, chunkRuns, 12, (view, at, [first, count]) => {
    view.setUint32(at, first)
    view.setUint32(at + 4, count)
    view.setUint32(at + 8, 1)
  }))
  const sizes = new Uint8Array(20 + track.sizes.length * 4)
  const sizeView = new DataView(sizes.buffer)
  sizeView.setUint32(0, sizes.length)
  sizes.set(ascii('stsz'), 4)
  sizeView.setUint32(16, track.sizes.length)
  track.sizes.forEach((size, index) => sizeView.setUint32(20 + index * 4, size))
  tables.push(sizes)
  tables.push(large
    ? table('co64', 0, offsets, 8, (view, at, offset) => view.setBigUint64(at, BigInt(offset)))
    : table('stco', 0, offsets, 4, (view, at, offset) => view.setUint32(at, offset)))
  return box('stbl', ...tables)
}

function trak(track, id, offsets, large) {
  const mediaDuration = track.durations.reduce((sum, duration) => sum + duration, 0)
  const lead = Math.round(track.lead * 1000)
  const mediaMs = Math.round((mediaDuration / track.timescale) * 1000)
  const edits = []
  if (lead > 0) edits.push([lead, -1])
  if (lead > 0 || track.mediaTime > 0) edits.push([mediaMs, Math.max(0, track.mediaTime)])
  const edts = edits.length
    ? [box('edts', full('elst', 0, 0, u32(edits.length), ...edits.flatMap(([duration, time]) => [...u32(duration), ...u32(time >>> 0), ...u16(1), ...u16(0)])))]
    : []
  const video = track.kind === 'video'
  const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(lead + mediaMs), zeros(8), u16(0), u16(0), u16(video ? 0 : 0x0100), u16(0), MATRIX, u32(video ? track.width * 65536 : 0), u32(video ? track.height * 65536 : 0))
  const longMedia = mediaDuration > 0xffffffff
  const mdhd = longMedia
    ? full('mdhd', 1, 0, u64(0), u64(0), u32(track.timescale), u64(mediaDuration), u16(0x55c4), u16(0))
    : full('mdhd', 0, 0, u32(0), u32(0), u32(track.timescale), u32(mediaDuration), u16(0x55c4), u16(0))
  const hdlr = full('hdlr', 0, 0, u32(0), ascii(video ? 'vide' : 'soun'), zeros(12), ascii(video ? 'VideoHandler' : 'SoundHandler'), [0])
  const header = video ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4))
  const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)))
  const minf = box('minf', header, dinf, sampleTable(track, offsets, large))
  return box('trak', tkhd, ...edts, box('mdia', mdhd, hdlr, minf))
}

export function writeMp4(tracks) {
  const used = tracks.filter((track) => track.sizes.length)
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'))
  const order = used
    .flatMap((track, index) => track.chunks.map((chunk, position) => ({ index, position, time: chunk.time })))
    .sort((a, b) => a.time - b.time || a.index - b.index)
  const mdatSize = used.reduce((sum, track) => sum + track.chunks.reduce((total, chunk) => total + chunk.size, 0), 0)
  const large = mdatSize > 2 ** 32 - 2 ** 26
  const offsets = used.map((track) => new Array(track.chunks.length).fill(0))
  const movie = (list) => {
    const length = Math.max(...used.map((track) => Math.round(track.lead * 1000) + Math.round((track.durations.reduce((sum, value) => sum + value, 0) / track.timescale) * 1000)))
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(length), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(used.length + 1))
    return box('moov', mvhd, ...used.map((track, index) => trak(track, index + 1, list[index], large)))
  }
  const headerSize = large ? 16 : 8
  let position = ftyp.length + movie(offsets).length + headerSize
  for (const { index, position: chunk } of order) {
    offsets[index][chunk] = position
    position += used[index].chunks[chunk].size
  }
  const moov = movie(offsets)
  const mdat = large ? bytesOf([u32(1), ascii('mdat'), u64(mdatSize + 16)]) : bytesOf([u32(mdatSize + 8), ascii('mdat')])
  const type = used.some((track) => track.kind === 'video') ? 'video/mp4' : 'application/octet-stream'
  return new Blob([ftyp, moov, mdat, ...order.map(({ index, position: chunk }) => used[index].chunks[chunk].blob)], { type })
}
