const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
const MP3_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] }
const MP3_BITRATES = {
  '3-3': [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  '3-2': [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  '3-1': [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  'low-3': [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  'low-2': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
}
const VIDEO_TYPES = { 0x1b: 'avc', 0x24: 'hevc' }
const AUDIO_TYPES = { 0x0f: 'aac', 0x03: 'mp3', 0x04: 'mp3', 0x11: 'latm', 0x81: 'ac3', 0x87: 'eac3' }

export function tsState() {
  return { pmt: null, videoPid: null, audioPid: null, video: null, audio: null, sps: null, pps: null, audioConfig: null, carry: null }
}

export function isTs(bytes) {
  return bytes[0] === 0x47 && (bytes.length < 189 || bytes[188] === 0x47)
}

function timestamp(bytes, at) {
  return (bytes[at] & 0x0e) * 536870912 + bytes[at + 1] * 4194304 + (bytes[at + 2] & 0xfe) * 16384 + bytes[at + 3] * 128 + (bytes[at + 4] >> 1)
}

function concat(parts) {
  if (parts.length === 1) return parts[0]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function section(payload) {
  const start = 1 + payload[0]
  const length = ((payload[start + 1] & 0x0f) << 8) | payload[start + 2]
  return { start, end: Math.min(payload.length, start + 3 + length - 4) }
}

function readPat(payload, state) {
  const { start, end } = section(payload)
  for (let at = start + 8; at + 4 <= end; at += 4) {
    if (((payload[at] << 8) | payload[at + 1]) !== 0) {
      state.pmt = ((payload[at + 2] & 0x1f) << 8) | payload[at + 3]
      return
    }
  }
}

function readPmt(payload, state) {
  const { start, end } = section(payload)
  const infoLength = ((payload[start + 10] & 0x0f) << 8) | payload[start + 11]
  for (let at = start + 12 + infoLength; at + 5 <= end; ) {
    const type = payload[at]
    const pid = ((payload[at + 1] & 0x1f) << 8) | payload[at + 2]
    if (VIDEO_TYPES[type] && state.videoPid === null) {
      state.videoPid = pid
      state.video = VIDEO_TYPES[type]
    } else if (AUDIO_TYPES[type] && state.audioPid === null) {
      state.audioPid = pid
      state.audio = AUDIO_TYPES[type]
    }
    at += 5 + (((payload[at + 3] & 0x0f) << 8) | payload[at + 4])
  }
}

function readPes(bytes) {
  if (bytes.length < 9 || bytes[0] !== 0 || bytes[1] !== 0 || bytes[2] !== 1) return null
  const flags = bytes[7] >> 6
  let pts = null
  let dts = null
  if (flags & 2) {
    pts = timestamp(bytes, 9)
    dts = flags === 3 ? timestamp(bytes, 14) : pts
  }
  return { pts, dts, data: bytes.subarray(9 + bytes[8]) }
}

function nalUnits(data) {
  const units = []
  let start = -1
  for (let at = 0; at + 2 < data.length; ) {
    if (data[at] === 0 && data[at + 1] === 0 && data[at + 2] === 1) {
      if (start >= 0) {
        let end = at
        while (end > start && data[end - 1] === 0) end -= 1
        units.push(data.subarray(start, end))
      }
      at += 3
      start = at
    } else at += 1
  }
  if (start >= 0 && start < data.length) units.push(data.subarray(start))
  return units
}

function videoSample(pes, state) {
  const kept = []
  let key = false
  for (const unit of nalUnits(pes.data)) {
    const type = unit[0] & 0x1f
    if (type === 7) state.sps ??= unit.slice()
    else if (type === 8) state.pps ??= unit.slice()
    else if (type !== 9 && type !== 12) {
      if (type === 5) key = true
      kept.push(unit)
    }
  }
  if (!kept.length || pes.dts === null) return null
  const data = new Uint8Array(kept.reduce((sum, unit) => sum + 4 + unit.length, 0))
  const view = new DataView(data.buffer)
  let at = 0
  for (const unit of kept) {
    view.setUint32(at, unit.length)
    data.set(unit, at + 4)
    at += 4 + unit.length
  }
  return { dts: pes.dts, pts: pes.pts, key, data }
}

function aacFrames(bytes, state) {
  const frames = []
  let at = 0
  while (at + 7 <= bytes.length) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xf6) !== 0xf0) {
      at += 1
      continue
    }
    const header = bytes[at + 1] & 1 ? 7 : 9
    const length = ((bytes[at + 3] & 0x03) << 11) | (bytes[at + 4] << 3) | (bytes[at + 5] >> 5)
    if (length < header) {
      at += 1
      continue
    }
    if (at + length > bytes.length) break
    if (!state.audioConfig) {
      const rateIndex = (bytes[at + 2] >> 2) & 0x0f
      state.audioConfig = {
        codec: 'aac',
        objectType: (bytes[at + 2] >> 6) + 1,
        rateIndex,
        sampleRate: AAC_RATES[rateIndex],
        channels: ((bytes[at + 2] & 1) << 2) | (bytes[at + 3] >> 6),
        frameSamples: 1024,
      }
    }
    frames.push(bytes.slice(at + header, at + length))
    at += length
  }
  return { frames, rest: bytes.subarray(at) }
}

function mp3Frames(bytes, state) {
  const frames = []
  let at = 0
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) {
      at += 1
      continue
    }
    const version = (bytes[at + 1] >> 3) & 3
    const layer = (bytes[at + 1] >> 1) & 3
    const bitrateIndex = bytes[at + 2] >> 4
    const rateIndex = (bytes[at + 2] >> 2) & 3
    const rates = MP3_RATES[version]
    if (!rates || layer === 0 || rateIndex === 3 || bitrateIndex === 0 || bitrateIndex === 15) {
      at += 1
      continue
    }
    const sampleRate = rates[rateIndex]
    const table = version === 3 ? MP3_BITRATES[`3-${layer}`] : MP3_BITRATES[layer === 3 ? 'low-3' : 'low-2']
    const bitrate = table[bitrateIndex] * 1000
    const padding = (bytes[at + 2] >> 1) & 1
    const frameSamples = layer === 3 ? 384 : layer === 2 || version === 3 ? 1152 : 576
    const length = layer === 3 ? (Math.floor((12 * bitrate) / sampleRate) + padding) * 4 : Math.floor(((frameSamples / 8) * bitrate) / sampleRate) + padding
    if (length < 4) {
      at += 1
      continue
    }
    if (at + length > bytes.length) break
    state.audioConfig ??= { codec: 'mp3', sampleRate, channels: bytes[at + 3] >> 6 === 3 ? 1 : 2, frameSamples, mpeg1: version === 3 }
    frames.push(bytes.slice(at, at + length))
    at += length
  }
  return { frames, rest: bytes.subarray(at) }
}

