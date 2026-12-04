var mytoolsColors = (() => {
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
  const round = (value, places = 0) => Math.round(value * 10 ** places) / 10 ** places
  const hexPart = (value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')

  function toHex({ r, g, b, a = 1 }) {
    return `#${hexPart(r)}${hexPart(g)}${hexPart(b)}${a < 1 ? hexPart(a * 255) : ''}`
  }

  function toHsl({ r, g, b }) {
    const [red, green, blue] = [r / 255, g / 255, b / 255]
    const max = Math.max(red, green, blue)
    const min = Math.min(red, green, blue)
    const light = (max + min) / 2
    const delta = max - min
    if (!delta) return { h: 0, s: 0, l: light * 100 }
    const saturation = delta / (1 - Math.abs(2 * light - 1))
    let hue = max === red ? ((green - blue) / delta) % 6 : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4
    hue = (hue * 60 + 360) % 360
    return { h: hue, s: saturation * 100, l: light * 100 }
  }

  function fromHsl({ h, s, l, a = 1 }) {
    const saturation = clamp(s, 0, 100) / 100
    const light = clamp(l, 0, 100) / 100
    const chroma = (1 - Math.abs(2 * light - 1)) * saturation
    const part = ((((h % 360) + 360) % 360) / 60)
    const second = chroma * (1 - Math.abs((part % 2) - 1))
    const [red, green, blue] = part < 1 ? [chroma, second, 0] : part < 2 ? [second, chroma, 0] : part < 3 ? [0, chroma, second] : part < 4 ? [0, second, chroma] : part < 5 ? [second, 0, chroma] : [chroma, 0, second]
    const offset = light - chroma / 2
    return { r: (red + offset) * 255, g: (green + offset) * 255, b: (blue + offset) * 255, a }
  }

  function toHsv({ r, g, b }) {
    const [red, green, blue] = [r / 255, g / 255, b / 255]
    const max = Math.max(red, green, blue)
    const delta = max - Math.min(red, green, blue)
    const { h } = toHsl({ r, g, b })
    return { h, s: max ? (delta / max) * 100 : 0, v: max * 100 }
  }

  function fromHsv({ h, s, v, a = 1 }) {
    const value = clamp(v, 0, 100) / 100
    const saturation = clamp(s, 0, 100) / 100
    const light = value * (1 - saturation / 2)
    const hslSaturation = light === 0 || light === 1 ? 0 : (value - light) / Math.min(light, 1 - light)
    return fromHsl({ h, s: hslSaturation * 100, l: light * 100, a })
  }

  function format(color, kind) {
    const alpha = color.a ?? 1
    if (kind === 'rgb') {
      const channels = [color.r, color.g, color.b].map((value) => clamp(Math.round(value), 0, 255)).join(', ')
      return alpha < 1 ? `rgba(${channels}, ${round(alpha, 2)})` : `rgb(${channels})`
    }
    if (kind === 'hsl') {
      const { h, s, l } = toHsl(color)
      const channels = `${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%`
      return alpha < 1 ? `hsla(${channels}, ${round(alpha, 2)})` : `hsl(${channels})`
    }
    return toHex(color)
  }

  function parse(text) {
    const value = String(text ?? '').trim().toLowerCase()
    let match = value.match(/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)
    if (match) {
      let digits = match[1]
      if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join('')
      const read = (index) => parseInt(digits.slice(index, index + 2), 16)
      return { r: read(0), g: read(2), b: read(4), a: digits.length === 8 ? round(read(6) / 255, 3) : 1 }
    }
    match = value.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/)
    if (match) {
      const [r, g, b] = match.slice(1, 4).map(Number)
      if ([r, g, b].some((channel) => channel > 255)) return null
      return { r, g, b, a: alphaOf(match[4]) }
    }
    match = value.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/)
    if (match) {
      const [h, s, l] = match.slice(1, 4).map(Number)
      if (s > 100 || l > 100) return null
      return fromHsl({ h, s, l, a: alphaOf(match[4]) })
    }
    return null
  }

  function alphaOf(text) {
    if (text === undefined) return 1
    const value = text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text)
    return clamp(value, 0, 1)
  }

  return { toHex, toHsl, fromHsl, toHsv, fromHsv, format, parse }
})()
