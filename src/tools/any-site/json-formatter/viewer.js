import { paint, rangesIn } from '/shared/find.js'
import { collapseAll, expandAll, hasBranches, jsonTree, materialize, reveal } from '/shared/json-view.js'

const MATCH_LIMIT = 10000
const STYLES = ['shared/ui.css', 'shared/json-view.css', 'tools/any-site/json-formatter/viewer.css']
const CHEVRON = (path) => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${path}"/></svg>`
const MARKUP = `
  <header class="json-bar">
    <div class="segmented" role="radiogroup" aria-label="Show">
      <label><input type="radio" name="json-formatter-mode" value="parsed" checked><span>Parsed</span></label>
      <label><input type="radio" name="json-formatter-mode" value="raw"><span>Raw</span></label>
    </div>
    <div class="json-find">
      <input class="input" type="search" placeholder="Find" aria-label="Find in this JSON" autocomplete="off" spellcheck="false">
      <button class="icon-button" type="button" data-step="-1" aria-label="Previous match" title="Previous match">${CHEVRON('m18 15l-6-6l-6 6')}</button>
      <button class="icon-button" type="button" data-step="1" aria-label="Next match" title="Next match">${CHEVRON('m6 9l6 6l6-6')}</button>
      <span class="json-count" aria-live="polite"></span>
    </div>
    <div class="json-actions">
      <button class="button small" type="button" data-fold="expand">Expand all</button>
      <button class="button small" type="button" data-fold="collapse">Collapse all</button>
      <button class="button small" type="button" data-copy="all">Copy</button>
    </div>
  </header>
  <main class="json-body"></main>
  <footer class="json-path" hidden>
    <code class="json-path-text" dir="ltr"></code>
    <div class="json-actions">
      <button class="button small" type="button" data-copy="path">Copy path</button>
      <button class="button small" type="button" data-copy="value">Copy value</button>
    </div>
  </footer>
`

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch (error) {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    if (!copied) throw error
  }
}

function wireCopy(button, getText) {
  const label = button.textContent
  button.addEventListener('click', async () => {
    try {
      await copy(getText())
      button.textContent = 'Copied'
      button.removeAttribute('title')
    } catch (error) {
      button.textContent = 'Copy failed'
      button.title = error.message
    }
    setTimeout(() => {
      button.textContent = label
    }, 1500)
  })
}

function loadStyles() {
  return Promise.all(
    STYLES.map((path) => {
      const existing = document.querySelector(`link[data-json-formatter="${path}"]`)
      if (existing) return null
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = chrome.runtime.getURL(path)
      link.dataset.jsonFormatter = path
      const loaded = new Promise((resolve, reject) => {
        link.addEventListener('load', resolve, { once: true })
        link.addEventListener('error', () => reject(new Error(`${path} did not load.`)), { once: true })
      })
      document.head.append(link)
      return loaded
    }),
  )
}

export async function show(value, text, wanted) {
  await loadStyles()
  if (!wanted()) return
  document.getElementById('json-formatter')?.remove()
  const root = document.createElement('div')
  root.id = 'json-formatter'
  root.className = 'json-app'
  root.innerHTML = MARKUP
  const $ = (selector) => root.querySelector(selector)
  const body = $('.json-body')
  const input = $('.json-find input')
  const count = $('.json-count')
  const pathBar = $('.json-path')
  const pathText = $('.json-path-text')
  const tree = jsonTree(value, 'JSON', { links: true })
  const raw = document.createElement('pre')
  raw.className = 'code json-raw'
  raw.dir = 'auto'
  raw.textContent = text
  const pretty = () => JSON.stringify(value, null, 2)
  let mode = 'parsed'
  let ranges = []
  let index = 0
  let timer = 0
  let current = null

  for (const button of root.querySelectorAll('[data-fold]')) button.hidden = !hasBranches(tree)

  function find(step) {
    paint([])
    const needle = input.value.trim().toLowerCase()
    const view = mode === 'parsed' ? tree : raw
    if (needle && view === tree) materialize(tree)
    ranges = needle ? rangesIn(view, needle, MATCH_LIMIT) : []
    if (!ranges.length) {
      count.textContent = needle ? 'No matches' : ''
      return
    }
    index = (((index + step) % ranges.length) + ranges.length) % ranges.length
    reveal(ranges[index].startContainer.parentElement)
    paint(ranges, index)
    count.textContent = `${index + 1} of ${ranges.length}${ranges.length === MATCH_LIMIT ? '+' : ''}`
    const top = $('.json-bar').getBoundingClientRect().bottom
    const bottom = pathBar.hidden ? innerHeight : pathBar.getBoundingClientRect().top
    const spot = ranges[index].getBoundingClientRect()
    if (spot.top < top || spot.bottom > bottom) scrollBy({ top: spot.top - top - (bottom - top) / 3 })
  }

  function setMode(next) {
    mode = next
    body.replaceChildren(mode === 'parsed' ? tree : raw)
    for (const button of root.querySelectorAll('[data-fold]')) button.hidden = mode !== 'parsed' || !hasBranches(tree)
    pathBar.hidden = mode !== 'parsed' || !current
    index = 0
    find(0)
  }

  $('.segmented').addEventListener('change', (event) => setMode(event.target.value))
  input.addEventListener('input', () => {
    clearTimeout(timer)
    index = 0
    timer = setTimeout(() => find(0), 120)
  })
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    clearTimeout(timer)
    find(event.shiftKey ? -1 : 1)
  })
  for (const button of root.querySelectorAll('[data-step]')) button.addEventListener('click', () => find(Number(button.dataset.step)))
  $('[data-fold="expand"]').addEventListener('click', () => {
    expandAll(tree)
    if (input.value.trim()) find(0)
  })
  $('[data-fold="collapse"]').addEventListener('click', () => {
    collapseAll(tree)
    if (input.value.trim()) find(0)
  })
  wireCopy($('[data-copy="all"]'), () => (mode === 'parsed' ? pretty() : text))
  wireCopy($('[data-copy="path"]'), () => current.path)
  wireCopy($('[data-copy="value"]'), () => (typeof current.value === 'string' ? current.value : JSON.stringify(current.value, null, 2)))
  tree.addEventListener('json-select', (event) => {
    current = event.detail
    pathText.textContent = current.path || 'Root'
    $('[data-copy="path"]').disabled = !current.path
    pathBar.hidden = false
    const covered = event.target.getBoundingClientRect().bottom - pathBar.getBoundingClientRect().top
    if (covered > 0) scrollBy({ top: covered + 8 })
  })

  body.append(tree)
  document.body.classList.add('json-page')
  document.body.append(root)
  document.dispatchEvent(new CustomEvent('json-formatter:loaded', { detail: text }))
  return root
}
