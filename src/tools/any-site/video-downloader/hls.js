const ATTRIBUTE = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g

function attributesOf(text) {
  const result = {}
  for (const [, name, value] of text.matchAll(ATTRIBUTE)) result[name] = value.startsWith('"') ? value.slice(1, -1) : value
  return result
}

function rangeOf(text, next) {
  const [length, offset] = text.split('@').map(Number)
  const start = Number.isFinite(offset) ? offset : next
  return { start, end: start + length - 1 }
}

function master(lines, resolve) {
  const variants = []
  const media = []
  let sessionKey = false
  lines.forEach((line, index) => {
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attributes = attributesOf(line.slice(18))
      const uri = lines.slice(index + 1).find((next) => !next.startsWith('#'))
      if (!uri) return
      const [width, height] = (attributes.RESOLUTION ?? '').split('x').map(Number)
      variants.push({
        url: resolve(uri),
        bandwidth: Number(attributes['AVERAGE-BANDWIDTH'] ?? attributes.BANDWIDTH ?? 0),
        width: width || 0,
        height: height || 0,
        codecs: attributes.CODECS ?? '',
        audio: attributes.AUDIO ?? null,
      })
    } else if (line.startsWith('#EXT-X-MEDIA:')) {
      const attributes = attributesOf(line.slice(13))
      media.push({
        type: attributes.TYPE,
        group: attributes['GROUP-ID'],
        name: attributes.NAME ?? '',
        language: attributes.LANGUAGE ?? '',
        isDefault: attributes.DEFAULT === 'YES',
        url: attributes.URI ? resolve(attributes.URI) : null,
      })
    } else if (line.startsWith('#EXT-X-SESSION-KEY:')) {
      const attributes = attributesOf(line.slice(19))
      sessionKey ||= attributes.METHOD !== 'NONE' && (attributes.METHOD !== 'AES-128' || (attributes.KEYFORMAT ?? 'identity') !== 'identity')
    }
  })
  return { master: true, variants, media, protected: sessionKey }
}

function playlist(lines, resolve) {
  const segments = []
  let mediaSequence = 0
  let targetDuration = 0
  let ended = false
  let type = null
  let duration = 0
  let key = null
  let map = null
  let discontinuity = false
  let byteRange = null
  let nextOffset = 0
  let lastUrl = null
  for (const line of lines) {
    if (line.startsWith('#EXT-X-TARGETDURATION:')) targetDuration = Number(line.slice(22))
    else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) mediaSequence = Number(line.slice(22))
    else if (line.startsWith('#EXT-X-PLAYLIST-TYPE:')) type = line.slice(21)
    else if (line === '#EXT-X-ENDLIST') ended = true
    else if (line.startsWith('#EXTINF:')) duration = parseFloat(line.slice(8))
    else if (line === '#EXT-X-DISCONTINUITY') discontinuity = true
    else if (line.startsWith('#EXT-X-BYTERANGE:')) byteRange = line.slice(17)
    else if (line.startsWith('#EXT-X-KEY:')) {
      const attributes = attributesOf(line.slice(11))
      key = attributes.METHOD === 'NONE' ? null : { method: attributes.METHOD, url: attributes.URI ? resolve(attributes.URI) : null, iv: attributes.IV ?? null, format: attributes.KEYFORMAT ?? 'identity' }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const attributes = attributesOf(line.slice(11))
      map = { url: resolve(attributes.URI), range: attributes.BYTERANGE ? rangeOf(attributes.BYTERANGE, 0) : null }
    } else if (!line.startsWith('#')) {
      const url = resolve(line)
      let range = null
      if (byteRange) {
        range = rangeOf(byteRange, url === lastUrl ? nextOffset : 0)
        nextOffset = range.end + 1
        byteRange = null
      }
      lastUrl = url
      segments.push({ url, range, duration, sequence: mediaSequence + segments.length, key, map, discontinuity })
      duration = 0
      discontinuity = false
    }
  }
  return {
    master: false,
    segments,
    targetDuration,
    live: !ended && type !== 'VOD',
    duration: segments.reduce((sum, segment) => sum + segment.duration, 0),
    protected: segments.some(({ key: each }) => each && (each.method !== 'AES-128' || each.format !== 'identity')),
  }
}

export function parseHls(text, url) {
  if (!text.trimStart().startsWith('#EXTM3U')) throw new Error('The address did not return an HLS playlist.')
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const resolve = (uri) => new URL(uri, url).href
  return lines.some((line) => line.startsWith('#EXT-X-STREAM-INF:')) ? master(lines, resolve) : playlist(lines, resolve)
}
