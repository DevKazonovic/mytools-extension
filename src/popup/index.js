import { tools } from '/tools/index.js'

const PINNED_KEY = 'popup:pinned'
const HIDDEN_KEY = 'popup:hidden'
const PINNED_GROUP = 'pinned'
const [[tab], stored] = await Promise.all([
  chrome.tabs.query({ active: true, currentWindow: true }),
  chrome.storage.sync.get([PINNED_KEY, HIDDEN_KEY]).then(
    (value) => ({ pinned: value[PINNED_KEY] ?? [], hidden: value[HIDDEN_KEY] ?? [] }),
    (error) => ({ pinned: [], hidden: [], error }),
  ),
])
const home = document.getElementById('home')
const failed = document.getElementById('failed')
const settings = document.getElementById('settings')
const search = document.getElementById('search')
const groupTabs = document.getElementById('tabs')
const shownTools = document.getElementById('shown-tools')
const siteTemplate = document.getElementById('site-template').content.firstElementChild
const toolTemplate = document.getElementById('tool-template').content.firstElementChild
const tabTemplate = document.getElementById('tab-template').content.firstElementChild
const settingGroupTemplate = document.getElementById('setting-group-template').content.firstElementChild
const settingTemplate = document.getElementById('setting-template').content.firstElementChild
const byId = new Map(tools.map((tool) => [tool.id, tool]))
const names = new Intl.ListFormat('en', { type: 'conjunction' })
const views = new Map()
const scripts = new Map()
let pinned = stored.pinned.filter((id) => byId.has(id))
let hidden = stored.hidden.filter((id) => byId.has(id))
let openGroup = null
let current = null
let failedTool = null
let dragged = null

const isShown = (tool) => !hidden.includes(tool.id)
const shownPins = () => pinned.map((id) => byId.get(id)).filter(isShown)
const matcher = (words) => (tool) => words.every((word) => `${tool.name} ${tool.note} ${tool.site}`.toLowerCase().includes(word))

function show(view) {
  for (const element of document.querySelectorAll('.view')) element.hidden = element !== view
}

function focusHome() {
  (search.hidden ? document.getElementById('all-hidden-settings') : search).focus()
}

function goHome() {
  current?.module.close?.()
  current = null
  show(home)
  renderHome()
  focusHome()
}

function showError(id, message) {
  const element = document.getElementById(id)
  element.textContent = message
  element.hidden = !message
}

function loadScript(path) {
  if (!scripts.has(path)) {
    scripts.set(path, new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = `/tools/${path}`
      script.addEventListener('load', resolve, { once: true })
      script.addEventListener('error', () => {
        scripts.delete(path)
        script.remove()
        reject(new Error(`tools/${path} did not load.`))
      }, { once: true })
      document.head.append(script)
    }))
  }
  return scripts.get(path)
}

async function loadView(tool) {
  for (const path of tool.scripts ?? []) await loadScript(path)
  const response = await fetch(`/tools/${tool.folder}/view.html`)
  if (!response.ok) throw new Error(`tools/${tool.folder}/view.html did not load (${response.status}).`)
  const section = document.createElement('section')
  section.className = 'view'
  section.hidden = true
  section.innerHTML = await response.text()
  for (const button of section.querySelectorAll('[data-back]')) button.addEventListener('click', goHome)
  failed.before(section)
  try {
    return { section, module: await import(`/tools/${tool.folder}/view.js`) }
  } catch (error) {
    section.remove()
    throw error
  }
}

function viewOf(tool) {
  if (!views.has(tool.id)) {
    const loading = loadView(tool)
    views.set(tool.id, loading)
    loading.catch(() => views.delete(tool.id))
  }
  return views.get(tool.id)
}

async function openTool(tool) {
  failedTool = null
  try {
    current = await viewOf(tool)
    show(current.section)
    await current.module.open(tab)
  } catch (error) {
    failedTool = tool
    document.getElementById('failed-title').textContent = tool.name
    document.getElementById('failed-detail').textContent = error?.message ?? String(error)
    show(failed)
  }
}

async function savePinned(next, { focus, announce }) {
  const previous = pinned
  pinned = next
  renderHome()
  document.querySelector(focus)?.focus()
  try {
    await chrome.storage.sync.set({ [PINNED_KEY]: pinned })
    showError('home-error', '')
    document.getElementById('announce').textContent = announce
  } catch (error) {
    pinned = previous
    renderHome()
    showError('home-error', `MyTools could not save your pinned tools: ${error.message}`)
  }
}

function withHiddenPins(order) {
  return [...order, ...pinned.filter((id) => !order.includes(id))]
}

