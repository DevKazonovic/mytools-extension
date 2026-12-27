const STATUS = 'ad-blocker:status'
const STALE_RUN_MS = 3 * 60 * 1000
const { key, defaults } = adBlockerSettings
const number = new Intl.NumberFormat('en-US')
const $ = (id) => document.getElementById(`ad-blocker-${id}`)
let settings = defaults
let site = ''
let tabId = null
let wired = false

function siteOf(url) {
  try {
    const parsed = new URL(url ?? '')
    if (!['http:', 'https:'].includes(parsed.protocol)) return ''
    return parsed.hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(time).toLocaleString()
}

function switchError(message) {
  $('switch-error').textContent = message
  $('switch-error').hidden = !message
}

function renderSwitches() {
  const { elements } = $('switches')
  elements.enabled.checked = settings.enabled
  $('site-row').hidden = !site
  if (site) {
    $('site-label').textContent = `Block on ${site}`
    elements.site.checked = !settings.paused.includes(site)
    elements.site.disabled = !settings.enabled
  }
  $('switches').removeAttribute('aria-busy')
}

function renderStatus(status) {
  const running = status?.running && Date.now() - (status.startedAt ?? 0) < STALE_RUN_MS
  $('update').disabled = Boolean(running)
  $('update').textContent = running ? 'Updating…' : 'Update now'
  $('first').hidden = !(running && !status?.updatedAt)
  $('loading').hidden = !(status === undefined)
  $('failed').hidden = !(status?.error && !running)
  $('failed-detail').textContent = status?.error ?? ''
  const parts = []
  if (status?.updatedAt) parts.push(`${number.format(status.rules)} blocking rules and ${number.format(status.hiding)} hiding rules, updated ${ago(status.updatedAt)}.`)
  if (status?.skipped) parts.push(`${number.format(status.skipped)} filters use features Chrome’s blocking rules do not have, so MyTools skips them.`)
  $('summary').textContent = parts.join(' ')
  $('summary').hidden = !parts.length
  const template = $('list-row').content.firstElementChild
  $('lists').replaceChildren(...adBlockerLists.map((list) => {
    const row = template.cloneNode(true)
    const report = status?.lists?.find((entry) => entry.id === list.id)
    row.querySelector('.tool-name').textContent = list.title
    row.querySelector('.tool-note').textContent = report && !report.ok ? `${report.cached ? 'Using the last copy. ' : ''}${report.error}` : list.note
    if (report && !report.ok) row.querySelector('.tool-note').className = 'tool-note form-error'
    row.querySelector('.shortcut-keys').textContent = report?.filters ? `${number.format(report.filters)} filters` : ''
    return row
  }))
  $('lists').hidden = !status?.lists
  const youtubeKnown = status?.youtubeReady !== undefined
  $('youtube-on').hidden = !(youtubeKnown && status.youtubeReady)
  $('youtube-on').textContent = status?.youtubeRules ? `On. ${number.format(status.youtubeRules)} of uBlock’s YouTube rules remove the ad data from YouTube’s player. ${number.format(status.youtubeSkipped ?? 0)} newer ones use tricks MyTools does not run yet.` : 'On.'
  $('youtube-off').hidden = !(youtubeKnown && !status.youtubeReady)
}

async function saveSettings(next) {
  const previous = settings
  settings = next
  renderSwitches()
  try {
    await chrome.storage.sync.set({ [key]: settings })
  } catch (error) {
    settings = previous
    renderSwitches()
    switchError(`MyTools could not save this setting: ${error.message}`)
    return
  }
  switchError('')
  const answer = await chrome.runtime.sendMessage({ type: 'ad-blocker:apply' }).catch((error) => ({ ok: false, message: error.message }))
  if (!answer?.ok) {
    switchError(`MyTools saved this setting but could not apply it: ${answer?.message ?? 'it did not answer.'}`)
    return
  }
  if (site) chrome.tabs.reload(tabId).catch((error) => switchError(`MyTools could not reload this tab: ${error.message}`))
}

async function requestUpdate() {
  $('update').disabled = true
  $('update').textContent = 'Updating…'
  const answer = await chrome.runtime.sendMessage({ type: 'ad-blocker:update' }).catch((error) => ({ ok: false, message: error.message }))
  if (!answer?.ok) renderStatus({ ...(await chrome.storage.local.get(STATUS))[STATUS], running: false, error: answer?.message ?? 'MyTools did not answer.' })
}

function wire() {
  wired = true
  $('switches').addEventListener('change', (event) => {
    if (event.target.name === 'enabled') saveSettings({ ...settings, enabled: event.target.checked })
    if (event.target.name === 'site') {
      const paused = settings.paused.filter((entry) => entry !== site)
      saveSettings({ ...settings, paused: event.target.checked ? paused : [...paused, site] })
    }
  })
  $('update').addEventListener('click', requestUpdate)
  $('retry').addEventListener('click', requestUpdate)
  $('youtube-open').addEventListener('click', () => {
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }).catch((error) => switchError(`MyTools could not open its details page: ${error.message}`))
  })
  $('youtube-check').addEventListener('click', async () => {
    $('youtube-check').disabled = true
    await chrome.runtime.sendMessage({ type: 'ad-blocker:youtube' }).catch(() => undefined)
    $('youtube-check').disabled = false
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STATUS]) renderStatus(changes[STATUS].newValue)
  })
}

export async function open(tab) {
  if (!wired) wire()
  site = siteOf(tab?.url)
  tabId = tab?.id ?? null
  switchError('')
  try {
    const [synced, local] = await Promise.all([chrome.storage.sync.get(key), chrome.storage.local.get(STATUS)])
    settings = { ...defaults, ...synced[key] }
    renderSwitches()
    renderStatus(local[STATUS])
  } catch (error) {
    switchError(`MyTools could not load the ad blocker: ${error.message}`)
  }
}
