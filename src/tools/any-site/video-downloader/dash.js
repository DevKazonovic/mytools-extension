const children = (element, name) => (element ? [...element.children].filter((child) => child.localName === name) : [])
const first = (element, name) => children(element, name)[0] ?? null

export function seconds(text) {
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text ?? '')
  if (!match) return 0
  const [, days = 0, hours = 0, minutes = 0, rest = 0] = match
  return Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(rest)
}

function baseOf(url, elements) {
  return elements.reduce((base, element) => {
    const node = first(element, 'BaseURL')
    return node ? new URL(node.textContent.trim(), base).href : base
  }, url)
}

function fill(text, values) {
  return text.replace(/\$(RepresentationID|Number|Bandwidth|Time)(?:%0(\d+)d)?\$|\$\$/g, (match, name, width) => {
    if (match === '$$') return '$'
    const value = String(values[name])
    return width ? value.padStart(Number(width), '0') : value
  })
}

function rangeOf(text) {
  if (!text) return null
  const [start, end] = text.split('-').map(Number)
  return { start, end }
}

function segmentsOf(representation, adaptation, period, base, duration) {
  const values = { RepresentationID: representation.getAttribute('id') ?? '', Bandwidth: representation.getAttribute('bandwidth') ?? '' }
  const levels = [first(period, 'SegmentTemplate'), first(adaptation, 'SegmentTemplate'), first(representation, 'SegmentTemplate')].filter(Boolean)
  if (levels.length) {
    const attribute = (name) => [...levels].reverse().find((node) => node.hasAttribute(name))?.getAttribute(name) ?? null
    const timescale = Number(attribute('timescale') ?? 1)
    const start = Number(attribute('startNumber') ?? 1)
    const media = attribute('media') ?? ''
    const initialization = attribute('initialization')
    const timeline = [...levels].reverse().map((node) => first(node, 'SegmentTimeline')).find(Boolean)
    const init = initialization ? { url: new URL(fill(initialization, values), base).href, range: null } : null
    const segments = []
    if (timeline) {
      let time = 0
      let number = start
      const entries = children(timeline, 'S')
      entries.forEach((entry, index) => {
        if (entry.hasAttribute('t')) time = Number(entry.getAttribute('t'))
        const length = Number(entry.getAttribute('d'))
        let repeat = Number(entry.getAttribute('r') ?? 0)
        if (repeat < 0) {
          const following = entries[index + 1]
          const end = following?.hasAttribute('t') ? Number(following.getAttribute('t')) : duration * timescale
          repeat = Math.max(0, Math.ceil((end - time) / length) - 1)
        }
        for (let count = 0; count <= repeat; count += 1) {
          segments.push({ url: new URL(fill(media, { ...values, Number: number, Time: time }), base).href, range: null, duration: length / timescale })
          time += length
          number += 1
        }
      })
    } else {
      const length = Number(attribute('duration') ?? 0)
      const count = length ? Math.ceil((duration * timescale) / length) : 0
      for (let index = 0; index < count; index += 1) {
        segments.push({ url: new URL(fill(media, { ...values, Number: start + index, Time: index * length }), base).href, range: null, duration: length / timescale })
      }
    }
    return { init, segments, single: false }
  }
  const list = first(representation, 'SegmentList') ?? first(adaptation, 'SegmentList') ?? first(period, 'SegmentList')
  if (list) {
    const initNode = first(list, 'Initialization')
    const timescale = Number(list.getAttribute('timescale') ?? 1)
    const length = Number(list.getAttribute('duration') ?? 0) / timescale
    return {
      init: initNode ? { url: new URL(initNode.getAttribute('sourceURL') ?? '', base).href, range: rangeOf(initNode.getAttribute('range')) } : null,
      segments: children(list, 'SegmentURL').map((node) => ({ url: new URL(node.getAttribute('media') ?? '', base).href, range: rangeOf(node.getAttribute('mediaRange')), duration: length })),
      single: false,
    }
  }
  return { init: null, segments: [{ url: base, range: null, duration }], single: true }
}

export function parseDash(text, url) {
  const document = new DOMParser().parseFromString(text, 'application/xml')
  const mpd = document.documentElement
  if (mpd.localName !== 'MPD') throw new Error('The address did not return a DASH manifest.')
  const periods = children(mpd, 'Period')
  const period = periods[0] ?? null
  const duration = seconds(period?.getAttribute('duration')) || seconds(mpd.getAttribute('mediaPresentationDuration'))
  const result = {
    live: mpd.getAttribute('type') === 'dynamic',
    duration,
    periods: periods.length,
    protected: document.getElementsByTagNameNS('*', 'ContentProtection').length > 0,
    video: [],
    audio: [],
  }
  for (const adaptation of children(period, 'AdaptationSet')) {
    for (const representation of children(adaptation, 'Representation')) {
      const mime = representation.getAttribute('mimeType') ?? adaptation.getAttribute('mimeType') ?? ''
      const content = adaptation.getAttribute('contentType') ?? mime.split('/')[0]
      if (content !== 'video' && content !== 'audio') continue
      const base = baseOf(url, [mpd, period, adaptation, representation])
      result[content].push({
        id: representation.getAttribute('id') ?? '',
        bandwidth: Number(representation.getAttribute('bandwidth') ?? 0),
        width: Number(representation.getAttribute('width') ?? adaptation.getAttribute('width') ?? 0),
        height: Number(representation.getAttribute('height') ?? adaptation.getAttribute('height') ?? 0),
        codecs: representation.getAttribute('codecs') ?? adaptation.getAttribute('codecs') ?? '',
        mime,
        ...segmentsOf(representation, adaptation, period, base, duration),
      })
    }
  }
  return result
}