function togglePin(tool) {
  const wasPinned = pinned.includes(tool.id)
  let focus = `[data-tool="${tool.id}"] .home-pin`
  if (wasPinned && openGroup === PINNED_GROUP && !search.value.trim()) {
    const order = shownPins().map((each) => each.id)
    const index = order.indexOf(tool.id)
    const neighbor = order[index + 1] ?? order[index - 1]
    if (neighbor) focus = `[data-tool="${neighbor}"] .home-pin`
    else openGroup = tool.site
  }
  savePinned(wasPinned ? pinned.filter((id) => id !== tool.id) : [...pinned, tool.id], {
    focus,
    announce: `${tool.name} ${wasPinned ? 'unpinned' : 'pinned'}.`,
  })
}

function moveWithKeys(event, tool) {
  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  const order = shownPins().map((each) => each.id)
  const from = order.indexOf(tool.id)
  const to = from + (event.key === 'ArrowUp' ? -1 : 1)
  if (to < 0 || to >= order.length) return
  order.splice(from, 1)
  order.splice(to, 0, tool.id)
  savePinned(withHiddenPins(order), { focus: `[data-tool="${tool.id}"] .home-open`, announce: `${tool.name} moved to ${to + 1} of ${order.length}.` })
}

function makeSortable(list) {
  for (const row of list.children) row.draggable = true
  list.addEventListener('dragstart', (event) => {
    dragged = event.target.closest('.home-tool')
    event.dataTransfer.effectAllowed = 'move'
    dragged.classList.add('dragging')
  })
  list.addEventListener('dragover', (event) => {
    if (!dragged) return
    event.preventDefault()
    const row = event.target.closest('.home-tool')
    if (!row || row === dragged) return
    const { top, height } = row.getBoundingClientRect()
    row[event.clientY < top + height / 2 ? 'before' : 'after'](dragged)
  })
  list.addEventListener('drop', (event) => event.preventDefault())
  list.addEventListener('dragend', () => {
    const tool = byId.get(dragged.dataset.tool)
    dragged.classList.remove('dragging')
    dragged = null
    const order = [...list.children].map((row) => row.dataset.tool)
    if (order.join() !== shownPins().map((each) => each.id).join()) savePinned(withHiddenPins(order), { focus: `[data-tool="${tool.id}"] .home-open`, announce: `${tool.name} moved to ${order.indexOf(tool.id) + 1} of ${order.length}.` })
  })
}

function toolRow(tool, sortable) {
  const row = toolTemplate.cloneNode(true)
  const isPinned = pinned.includes(tool.id)
  const open = row.querySelector('.home-open')
  const pin = row.querySelector('.home-pin')
  row.dataset.tool = tool.id
  row.querySelector('.tool-icon').style.setProperty('--icon', `url("/tools/${tool.folder}/icon.svg")`)
  row.querySelector('.tool-name').textContent = tool.name
  row.querySelector('.tool-note').textContent = tool.note
  open.addEventListener('click', () => openTool(tool))
  if (sortable) open.addEventListener('keydown', (event) => moveWithKeys(event, tool))
  pin.setAttribute('aria-pressed', String(isPinned))
  pin.setAttribute('aria-label', `${isPinned ? 'Unpin' : 'Pin'} ${tool.name}`)
  pin.title = isPinned ? 'Unpin' : 'Pin to the top'
  pin.addEventListener('click', () => togglePin(tool))
  return row
}

function groupList(pins, rest) {
  return [
    ...(pins.length ? [{ key: PINNED_GROUP, label: 'Pinned', tools: pins }] : []),
    ...Array.from(Map.groupBy(rest, (tool) => tool.site), ([site, siteTools]) => ({ key: site, label: site, tools: siteTools })),
  ]
}

function group({ key, label, tools: groupTools }, searching) {
  const sortable = key === PINNED_GROUP && !searching
  const element = siteTemplate.cloneNode(true)
  const heading = element.querySelector('.site-label')
  heading.textContent = label
  heading.classList.toggle('sr-only', !searching)
  const list = element.querySelector('.tool-list')
  list.append(...groupTools.map((tool) => toolRow(tool, sortable)))
  if (sortable) makeSortable(list)
  return element
}

