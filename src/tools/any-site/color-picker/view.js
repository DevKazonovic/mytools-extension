const PAGE_FILES = ['tools/any-site/color-picker/colors.js', 'tools/any-site/color-picker/page-colors.js']
const HISTORY = 'color-picker:history'
const CURRENT = 'color-picker:current'
const SHOWN = 32
const KINDS = { hex: 'HEX', rgb: 'RGB', hsl: 'HSL' }
const EXAMPLES = { hex: '#c6613f', rgb: 'rgb(198, 97, 63)', hsl: 'hsl(15, 54%, 51%)' }
const { key, defaults } = colorPickerSettings
const $ = (id) => document.getElementById(`color-picker-${id}`)
let tab = null
let settings = defaults
let color = myspaceColors.parse(EXAMPLES.hex)
let hsv = myspaceColors.toHsv(color)
let saveTimer = 0
let copiedTimer = 0
let wired = false

function capturable(url) {
  try {
    const parsed = new URL(url ?? '')
    const store = parsed.hostname === 'chromewebstore.google.com' || (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore'))
    return ['http:', 'https:', 'file:'].includes(parsed.protocol) && !store
  } catch {
    return false
  }
}

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function swatch(hex, label) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'swatch-button'
  button.style.background = hex
  button.title = label
  button.setAttribute('aria-label', label)
  return button
}

async function remember(hex) {
  const history = (await chrome.storage.local.get(HISTORY))[HISTORY] ?? []
  await chrome.storage.local.set({ [HISTORY]: [{ hex, at: Date.now() }, ...history.filter((entry) => entry.hex !== hex)] })
}

async function copy(text, hex) {
  try {
    await navigator.clipboard.writeText(text)
    clearTimeout(copiedTimer)
    $('copied').textContent = `Copied ${text}`
    $('copied').hidden = false
    copiedTimer = setTimeout(() => {
      $('copied').hidden = true
    }, 2500)
    await remember(hex)
  } catch (error) {
    report(`MySpace could not copy the color: ${error.message}`)
  }
}

function renderColor(source) {
  const hex = myspaceColors.toHex(color)
  $('swatch').style.background = hex
  $('plane').style.setProperty('--plane-hue', `hsl(${hsv.h} 100% 50%)`)
  $('thumb').style.left = `${hsv.s}%`
  $('thumb').style.top = `${100 - hsv.v}%`
  $('plane').setAttribute('aria-valuetext', `Saturation ${Math.round(hsv.s)}%, brightness ${Math.round(hsv.v)}%`)
  if (source !== 'hue') $('hue').value = String(Math.round(hsv.h))
  for (const kind of Object.keys(KINDS)) {
    if (source === `input-${kind}`) continue
    $(kind).value = myspaceColors.format(color, kind)
    $(kind).removeAttribute('aria-invalid')
    $(`${kind}-error`).hidden = true
  }
}

function setColor(next, source) {
  color = next
  if (source !== 'plane' && source !== 'hue') hsv = myspaceColors.toHsv(color)
  renderColor(source)
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => chrome.storage.local.set({ [CURRENT]: myspaceColors.toHex(color) }).catch(() => undefined), 300)
}

function renderHistory(history) {
  const shown = history.slice(0, SHOWN)
  $('history').replaceChildren(...shown.map((entry) => {
    const button = swatch(entry.hex, entry.hex)
    button.addEventListener('click', () => choose(entry.hex))
    return button
  }))
  $('history').hidden = shown.length === 0
  $('history-empty').hidden = shown.length > 0
}

function choose(hex) {
  const parsed = myspaceColors.parse(hex)
  if (!parsed) return
  setColor(parsed)
  copy(myspaceColors.format(parsed, settings.format), myspaceColors.toHex(parsed))
}

function pageState(name) {
  for (const part of ['loading', 'empty', 'failed']) $(`page-${part}`).hidden = part !== name
  $('page').hidden = name !== 'colors'
  $('page-note').hidden = name !== 'colors'
}

function highlight(hex) {
  chrome.scripting
    .executeScript({ target: { tabId: tab.id }, func: (value) => globalThis.myspacePageColors?.highlight(value), args: [hex] })
    .catch(() => undefined)
}

async function analyze() {
  pageState('loading')
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: PAGE_FILES })
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => globalThis.myspacePageColors.analyze() })
    const colors = injection?.result ?? []
    if (!colors.length) return pageState('empty')
    $('page').replaceChildren(...colors.map(({ hex, count }) => {
      const button = swatch(hex, `${hex}, used by ${count} ${count === 1 ? 'element' : 'elements'}`)
      button.addEventListener('click', () => choose(hex))
      button.addEventListener('mouseenter', () => highlight(hex))
      button.addEventListener('focus', () => highlight(hex))
      button.addEventListener('mouseleave', () => highlight(''))
      button.addEventListener('blur', () => highlight(''))
      return button
    }))
    pageState('colors')
  } catch (error) {
    $('page-error').textContent = error.message
    pageState('failed')
  }
}