function audioSamples(pes, state, out) {
  const bytes = state.carry ? concat([state.carry.bytes, pes.data]) : pes.data
  const pts = state.carry ? state.carry.pts : pes.pts
  const { frames, rest } = state.audio === 'aac' ? aacFrames(bytes, state) : mp3Frames(bytes, state)
  if (frames.length && out.audioPts === null && pts !== null) out.audioPts = pts
  out.audio.push(...frames)
  state.carry = rest.length ? { bytes: rest.slice(), pts: frames.length ? pes.pts : pts } : null
}

export function isPackedAudio(bytes) {
  return (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0)
}

export function packedAudio(bytes, state) {
  let start = 0
  while (bytes[start] === 0x49 && bytes[start + 1] === 0x44 && bytes[start + 2] === 0x33) {
    start += 10 + (((bytes[start + 6] & 0x7f) << 21) | ((bytes[start + 7] & 0x7f) << 14) | ((bytes[start + 8] & 0x7f) << 7) | (bytes[start + 9] & 0x7f))
  }
  state.audio ??= 'aac'
  return aacFrames(bytes.subarray(start), state).frames
}

export function demuxTs(data, state) {
  const out = { video: [], audio: [], audioPts: null }
  const chunks = new Map()
  const flush = (pid) => {
    const parts = chunks.get(pid)
    chunks.delete(pid)
    if (!parts?.length) return
    const pes = readPes(concat(parts))
    if (!pes) return
    if (pid === state.videoPid && state.video === 'avc') {
      const sample = videoSample(pes, state)
      if (sample) out.video.push(sample)
    } else if (pid === state.audioPid && (state.audio === 'aac' || state.audio === 'mp3')) audioSamples(pes, state, out)
  }
  let at = data.indexOf(0x47)
  while (at >= 0 && at + 188 <= data.length) {
    if (data[at] !== 0x47) {
      at = data.indexOf(0x47, at + 1)
      continue
    }
    const pid = ((data[at + 1] & 0x1f) << 8) | data[at + 2]
    const unitStart = (data[at + 1] & 0x40) !== 0
    const control = (data[at + 3] >> 4) & 3
    let offset = at + 4
    if (control === 3) offset += 1 + data[at + 4]
    if ((control === 1 || control === 3) && offset < at + 188) {
      const payload = data.subarray(offset, at + 188)
      if (pid === 0 && unitStart) readPat(payload, state)
      else if (pid === state.pmt && unitStart) readPmt(payload, state)
      else if (pid === state.videoPid || pid === state.audioPid) {
        if (unitStart) {
          flush(pid)
          chunks.set(pid, [payload])
        } else chunks.get(pid)?.push(payload)
      }
    }
    at += 188
  }
  for (const pid of [...chunks.keys()]) flush(pid)
  return out
}

