(() => {
  if (globalThis.mytoolsColorPicker) return

  const HOST_ID = 'mytools-color-picker'
  const GRID = 11
  const CELL = 10
  const DRAG_MIN = 4
  const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  const STYLE = `
    .layer { position: fixed; inset: 0; cursor: crosshair; outline: none; touch-action: none; }
    .bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 5px 5px 5px 14px; border-radius: 999px; background: #1f1e1d; color: #faf9f5; font: 13px/1.4 ${FONT}; white-space: nowrap; }
    .bar span { pointer-events: none; }
    .outside { padding: 4px 12px; border: 0; border-radius: 999px; background: #faf9f5; color: #1f1e1d; font: 500 12.5px/1.4 ${FONT}; cursor: pointer; }
    .area { position: fixed; outline: 1px solid #ffffff; box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5); pointer-events: none; }
    .lens { position: fixed; display: grid; justify-items: start; gap: 6px; pointer-events: none; }
    .zoom { width: ${GRID * CELL}px; height: ${GRID * CELL}px; border: 2px solid #faf9f5; border-radius: 10px; background: #1f1e1d; box-shadow: 0 2px 10px rgb(0 0 0 / 0.35); }
    .readout { display: grid; grid-template-columns: 16px auto; align-items: center; gap: 2px 8px; max-width: 260px; padding: 6px 10px; border-radius: 8px; background: #1f1e1d; color: #faf9f5; font: 12px/1.4 ${FONT}; }
    .swatch { grid-row: span 2; width: 16px; height: 16px; border: 1px solid rgb(255 255 255 / 0.4); border-radius: 4px; }
    .value { font: 600 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .element { color: #c2c0b6; overflow-wrap: anywhere; }
    .toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 999px; background: #1f1e1d; color: #faf9f5; font: 13px/1.4 ${FONT}; white-space: nowrap; }
    .toast .swatch { grid-row: auto; }
    [hidden] { display: none !important; }
  `
  let session = null

  function decode(dataUrl) {
    const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
    return createImageBitmap(new Blob([bytes], { type: 'image/png' }))
  }

  function element(tag, className, parent) {
    const node = document.createElement(tag)
    if (className) node.className = className
    parent?.append(node)
    return node
  }

  function average(x, y, width, height) {
    const { pixels, imageWidth, imageHeight } = session
    const left = Math.max(0, Math.floor(x))
    const top = Math.max(0, Math.floor(y))
    const right = Math.min(imageWidth, Math.max(left + 1, Math.floor(x + width)))
    const bottom = Math.min(imageHeight, Math.max(top + 1, Math.floor(y + height)))
    let red = 0
    let green = 0
    let blue = 0
    let count = 0
    for (let row = top; row < bottom; row++) {
      for (let column = left; column < right; column++) {
        const index = (row * imageWidth + column) * 4
        red += pixels[index]
        green += pixels[index + 1]
        blue += pixels[index + 2]
        count += 1
      }
    }
    return count ? { r: red / count, g: green / count, b: blue / count, a: 1 } : { r: 0, g: 0, b: 0, a: 1 }
  }

  function sampleAt(point) {
    const size = session.settings.sample
    const x = Math.floor(point.x * session.scale) - Math.floor(size / 2)
    const y = Math.floor(point.y * session.scale) - Math.floor(size / 2)
    return average(x, y, size, size)
  }

  function describe(point) {
    const target = document.elementsFromPoint(point.x, point.y).find((node) => node !== session.host)
    if (!target) return ''
    const id = target.id ? `#${target.id}` : ''
    const classes = [...target.classList].slice(0, 2).map((name) => `.${name}`).join('')
    const box = target.getBoundingClientRect()
    return `${target.localName}${id}${classes} · ${Math.round(box.width)} × ${Math.round(box.height)}`
  }

  function draw() {
    session.frame = 0
    const { point, zoom, scale, settings } = session
    const context = zoom.getContext('2d')
    const ratio = devicePixelRatio
    const size = GRID * CELL * ratio
    const half = Math.floor(GRID / 2)
    context.imageSmoothingEnabled = false
    context.fillStyle = '#1f1e1d'
    context.fillRect(0, 0, size, size)
    context.drawImage(session.bitmap, Math.floor(point.x * scale) - half, Math.floor(point.y * scale) - half, GRID, GRID, 0, 0, size, size)
    const cells = Math.min(settings.sample, GRID)
    const start = (half - Math.floor(cells / 2)) * CELL * ratio
    context.lineWidth = 2 * ratio
    context.strokeStyle = '#ffffff'
    context.strokeRect(start, start, cells * CELL * ratio, cells * CELL * ratio)
    context.lineWidth = ratio
    context.strokeStyle = '#000000'
    context.strokeRect(start - ratio, start - ratio, cells * CELL * ratio + 2 * ratio, cells * CELL * ratio + 2 * ratio)
    const color = session.drag?.moved ? areaColor() : sampleAt(point)
    session.swatch.style.background = mytoolsColors.toHex(color)
    session.value.textContent = mytoolsColors.format(color, settings.format)
    session.element.textContent = session.drag?.moved ? `Average of ${Math.round(session.drag.width)} × ${Math.round(session.drag.height)} px` : describe(point)
    const lens = session.lens
    const width = lens.offsetWidth
    const height = lens.offsetHeight
    const left = point.x + 20 + width > innerWidth ? point.x - 20 - width : point.x + 20
    const top = point.y + 20 + height > innerHeight ? point.y - 20 - height : point.y + 20
    lens.style.left = `${Math.max(4, left)}px`
    lens.style.top = `${Math.max(4, top)}px`
  }

  function schedule() {
    if (!session.frame) session.frame = requestAnimationFrame(draw)
  }

  function areaColor() {
    const { drag, scale } = session
    return average(drag.x * scale, drag.y * scale, Math.max(1, drag.width * scale), Math.max(1, drag.height * scale))
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      const field = document.createElement('textarea')
      field.value = text
      field.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
      document.documentElement.append(field)
      field.select()
      const copied = document.execCommand('copy')
      field.remove()
      return copied
    }
  }

  async function remember(hex) {
    const key = 'color-picker:history'
    const history = (await chrome.storage.local.get(key))[key] ?? []
    await chrome.storage.local.set({ [key]: [{ hex, at: Date.now() }, ...history.filter((entry) => entry.hex !== hex)], 'color-picker:current': hex })
  }

  async function pick(color) {
    const { host, layer, settings } = session
    layer.hidden = true
    const hex = mytoolsColors.toHex(color)
    const text = mytoolsColors.format(color, settings.format)
    const copied = settings.autoCopy ? await copy(text) : false
    remember(hex).catch((error) => console.warn('MyTools could not save the color.', error))
    const toast = element('div', 'toast', host.shadowRoot)
    element('span', 'swatch', toast).style.background = hex
    element('span', '', toast).textContent = copied ? `Copied ${text}` : settings.autoCopy ? `Picked ${text}. Open MyTools to copy it.` : `Picked ${text}`
    const current = session
    current.closing = setTimeout(() => {
      if (session === current) stop()
      else host.remove()
    }, 1800)
  }

  function stop() {
    if (!session) return
    clearTimeout(session.closing)
    cancelAnimationFrame(session.frame)
    removeEventListener('keydown', session.onKey, true)
    removeEventListener('resize', stop)
    session.host.remove()
    session.bitmap.close()
    session = null
  }

  function onKey(event) {
    if (!session || session.layer.hidden) return
    const step = event.shiftKey ? 10 : 1
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (event.key === 'Escape') stop()
    else if (event.key === 'Enter') pick(sampleAt(session.point))
    else if (moves[event.key]) {
      session.point.x = Math.min(Math.max(session.point.x + moves[event.key][0], 0), innerWidth - 1)
      session.point.y = Math.min(Math.max(session.point.y + moves[event.key][1], 0), innerHeight - 1)
      schedule()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  async function start(imageUrl, settings) {
    stop()
    const bitmap = await decode(imageUrl)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(bitmap, 0, 0)
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data

    const host = document.createElement('div')
    host.id = HOST_ID
    for (const [name, value] of [['position', 'fixed'], ['inset', '0'], ['z-index', '2147483647'], ['display', 'block']]) host.style.setProperty(name, value, 'important')
    const root = host.attachShadow({ mode: 'open' })
    element('style', '', root).textContent = STYLE
    const layer = element('div', 'layer', root)
    layer.tabIndex = -1
    const bar = element('div', 'bar', layer)
    element('span', '', bar).textContent = 'Click a color, or drag over an area to average it'
    const outside = element('button', 'outside', bar)
    outside.type = 'button'
    outside.textContent = 'Pick outside the browser'
    outside.hidden = !('EyeDropper' in window)
    const area = element('div', 'area', layer)
    area.hidden = true
    const lens = element('div', 'lens', layer)
    const zoom = element('canvas', 'zoom', lens)
    zoom.width = GRID * CELL * devicePixelRatio
    zoom.height = GRID * CELL * devicePixelRatio
    const readout = element('div', 'readout', lens)
    const swatch = element('span', 'swatch', readout)
    const value = element('span', 'value', readout)
    const info = element('span', 'element', readout)
    document.documentElement.append(host)

    session = {
      host, layer, lens, zoom, area, swatch, value, element: info, bitmap, pixels, settings, onKey,
      imageWidth: bitmap.width, imageHeight: bitmap.height, scale: bitmap.width / innerWidth,
      point: { x: Math.round(innerWidth / 2), y: Math.round(innerHeight / 2) }, drag: null, frame: 0, closing: 0,
    }

    layer.addEventListener('pointermove', (event) => {
      session.point = { x: event.clientX, y: event.clientY }
      const drag = session.drag
      if (drag) {
        drag.moved ||= Math.hypot(event.clientX - drag.from.x, event.clientY - drag.from.y) >= DRAG_MIN
        Object.assign(drag, { x: Math.min(drag.from.x, event.clientX), y: Math.min(drag.from.y, event.clientY), width: Math.abs(event.clientX - drag.from.x), height: Math.abs(event.clientY - drag.from.y) })
        area.hidden = !drag.moved
        Object.assign(area.style, { left: `${drag.x}px`, top: `${drag.y}px`, width: `${drag.width}px`, height: `${drag.height}px` })
      }
      schedule()
    })
    layer.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('.bar')) return
      event.preventDefault()
      layer.setPointerCapture(event.pointerId)
      session.drag = { from: { x: event.clientX, y: event.clientY }, x: event.clientX, y: event.clientY, width: 0, height: 0, moved: false }
    })
    layer.addEventListener('pointerup', (event) => {
      const drag = session?.drag
      if (!drag) return
      session.point = { x: event.clientX, y: event.clientY }
      pick(drag.moved ? areaColor() : sampleAt(session.point))
    })
    layer.addEventListener('wheel', (event) => event.preventDefault(), { passive: false })
    outside.addEventListener('click', async () => {
      layer.hidden = true
      try {
        const { sRGBHex } = await new EyeDropper().open()
        await pick(mytoolsColors.parse(sRGBHex))
      } catch {
        stop()
      }
    })
    addEventListener('keydown', onKey, true)
    addEventListener('resize', stop)
    layer.focus()
    draw()
  }

  globalThis.mytoolsColorPicker = { start, stop }
})()
