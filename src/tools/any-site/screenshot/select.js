(() => {
  const HOST_ID = 'mytools-screenshot-area'
  const STYLE = `
    .layer { position: fixed; inset: 0; cursor: crosshair; background: rgb(0 0 0 / 0.25); touch-action: none; }
    .layer.dragging { background: transparent; }
    .box { position: fixed; outline: 1px solid #ffffff; box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.35); pointer-events: none; }
    .hint { position: fixed; inset-block-start: 16px; inset-inline-start: 50%; transform: translateX(-50%); margin: 0; padding: 8px 14px; border-radius: 999px; background: #1f1e1d; color: #faf9f5; font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; white-space: nowrap; pointer-events: none; }
    .layer.dragging .hint { display: none; }
  `

  function start() {
    if (document.getElementById(HOST_ID)) return
    const host = document.createElement('div')
    host.id = HOST_ID
    host.style.setProperty('position', 'fixed', 'important')
    host.style.setProperty('inset', '0', 'important')
    host.style.setProperty('z-index', '2147483647', 'important')
    const root = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = STYLE
    const layer = document.createElement('div')
    layer.className = 'layer'
    const box = document.createElement('div')
    box.className = 'box'
    box.hidden = true
    const hint = document.createElement('p')
    hint.className = 'hint'
    hint.textContent = 'Drag over the part you want to capture'
    layer.append(box, hint)
    root.append(style, layer)
    document.documentElement.append(host)

    let from = null
    let rect = null
    const clamp = (value, max) => Math.min(Math.max(value, 0), max)

    function close() {
      host.remove()
      removeEventListener('keydown', onKey, true)
    }

    function onKey(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }

    layer.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      layer.setPointerCapture(event.pointerId)
      from = { x: clamp(event.clientX, innerWidth), y: clamp(event.clientY, innerHeight) }
      rect = { x: from.x, y: from.y, width: 0, height: 0 }
    })

    layer.addEventListener('pointermove', (event) => {
      if (!from) return
      const x = clamp(event.clientX, innerWidth)
      const y = clamp(event.clientY, innerHeight)
      rect = { x: Math.min(from.x, x), y: Math.min(from.y, y), width: Math.abs(x - from.x), height: Math.abs(y - from.y) }
      layer.classList.add('dragging')
      box.hidden = false
      Object.assign(box.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` })
    })

    layer.addEventListener('pointerup', () => {
      const chosen = rect
      from = null
      close()
      if (!chosen || chosen.width < 4 || chosen.height < 4) return
      requestAnimationFrame(() => requestAnimationFrame(() => {
        chrome.runtime.sendMessage({ type: 'screenshot:area', ...chosen, viewport: innerWidth })
          .catch((error) => console.warn('MyTools could not capture the area.', error.message))
      }))
    })

    addEventListener('keydown', onKey, true)
  }

  globalThis.mytoolsScreenshotArea ??= start
  globalThis.mytoolsScreenshotArea()
})()