function renderSettings() {
  const { elements } = $('settings')
  elements.format.value = settings.format
  elements.autoCopy.checked = settings.autoCopy
  elements.sample.value = String(settings.sample)
}

async function saveSettings(event) {
  const { name, type, checked, value } = event.target
  if (!name) return
  const previous = settings
  settings = { ...settings, [name]: type === 'checkbox' ? checked : name === 'sample' ? Number(value) : value }
  try {
    await chrome.storage.sync.set({ [key]: settings })
  } catch (error) {
    settings = previous
    renderSettings()
    report(`MySpace could not save this setting: ${error.message}`)
  }
}

function planeAt(event) {
  const box = $('plane').getBoundingClientRect()
  const x = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1)
  const y = Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1)
  hsv = { ...hsv, s: x * 100, v: (1 - y) * 100 }
  setColor({ ...myspaceColors.fromHsv(hsv), a: color.a }, 'plane')
}

function wire() {
  wired = true
  $('pick').addEventListener('click', async () => {
    report('')
    try {
      const answer = await chrome.runtime.sendMessage({ type: 'color-picker:start', tabId: tab.id })
      if (!answer?.ok) throw new Error(answer?.message ?? 'MySpace did not answer.')
      window.close()
    } catch (error) {
      report(`MySpace could not start the eyedropper: ${error.message}`)
    }
  })
  const plane = $('plane')
  plane.addEventListener('pointerdown', (event) => {
    plane.setPointerCapture(event.pointerId)
    planeAt(event)
  })
  plane.addEventListener('pointermove', (event) => {
    if (plane.hasPointerCapture(event.pointerId)) planeAt(event)
  })
  plane.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 10 : 1
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    if (!moves[event.key]) return
    event.preventDefault()
    hsv = { ...hsv, s: Math.min(Math.max(hsv.s + moves[event.key][0], 0), 100), v: Math.min(Math.max(hsv.v + moves[event.key][1], 0), 100) }
    setColor({ ...myspaceColors.fromHsv(hsv), a: color.a }, 'plane')
  })
  $('hue').addEventListener('input', () => {
    hsv = { ...hsv, h: Number($('hue').value) }
    setColor({ ...myspaceColors.fromHsv(hsv), a: color.a }, 'hue')
  })
  for (const kind of Object.keys(KINDS)) {
    const input = $(kind)
    input.addEventListener('change', () => {
      const parsed = myspaceColors.parse(input.value)
      if (!parsed) {
        input.setAttribute('aria-invalid', 'true')
        $(`${kind}-error`).textContent = `Not a ${KINDS[kind]} color. Write it like ${EXAMPLES[kind]}.`
        $(`${kind}-error`).hidden = false
        return
      }
      setColor(parsed)
    })
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.dispatchEvent(new Event('change'))
    })
  }
  for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', () => copy(myspaceColors.format(color, button.dataset.copy), myspaceColors.toHex(color)))
  }
  $('page-retry').addEventListener('click', analyze)
  $('settings').addEventListener('change', saveSettings)
  $('settings').addEventListener('submit', (event) => event.preventDefault())
  $('shortcut-button').addEventListener('click', () => {
    chrome.tabs
      .create({ url: 'chrome://extensions/shortcuts' })
      .catch((error) => report(`MySpace could not open Chrome’s keyboard shortcuts page: ${error.message}`))
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[HISTORY]) renderHistory(changes[HISTORY].newValue ?? [])
  })
}

export async function open(currentTab) {
  tab = currentTab
  if (!wired) wire()
  report('')
  $('copied').hidden = true
  const ok = capturable(tab?.url)
  $('pick').disabled = !ok
  $('blocked').hidden = ok
  $('page-section').hidden = !ok
  try {
    const [synced, local] = await Promise.all([chrome.storage.sync.get(key), chrome.storage.local.get([HISTORY, CURRENT])])
    settings = { ...defaults, ...synced[key] }
    renderSettings()
    const saved = myspaceColors.parse(local[CURRENT] ?? '')
    if (saved) {
      color = saved
      hsv = myspaceColors.toHsv(color)
    }
    renderColor()
    renderHistory(local[HISTORY] ?? [])
  } catch (error) {
    report(`MySpace could not load the colors: ${error.message}`)
  }
  try {
    const commands = await chrome.commands.getAll()
    const shortcut = commands.find((command) => command.name === 'pick-color')?.shortcut
    $('shortcut-keys').textContent = shortcut || 'Not set'
    $('shortcut-button').textContent = shortcut ? 'Change' : 'Set'
  } catch (error) {
    report(`MySpace could not load the keyboard shortcut: ${error.message}`)
  }
  if (ok) analyze()
}
