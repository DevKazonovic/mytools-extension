(() => {
  if (globalThis.mytoolsPageColors) return

  const HOST_ID = 'mytools-color-highlight'
  const LIMIT = 48
  let found = new Map()
  let probe = null
  const cache = new Map()

  function hexOf(value) {
    if (!value || value === 'transparent') return null
    if (cache.has(value)) return cache.get(value)
    probe ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    probe.clearRect(0, 0, 1, 1)
    probe.fillStyle = '#000000'
    probe.fillStyle = value
    probe.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
    const hex = a === 0 ? null : mytoolsColors.toHex({ r, g, b, a: a / 255 })
    cache.set(value, hex)
    return hex
  }

  function hasOwnText(element) {
    for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) return true
    return false
  }

  function analyze() {
    clear()
    found = new Map()
    const add = (value, element) => {
      const hex = hexOf(value)
      if (!hex) return
      if (!found.has(hex)) found.set(hex, new Set())
      found.get(hex).add(element)
    }
    for (const element of document.querySelectorAll('body, body *')) {
      if (element.id === HOST_ID || !element.getClientRects().length) continue
      const style = getComputedStyle(element)
      if (style.visibility === 'hidden') continue
      add(style.backgroundColor, element)
      if (hasOwnText(element)) add(style.color, element)
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none') add(style[`border${side}Color`], element)
      }
    }
    return [...found].map(([hex, elements]) => ({ hex, count: elements.size })).sort((a, b) => b.count - a.count).slice(0, LIMIT)
  }

  function clear() {
    document.getElementById(HOST_ID)?.remove()
  }

  function highlight(hex) {
    clear()
    const elements = found.get(hex)
    if (!elements?.size) return 0
    const host = document.createElement('div')
    host.id = HOST_ID
    for (const [name, value] of [['position', 'fixed'], ['inset', '0'], ['z-index', '2147483646'], ['pointer-events', 'none'], ['display', 'block']]) host.style.setProperty(name, value, 'important')
    const root = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = '.box { position: fixed; outline: 2px solid #c6613f; outline-offset: -1px; background: rgb(198 97 63 / 0.12); border-radius: 2px; }'
    root.append(style)
    let shown = 0
    for (const element of elements) {
      if (!element.isConnected) continue
      const rect = element.getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth || !rect.width || !rect.height) continue
      const box = document.createElement('div')
      box.className = 'box'
      Object.assign(box.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` })
      root.append(box)
      shown += 1
    }
    document.documentElement.append(host)
    return shown
  }

  globalThis.mytoolsPageColors = { analyze, highlight, clear }
})()