class Bits {
  constructor(bytes) {
    const clean = []
    let zeros = 0
    for (const byte of bytes) {
      if (zeros >= 2 && byte === 3) {
        zeros = 0
        continue
      }
      clean.push(byte)
      zeros = byte === 0 ? zeros + 1 : 0
    }
    this.bytes = clean
    this.at = 0
  }

  bit() {
    const value = (this.bytes[this.at >> 3] >> (7 - (this.at & 7))) & 1
    this.at += 1
    return value
  }

  bits(count) {
    let value = 0
    for (let index = 0; index < count; index += 1) value = value * 2 + this.bit()
    return value
  }

  ue() {
    let zeros = 0
    while (this.bit() === 0 && zeros < 32) zeros += 1
    return 2 ** zeros - 1 + this.bits(zeros)
  }

  se() {
    const value = this.ue()
    return value & 1 ? (value + 1) / 2 : -value / 2
  }
}

export function readSps(sps) {
  const bits = new Bits(sps.subarray(1))
  const profile = bits.bits(8)
  const compatibility = bits.bits(8)
  const level = bits.bits(8)
  bits.ue()
  let chromaFormat = 1
  let bitDepthLuma = 0
  let bitDepthChroma = 0
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
    chromaFormat = bits.ue()
    if (chromaFormat === 3) bits.bit()
    bitDepthLuma = bits.ue()
    bitDepthChroma = bits.ue()
    bits.bit()
    if (bits.bit()) {
      for (let list = 0; list < (chromaFormat !== 3 ? 8 : 12); list += 1) {
        if (!bits.bit()) continue
        let last = 8
        let next = 8
        for (let index = 0; index < (list < 6 ? 16 : 64); index += 1) {
          if (next !== 0) next = (last + bits.se() + 256) % 256
          last = next === 0 ? last : next
        }
      }
    }
  }
  bits.ue()
  const pocType = bits.ue()
  if (pocType === 0) bits.ue()
  else if (pocType === 1) {
    bits.bit()
    bits.se()
    bits.se()
    const cycle = bits.ue()
    for (let index = 0; index < cycle; index += 1) bits.se()
  }
  bits.ue()
  bits.bit()
  const widthInMbs = bits.ue() + 1
  const heightInUnits = bits.ue() + 1
  const frameMbsOnly = bits.bit()
  if (!frameMbsOnly) bits.bit()
  bits.bit()
  let crop = [0, 0, 0, 0]
  if (bits.bit()) crop = [bits.ue(), bits.ue(), bits.ue(), bits.ue()]
  const cropX = chromaFormat === 0 || chromaFormat === 3 ? 1 : 2
  const cropY = (chromaFormat === 1 ? 2 : 1) * (2 - frameMbsOnly)
  return {
    profile,
    compatibility,
    level,
    chromaFormat,
    bitDepthLuma,
    bitDepthChroma,
    width: widthInMbs * 16 - (crop[0] + crop[1]) * cropX,
    height: (2 - frameMbsOnly) * heightInUnits * 16 - (crop[2] + crop[3]) * cropY,
  }
}
