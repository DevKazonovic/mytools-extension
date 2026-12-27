(() => {
  if (globalThis.mytoolsScreenshot) return

  const STYLE = '* { scroll-behavior: auto !important; scrollbar-width: none !important; } *::-webkit-scrollbar { display: none !important; }'
  const WATCHDOG_MS = 15000
  let state = null
  let watchdog = null

  const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  function keepAlive() {
    clearTimeout(watchdog)
    watchdog = setTimeout(restore, WATCHDOG_MS)
  }

  function setStyle(element, name, value) {
    state.styles.push({ element, name, value: element.style.getPropertyValue(name), priority: element.style.getPropertyPriority(name) })
    element.style.setProperty(name, value, 'important')
  }

  function visibleArea(rect) {
    const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0)
    const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0)
    return width > 0 && height > 0 ? width * height : 0
  }

  function innerScroller() {
    let best = null
    let bestArea = 0
    for (const element of document.querySelectorAll('body, body *')) {
      if (element.scrollHeight <= element.clientHeight + 1) continue
      if (!/(auto|scroll|overlay)/.test(getComputedStyle(element).overflowY)) continue
      const area = visibleArea(element.getBoundingClientRect())
      if (area > bestArea) {
        best = element
        bestArea = area
      }
    }
    return bestArea >= innerWidth * innerHeight * 0.3 ? best : null
  }

  async function prepare() {
    if (state) restore()
    const root = document.scrollingElement || document.documentElement
    const sheet = document.createElement('style')
    sheet.textContent = STYLE
    document.documentElement.append(sheet)
    const pageScrolls = root.scrollHeight > innerHeight + 1 || root.scrollWidth > innerWidth + 1
    const scroller = pageScrolls ? null : innerScroller()
    state = { sheet, scroller, x: scroller ? scroller.scrollLeft : scrollX, y: scroller ? scroller.scrollTop : scrollY, styles: [], fixed: [] }
    const sticky = []
    for (const element of document.querySelectorAll('body *')) {
      const { position } = getComputedStyle(element)
      if (position === 'sticky') sticky.push(element)
      else if (position === 'fixed') {
        const rect = element.getBoundingClientRect()
        state.fixed.push({ element, top: rect.top + rect.height / 2 < innerHeight / 2, value: element.style.getPropertyValue('visibility'), priority: element.style.getPropertyPriority('visibility') })
      }
    }
    for (const element of sticky) setStyle(element, 'position', 'static')
    for (const { element, value, priority } of state.fixed) state.styles.push({ element, name: 'visibility', value, priority })
    scrollTarget(0, 0)
    await frames()
    keepAlive()
    const target = scroller ?? root
    const box = scroller ? scroller.getBoundingClientRect() : null
    return {
      width: target.scrollWidth,
      height: target.scrollHeight,
      viewWidth: scroller ? scroller.clientWidth : innerWidth,
      viewHeight: scroller ? scroller.clientHeight : innerHeight,
      area: scroller
        ? { x: box.left + scroller.clientLeft, y: box.top + scroller.clientTop, width: scroller.clientWidth, height: scroller.clientHeight }
        : { x: 0, y: 0, width: innerWidth, height: innerHeight },
      viewport: innerWidth,
      ratio: devicePixelRatio,
    }
  }

  function scrollTarget(x, y) {
    if (state.scroller) {
      state.scroller.scrollLeft = x
      state.scroller.scrollTop = y
    } else window.scrollTo(x, y)
  }

  async function show(x, y, firstRow, lastRow) {
    if (!state) throw new Error('The page was reset while MyTools captured it. Start the capture again.')
    keepAlive()
    for (const { element, top, value, priority } of state.fixed) {
      if (!(top ? firstRow : lastRow)) element.style.setProperty('visibility', 'hidden', 'important')
      else if (value) element.style.setProperty('visibility', value, priority)
      else element.style.removeProperty('visibility')
    }
    scrollTarget(x, y)
    await frames()
    await wait(120)
    return state.scroller ? { x: state.scroller.scrollLeft, y: state.scroller.scrollTop } : { x: scrollX, y: scrollY }
  }

  function restore() {
    clearTimeout(watchdog)
    if (!state) return
    for (const { element, name, value, priority } of state.styles.reverse()) {
      if (value) element.style.setProperty(name, value, priority)
      else element.style.removeProperty(name)
    }
    state.sheet.remove()
    scrollTarget(state.x, state.y)
    state = null
  }

  globalThis.mytoolsScreenshot = { prepare, show, restore }
})()
