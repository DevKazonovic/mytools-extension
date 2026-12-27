const ORIGINS = ['*://*/*']
const JOBS = 'video-downloader:jobs'
const TERMINAL = new Set(['done', 'failed', 'canceled'])
const KINDS = { hls: 'HLS', dash: 'DASH', subtitle: 'Subtitles' }
const YOUTUBE_QUALITIES = { hd1080: '1080p', hd720: '720p', large: '480p', medium: '360p', small: '240p', tiny: '144p' }
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
const $ = (id) => document.getElementById(`video-downloader-${id}`)
const rows = new Map()
const fileProgress = new Map()
let tab = null
let allowed = false
let wired = false
let frame = 0
let poll = 0
let shownItems = ''

const tabKey = () => `video-downloader:tab:${tab.id}`

function bytesText(bytes) {
  const units = ['bytes', 'KB', 'MB', 'GB']
  let value = bytes || 0
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit += 1
  }
  return `${unit < 2 ? Math.round(value) : decimal.format(value)} ${units[unit]}`
}

function timeText(seconds) {
  const total = Math.round(seconds || 0)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

function report(message) {
  $('error').textContent = message
  $('error').hidden = !message
}

async function run(type, fields = {}, button = null) {
  report('')
  if (button) button.disabled = true
  try {
    const reply = await chrome.runtime.sendMessage({ type: `video-downloader:${type}`, ...fields })
    if (!reply?.ok) throw new Error(reply?.error ?? 'MyTools did not answer. Reload MyTools on chrome://extensions and try again.')
    return reply.value
  } catch (error) {
    report(error.message)
    return null
  } finally {
    if (button) button.disabled = false
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(label, onClick) {
  const node = element('button', 'button small', label)
  node.type = 'button'
  node.addEventListener('click', () => onClick(node))
  return node
}

function row(text, detail, ...buttons) {
  const line = element('div', 'setting video-row')
  const label = element('span', 'video-label', text)
  if (detail) label.append(element('span', 'video-detail', detail))
  line.append(label)
  if (buttons.length) {
    const actions = element('div', 'video-actions')
    actions.append(...buttons)
    line.append(actions)
  }
  return line
}

function typeOf(item) {
  if (KINDS[item.kind]) return KINDS[item.kind]
  const extension = /\.([a-z0-9]{2,4})$/i.exec(new URL(item.url).pathname)?.[1]
  return (extension ?? item.mime.split('/')[1] ?? 'File').toUpperCase()
}

function qualityName(quality) {
  if (quality?.height) return `${quality.height}p`
  if (quality?.bandwidth) return `${decimal.format(quality.bandwidth / 1e6)} Mb/s`
  return 'Best quality'
}

function card(item) {
  const box = element('div', 'settings video-item')
  const head = element('div', 'setting video-head')
  const name = element('span', 'video-name', item.title)
  name.dir = 'auto'
  const badges = element('span', 'video-badges')
  badges.append(element('span', 'badge', typeOf(item)))
  if (item.info?.live) badges.append(element('span', 'badge badge-red', 'Live'))
  head.append(name, badges)
  box.append(head)
  const download = (fields, label) => (node) => run('download', { tabId: tab.id, itemId: item.id, label, ...fields }, node)
  if (item.kind === 'file' || item.kind === 'subtitle') {
    box.append(row(item.kind === 'subtitle' ? 'Subtitles file' : 'Whole file', item.size ? bytesText(item.size) : '', button('Download', download({}, ''))))
    return box
  }
  const { info } = item
  if (!info) box.append(row('Checking the stream…', ''))
  else if (info.protected) box.append(row('Protected (DRM), so it can’t be saved.', ''))
  else if (info.error) box.append(row('MyTools could not read this stream.', info.error, button('Try again', (node) => run('analyze', { tabId: tab.id }, node))))
  else if (info.unsupported) box.append(row(info.unsupported, ''))
  else if (info.live) {
    const best = info.qualities[0]
    box.append(row('Live stream', 'Records from now until you press Stop and save.', button('Record', download({ choice: best?.choice ?? null }, best ? qualityName(best) : ''))))
  } else {
    for (const quality of info.qualities.length ? info.qualities : [{ choice: null, height: 0, bandwidth: 0 }]) {
      const details = []
      if (info.duration) details.push(timeText(info.duration))
      if (info.duration && quality.bandwidth) details.push(`about ${bytesText((quality.bandwidth * info.duration) / 8)}`)
      const name = qualityName(quality)
      box.append(row(name, details.join(' · '), button('Download', download({ choice: quality.choice }, name === 'Best quality' ? '' : name))))
    }
    if (item.kind === 'hls' || info.audio) box.append(row('Audio only', 'M4A', button('Download', download({ audioOnly: true }, 'audio'))))
  }
  return box
}

function jobStatus(job) {
  if (job.state === 'starting') return 'Starting…'
  if (job.state === 'saving') return 'Saving the file…'
  if (job.state === 'done') return `Saved${job.bytes ? `, ${bytesText(job.bytes)}` : ''}.${job.note ? ` ${job.note}` : ''}`
  if (job.state === 'failed') return job.error || 'The download stopped.'
  if (job.state === 'canceled') return 'Canceled.'
  if (job.live) return `Recording · ${timeText(job.seconds)} · ${bytesText(job.bytes)}`
  const file = fileProgress.get(job.id)
  const progress = file?.progress ?? job.progress
  const parts = []
  if (progress !== null && progress !== undefined) parts.push(`${Math.floor(progress * 100)}%`)
  parts.push(bytesText(file?.bytes ?? job.bytes))
  if (job.speed) parts.push(`${bytesText(job.speed)}/s`)
  return parts.join(' · ')
}

function jobRow(job) {
  const line = element('div', 'setting video-job')
  const main = element('div', 'video-job-main')
  const name = element('span', 'video-name', job.label ? `${job.title} · ${job.label}` : job.title)
  name.dir = 'auto'
  main.append(name)
  if (job.state === 'running' && !job.live) {
    const bar = element('div', 'progress')
    bar.append(element('div', 'progress-bar'))
    main.append(bar)
  }
  main.append(element('span', job.state === 'failed' ? 'video-detail video-error' : 'video-detail'))
  line.append(main)
  const actions = []
  if (job.state === 'running' && job.live) actions.push(button('Stop and save', (node) => run('stop', { jobId: job.id }, node)))
  if (job.state === 'running' || job.state === 'starting') actions.push(button('Cancel', (node) => run('cancel', { jobId: job.id }, node)))
  if (job.state === 'done' && job.downloadId) actions.push(button('Show in folder', () => chrome.downloads.show(job.downloadId)))
  if (TERMINAL.has(job.state)) actions.push(button('Dismiss', (node) => run('dismiss', { jobId: job.id }, node)))
  if (actions.length) {
    const wrap = element('div', 'video-actions')
    wrap.append(...actions)
    line.append(wrap)
  }
  return line
}

function renderJobs(jobs) {
  const list = Object.values(jobs).sort((a, b) => TERMINAL.has(a.state) - TERMINAL.has(b.state) || b.started - a.started)
  $('jobs-section').hidden = !list.length
  const container = $('jobs')
  for (const [id, entry] of rows) {
    if (!jobs[id]) {
      entry.element.remove()
      rows.delete(id)
    }
  }
  list.forEach((job, index) => {
    let entry = rows.get(job.id)
    const key = `${job.state}|${job.live}|${job.downloadId}`
    if (!entry || entry.key !== key) {
      const element = jobRow(job)
      entry?.element.replaceWith(element)
      entry = { element, key }
      rows.set(job.id, entry)
    }
    entry.element.querySelector('.video-detail').textContent = jobStatus(job)
    const bar = entry.element.querySelector('.progress-bar')
    if (bar) bar.style.width = `${Math.round((fileProgress.get(job.id)?.progress ?? job.progress ?? 0) * 100)}%`
    if (container.children[index] !== entry.element) container.insertBefore(entry.element, container.children[index] ?? null)
  })
  const recording = list.some((job) => job.kind === 'record' && job.tabId === tab.id && !TERMINAL.has(job.state))
  $('record-start').disabled = recording
  $('record-start').textContent = recording ? 'Recording…' : 'Start recording'
  for (const node of $('youtube-card').querySelectorAll('button')) node.disabled = recording
}

async function renderYoutube() {
  const card = $('youtube-card')
  const reply = await chrome.runtime.sendMessage({ type: 'video-downloader:youtube', tabId: tab.id }).catch(() => null)
  const details = reply?.ok ? reply.value : null
  card.hidden = !details?.found
  $('youtube-failed').hidden = Boolean(details?.found)
  if (!details?.found) return
  const title = details.title || (tab.title ?? '').replace(/ - YouTube$/, '') || 'YouTube video'
  const head = element('div', 'setting video-head')
  const name = element('span', 'video-name', title)
  name.dir = 'auto'
  const badges = element('span', 'video-badges')
  badges.append(element('span', 'badge', 'YouTube'))
  if (details.live) badges.append(element('span', 'badge badge-red', 'Live'))
  head.append(name, badges)
  const save = (fields) => (node) => run('youtube-save', { tabId: tab.id, title, ...fields }, node)
  const rowsShown = [head]
  if (details.live) rowsShown.push(row('Live stream', 'Records from now until you press Stop and save.', button('Record', save({ live: true, quality: null, label: '' }))))
  else {
    for (const quality of details.qualities.length ? details.qualities : [null]) {
      const label = YOUTUBE_QUALITIES[quality] ?? 'Best quality'
      rowsShown.push(row(label, 'MP4', button('Save', save({ quality, label: quality ? label : '' }))))
    }
    rowsShown.push(row('Audio only', 'M4A', button('Save', save({ audioOnly: true, quality: null, label: 'audio' }))))
  }
  card.replaceChildren(...rowsShown)
  schedule()
}

function renderItems(state) {
  $('found').hidden = !allowed
  if (!allowed) return
  $('protected').hidden = !state.protected
  const signature = JSON.stringify(state.items.map((item) => [item.id, item.info]))
  if (signature !== shownItems) {
    $('items').replaceChildren(...state.items.map(card))
    shownItems = signature
  }
  $('items').hidden = !state.items.length
  $('empty').hidden = state.items.length > 0 || state.protected
  $('failed').hidden = true
}

async function render() {
  frame = 0
  try {
    const store = await chrome.storage.session.get([JOBS, tabKey()])
    renderJobs(store[JOBS] ?? {})
    renderItems(store[tabKey()] ?? { items: [], hidden: [], protected: false })
  } catch (error) {
    $('found').hidden = false
    $('items').hidden = true
    $('empty').hidden = true
    $('failed').hidden = false
    $('failed-detail').textContent = error.message
  }
}

function schedule() {
  frame ||= requestAnimationFrame(render)
}

function onChanged(changes, area) {
  if (area === 'session' && (changes[JOBS] || changes[tabKey()])) schedule()
}

async function pollFiles() {
  const jobs = (await chrome.storage.session.get(JOBS).catch(() => ({})))[JOBS] ?? {}
  const active = Object.values(jobs).filter((job) => job.file && job.state === 'running' && job.downloadId)
  for (const job of active) {
    const [download] = await chrome.downloads.search({ id: job.downloadId }).catch(() => [])
    if (download) fileProgress.set(job.id, { bytes: download.bytesReceived, progress: download.totalBytes > 0 ? download.bytesReceived / download.totalBytes : null })
  }
  if (active.length) schedule()
}

function wire() {
  wired = true
  $('allow').addEventListener('click', async () => {
    report('')
    const granted = await chrome.permissions.request({ origins: ORIGINS }).catch((error) => {
      report(`Chrome did not ask for access: ${error.message}`)
      return false
    })
    if (!granted) return
    allowed = true
    $('access').hidden = true
    schedule()
  })
  $('reload').addEventListener('click', () => chrome.tabs.reload(tab.id).catch((error) => report(`Chrome did not reload the page: ${error.message}`)))
  $('youtube-reload').addEventListener('click', () => chrome.tabs.reload(tab.id).catch((error) => report(`Chrome did not reload the page: ${error.message}`)))
  $('retry').addEventListener('click', schedule)
  $('record-start').addEventListener('click', (event) => {
    const speed = Number(document.querySelector('input[name="video-downloader-speed"]:checked')?.value ?? 1)
    run('record', { tabId: tab.id, speed, title: tab.title || new URL(tab.url).hostname }, event.currentTarget)
  })
}

export async function open(activeTab) {
  tab = activeTab
  if (!wired) wire()
  report('')
  shownItems = ''
  const web = /^https?:/.test(tab?.url ?? '')
  const youtube = web && /(^|\.)youtube\.com$/.test(new URL(tab.url).hostname)
  $('web-only').hidden = web
  $('youtube').hidden = !youtube
  $('record').hidden = !web || youtube
  allowed = web && !youtube && (await chrome.permissions.contains({ origins: ORIGINS }).catch(() => false))
  $('access').hidden = !web || youtube || allowed
  chrome.storage.onChanged.addListener(onChanged)
  clearInterval(poll)
  poll = setInterval(pollFiles, 1000)
  if (allowed) run('analyze', { tabId: tab.id })
  await render()
  if (!web || youtube) $('found').hidden = true
  if (youtube) await renderYoutube()
}

export function close() {
  chrome.storage.onChanged.removeListener(onChanged)
  clearInterval(poll)
  cancelAnimationFrame(frame)
  frame = 0
}