function renderTabs(groups) {
  const keys = groups.map((each) => each.key).join('\n')
  if (groupTabs.dataset.keys !== keys) {
    groupTabs.replaceChildren(...groups.map(({ key, label }) => {
      const element = tabTemplate.cloneNode(true)
      element.querySelector('input').value = key
      element.querySelector('span').textContent = label
      return element
    }))
    groupTabs.dataset.keys = keys
  }
  for (const input of groupTabs.querySelectorAll('input')) input.checked = input.value === openGroup
  const label = groupTabs.querySelector('input:checked').parentElement
  const inset = groupTabs.firstElementChild.offsetLeft
  const start = label.offsetLeft - inset
  const end = label.offsetLeft + label.offsetWidth + inset
  if (start < groupTabs.scrollLeft) groupTabs.scrollLeft = start
  else if (end > groupTabs.scrollLeft + groupTabs.clientWidth) groupTabs.scrollLeft = end - groupTabs.clientWidth
}

function renderHome() {
  const shown = tools.filter(isShown)
  const query = search.value.trim()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = matcher(words)
  const searching = words.length > 0 && shown.length > 0
  const groups = searching
    ? groupList(shownPins().filter(matches), shown.filter((tool) => !pinned.includes(tool.id) && matches(tool)))
    : groupList(shownPins(), shown)
  if (!searching && !groups.some((each) => each.key === openGroup)) openGroup = groups[0]?.key ?? null
  search.hidden = !shown.length
  groupTabs.hidden = searching || !groups.length
  if (!groupTabs.hidden) renderTabs(groups)
  document.getElementById('sites').replaceChildren(...groups.filter((each) => searching || each.key === openGroup).map((each) => group(each, searching)))
  document.getElementById('all-hidden').hidden = shown.length > 0
  const noMatch = searching && !groups.length
  const hiddenMatches = noMatch ? tools.filter((tool) => !isShown(tool) && matches(tool)).map((tool) => tool.name) : []
  document.getElementById('no-match').hidden = !noMatch
  document.getElementById('no-match-title').textContent = `No tools match “${query}”`
  document.getElementById('no-match-hidden').textContent = `${names.format(hiddenMatches)} ${hiddenMatches.length === 1 ? 'is' : 'are'} hidden.`
  document.getElementById('no-match-hidden').hidden = !hiddenMatches.length
  document.getElementById('no-match-settings').hidden = !hiddenMatches.length
}

function renderSettings() {
  shownTools.replaceChildren(...Array.from(Map.groupBy(tools, (tool) => tool.site), ([site, siteTools]) => {
    const element = settingGroupTemplate.cloneNode(true)
    element.querySelector('.site-label').textContent = site
    element.querySelector('.settings').append(...siteTools.map((tool) => {
      const row = settingTemplate.cloneNode(true)
      const input = row.querySelector('input')
      const label = row.querySelector('label')
      input.id = `shown-${tool.id}`
      input.value = tool.id
      label.htmlFor = input.id
      label.textContent = tool.name
      return row
    }))
    return element
  }))
  syncSwitches()
}

function syncSwitches() {
  for (const input of shownTools.querySelectorAll('input')) input.checked = !hidden.includes(input.value)
}

async function saveHidden() {
  const previous = hidden
  hidden = [...shownTools.querySelectorAll('input')].filter((input) => !input.checked).map((input) => input.value)
  try {
    await chrome.storage.sync.set({ [HIDDEN_KEY]: hidden })
    showError('settings-error', '')
  } catch (error) {
    hidden = previous
    syncSwitches()
    showError('settings-error', `MyTools could not save this change: ${error.message}`)
  }
}

search.addEventListener('input', renderHome)
search.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') document.querySelector('#sites .home-open')?.click()
})
document.getElementById('clear-search').addEventListener('click', () => {
  search.value = ''
  renderHome()
  search.focus()
})
groupTabs.addEventListener('change', (event) => {
  openGroup = event.target.value
  renderHome()
})
groupTabs.addEventListener('wheel', (event) => {
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
  const next = Math.min(groupTabs.scrollWidth - groupTabs.clientWidth, Math.max(0, groupTabs.scrollLeft + event.deltaY))
  if (next === groupTabs.scrollLeft) return
  event.preventDefault()
  groupTabs.scrollLeft = next
}, { passive: false })
shownTools.addEventListener('change', saveHidden)
for (const button of document.querySelectorAll('[data-back]')) button.addEventListener('click', goHome)
for (const button of document.querySelectorAll('[data-settings]')) button.addEventListener('click', () => show(settings))
document.getElementById('failed-retry').addEventListener('click', () => failedTool && openTool(failedTool))
renderSettings()
renderHome()
if (stored.error) {
  showError('home-error', `MyTools could not load your pinned and hidden tools: ${stored.error.message}`)
  showError('settings-error', `MyTools could not load your hidden tools, so these switches are locked until you open MyTools again: ${stored.error.message}`)
  shownTools.disabled = true
}
show(home)
focusHome()
