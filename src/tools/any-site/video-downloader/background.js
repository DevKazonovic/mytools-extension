(() => {
  const OFFSCREEN = 'tools/any-site/video-downloader/offscreen.html'
  const TYPES = ['media', 'xmlhttprequest', 'other']
  const URLS = ['http://*/*', 'https://*/*']
  const MEDIA_TYPE = /^(video|audio)\//
  const MEDIA_PATH = /\.(mp4|m4v|webm|mov|mkv|m4a|mp3|ogg|oga|opus|wav|flac|aac)$/
  const SKIP_HEADERS = new Set(['range', 'host', 'content-length', 'connection', 'sec-fetch-storage-access'])
  const RULE_BASE = 9000000
  const MAX_ITEMS = 60
  const RANK = { starting: 0, running: 1, saving: 2, done: 3, failed: 3, canceled: 3 }
  const sent = new Map()
  const tabs = new Map()
  const tabWrites = new Map()
  const analyzing = new Set()
  const rules = new Map()
  let jobs = null
  let jobWrite = Promise.resolve()
  let creating = null

  const tabKey = (tabId) => `video-downloader:tab:${tabId}`
  const pendingKey = (tabId) => `video-downloader:pending:${tabId}`

  async function tabState(tabId) {
    if (!tabs.has(tabId)) {
      const stored = (await chrome.storage.session.get(tabKey(tabId)))[tabKey(tabId)]
      if (!tabs.has(tabId)) tabs.set(tabId, stored ?? { items: [], hidden: [], protected: false })
    }
    return tabs.get(tabId)
  }

  function changeTab(tabId, change) {
    const write = (tabWrites.get(tabId) ?? Promise.resolve())
      .then(async () => {
        const state = await tabState(tabId)
        if (change(state) === false) return
        await chrome.storage.session.set({ [tabKey(tabId)]: state })
        const count = state.items.filter((item) => item.kind !== 'subtitle').length
        chrome.action.setBadgeText({ tabId, text: count ? String(count) : '' }).catch(() => undefined)
        chrome.action.setBadgeBackgroundColor({ tabId, color: '#c6613f' }).catch(() => undefined)
        chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }).catch(() => undefined)
      })
      .catch((error) => console.warn('MySpace could not keep the videos it found.', error))
    tabWrites.set(tabId, write)
    return write
  }

  async function jobList() {
    jobs ??= (await chrome.storage.session.get('video-downloader:jobs'))['video-downloader:jobs'] ?? {}
    return jobs
  }

  function changeJob(id, { create = false, fields }) {
    jobWrite = jobWrite
      .then(async () => {
        const list = await jobList()
        const current = list[id]
        if (!current && !create) return
        if (current && RANK[current.state] === 3) return
        const { state, ...rest } = fields
        list[id] = { ...current, ...rest, ...(state && !(current && RANK[state] < RANK[current.state]) ? { state } : {}) }
        const finished = Object.values(list).filter((job) => ['done', 'failed', 'canceled'].includes(job.state)).sort((a, b) => b.started - a.started)
        for (const job of finished.slice(20)) delete list[job.id]
        await chrome.storage.session.set({ 'video-downloader:jobs': list })
      })
      .catch((error) => console.warn('MySpace could not keep a download’s progress.', error))
    return jobWrite
  }

  function headerValue(headers, name) {
    return headers?.find((header) => header.name.toLowerCase() === name)?.value ?? ''
  }

  function kindOf(details) {
    if (details.method !== 'GET' || (details.statusCode !== 200 && details.statusCode !== 206)) return null
    const type = headerValue(details.responseHeaders, 'content-type').split(';')[0].trim().toLowerCase()
    const path = new URL(details.url).pathname.toLowerCase()
    if (type.includes('mpegurl') || (path.endsWith('.m3u8') && !MEDIA_TYPE.test(type))) return 'hls'
    if (type === 'application/dash+xml' || path.endsWith('.mpd')) return 'dash'
    if (type === 'text/vtt' || type === 'application/x-subrip' || /\.(vtt|srt)$/.test(path)) return /\d+\.(vtt|srt)$/.test(path) ? null : 'subtitle'
    if (details.type === 'media' && !type.includes('mp2t') && (MEDIA_TYPE.test(type) || MEDIA_PATH.test(path))) return 'file'
    return null
  }

  function sizeOf(details) {
    const range = headerValue(details.responseHeaders, 'content-range')
    const total = Number(range.split('/')[1])
    if (Number.isFinite(total) && total > 0) return total
    return details.statusCode === 200 ? Number(headerValue(details.responseHeaders, 'content-length')) || 0 : 0
  }

  function idOf(url) {
    let hash = 2166136261
    for (let index = 0; index < url.length; index += 1) hash = Math.imul(hash ^ url.charCodeAt(index), 16777619)
    return (hash >>> 0).toString(36)
  }

  async function rememberHeaders(url, headers) {
    const host = new URL(url).hostname
    const list = (headers ?? []).filter((header) => !SKIP_HEADERS.has(header.name.toLowerCase()) && typeof header.value === 'string')
    const names = new Set(list.map((header) => header.name.toLowerCase()))
    const requestHeaders = [
      ...list.map((header) => ({ header: header.name, operation: 'set', value: header.value })),
      ...['referer', 'origin', 'cookie'].filter((name) => !names.has(name)).map((header) => ({ header, operation: 'remove' })),
    ]
    if (!rules.size) {
      for (const rule of await chrome.declarativeNetRequest.getSessionRules()) {
        if (rule.id >= RULE_BASE && rule.condition.requestDomains?.length === 1) rules.set(rule.condition.requestDomains[0], rule.id)
      }
    }
    const id = rules.get(host) ?? RULE_BASE + rules.size + 1
    rules.set(host, id)
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [id],
      addRules: [{ id, priority: 2, action: { type: 'modifyHeaders', requestHeaders }, condition: { requestDomains: [host], tabIds: [chrome.tabs.TAB_ID_NONE] } }],
    })
  }

  async function prepare(item) {
    await rememberHeaders(item.url, item.headers)
    await offscreen()
  }

  async function offscreen() {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL(OFFSCREEN)] })
    if (contexts.length) return
    creating ??= chrome.offscreen
      .createDocument({ url: OFFSCREEN, reasons: ['BLOBS', 'DOM_PARSER'], justification: 'Joins the pieces of a video stream into one file and keeps it until Chrome saves it.' })
      .finally(() => {
        creating = null
      })
    await creating
  }

  function toOffscreen(type, fields) {
    return chrome.runtime.sendMessage({ type: `video-downloader:${type}`, ...fields })
  }

  function toPage(tabId, type, fields = {}, frameId = undefined) {
    return chrome.tabs.sendMessage(tabId, { type: `video-downloader:${type}`, ...fields }, frameId === undefined ? undefined : { frameId })
  }

  async function analyze(tabId, item) {
    if (analyzing.has(item.id)) return
    analyzing.add(item.id)
    try {
      await prepare(item)
      const reply = await toOffscreen('inspect', { item: { kind: item.kind, url: item.url } })
      await changeTab(tabId, (state) => {
        const found = state.items.find((each) => each.id === item.id)
        if (!found) return false
        found.info = reply?.info ?? { error: reply?.error ?? 'MySpace could not read this stream.', protected: Boolean(reply?.protected) }
        const children = reply?.info?.children ?? []
        if (children.length) {
          state.hidden = [...new Set([...state.hidden, ...children])]
          state.items = state.items.filter((each) => !children.includes(each.url))
        }
        return true
      })
    } catch (error) {
      await changeTab(tabId, (state) => {
        const found = state.items.find((each) => each.id === item.id)
        if (!found) return false
        found.info = { error: error.message }
        return true
      })
    } finally {
      analyzing.delete(item.id)
    }
  }

  async function found(details, kind, headers) {
    const tab = await chrome.tabs.get(details.tabId).catch(() => null)
    if (!tab) return
    const item = {
      id: idOf(details.url),
      kind,
      url: details.url,
      size: kind === 'file' ? sizeOf(details) : 0,
      mime: headerValue(details.responseHeaders, 'content-type').split(';')[0].trim(),
      title: tab.title || new URL(tab.url || details.url).hostname,
      page: tab.url ?? '',
      headers,
      found: Date.now(),
      info: null,
    }
    let added = false
    await changeTab(details.tabId, (state) => {
      if (state.hidden.includes(item.url) || state.items.some((each) => each.id === item.id)) return false
      if (kind === 'subtitle' && state.items.filter((each) => each.kind === 'subtitle').length >= 10) return false
      state.items = [...state.items, item].slice(-MAX_ITEMS)
      added = true
      return true
    })
    if (added && (kind === 'hls' || kind === 'dash')) analyze(details.tabId, item)
  }

  chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      if (details.tabId < 0) return
      sent.set(details.requestId, details.requestHeaders)
      if (sent.size > 2000) sent.delete(sent.keys().next().value)
    },
    { urls: URLS, types: TYPES },
    ['requestHeaders', 'extraHeaders'],
  )

  chrome.webRequest.onHeadersReceived.addListener(
    (details) => {
      const headers = sent.get(details.requestId)
      sent.delete(details.requestId)
      if (details.tabId < 0) return
      const kind = kindOf(details)
      if (kind) found(details, kind, headers)
    },
    { urls: URLS, types: TYPES },
    ['responseHeaders'],
  )

  chrome.webRequest.onErrorOccurred.addListener((details) => sent.delete(details.requestId), { urls: URLS, types: TYPES })

  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (details.tabId >= 0) changeTab(details.tabId, (state) => {
        state.items = []
        state.hidden = []
        state.protected = false
        return true
      })
    },
    { urls: URLS, types: ['main_frame'] },
  )

  chrome.tabs.onRemoved.addListener((tabId) => {
    tabs.delete(tabId)
    tabWrites.delete(tabId)
    chrome.storage.session.remove([tabKey(tabId), pendingKey(tabId)]).catch(() => undefined)
    jobList().then((list) => {
      for (const job of Object.values(list)) if (job.tabId === tabId && job.kind === 'record' && RANK[job.state] < 2) stop(job.id)
    })
  })

  function fileName(title, label, extension) {
    const base = `${title}${label ? ` ${label}` : ''}`.replace(/[\\/:*?"<>|~\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100)
    return `${base || 'Video'}.${extension}`
  }

  function extensionOf(item) {
    const path = new URL(item.url).pathname.toLowerCase()
    const match = /\.([a-z0-9]{2,4})$/.exec(path)
    if (match) return match[1]
    if (item.mime.includes('webm')) return 'webm'
    if (item.mime.startsWith('audio/')) return item.mime.includes('mpeg') ? 'mp3' : 'm4a'
    return item.kind === 'subtitle' ? 'vtt' : 'mp4'
  }

  async function startDownload({ tabId, itemId, choice, audioOnly, label }) {
    const state = await tabState(tabId)
    const item = state.items.find((each) => each.id === itemId)
    if (!item) throw new Error('This video is no longer on the page. Reload the page and try again.')
    const id = crypto.randomUUID()
    const live = Boolean(item.info?.live)
    await changeJob(id, { create: true, fields: { id, tabId, title: item.title, label: label ?? '', kind: item.kind, state: 'starting', live, audioOnly: Boolean(audioOnly), started: Date.now(), bytes: 0, progress: null, speed: 0, seconds: 0 } })
    await rememberHeaders(item.url, item.headers)
    if (item.kind === 'file' || item.kind === 'subtitle') {
      const downloadId = await chrome.downloads.download({ url: item.url, filename: fileName(item.title, label, extensionOf(item)), conflictAction: 'uniquify' })
      await changeJob(id, { fields: { state: 'running', downloadId, file: true } })
      return id
    }
    await offscreen()
    await toOffscreen('start', { job: { id, kind: item.kind, url: item.url, choice: choice ?? null, audioOnly: Boolean(audioOnly) } })
    return id
  }

  async function startRecording({ tabId, speed, title }) {
    const id = crypto.randomUUID()
    await offscreen()
    await changeJob(id, { create: true, fields: { id, tabId, title, label: 'recording', kind: 'record', state: 'running', live: true, started: Date.now(), bytes: 0, progress: null, speed: 0, seconds: 0 } })
    await toOffscreen('record-start', { job: { id } })
    try {
      await toPage(tabId, 'capture-start', { jobId: id, speed })
    } catch {
      await toOffscreen('abort', { jobId: id })
      await changeJob(id, { fields: { state: 'failed', error: 'Reload the page, then start recording again. MySpace reaches pages that loaded after it was installed or updated.' } })
    }
    return id
  }

  async function startYoutube({ tabId, quality, label, audioOnly, live, title }) {
    const id = crypto.randomUUID()
    await offscreen()
    await changeJob(id, { create: true, fields: { id, tabId, title, label: label ?? '', kind: 'record', youtube: true, audioOnly: Boolean(audioOnly), state: 'starting', live: true, started: Date.now(), bytes: 0, progress: null, speed: 0, seconds: 0 } })
    await toOffscreen('record-start', { job: { id, audioOnly: Boolean(audioOnly) } })
    await chrome.storage.session.set({ [pendingKey(tabId)]: { jobId: id, speed: live ? 1 : 16, fromStart: !live, quality: quality ?? null } })
    try {
      await toPage(tabId, 'prepare-h264', {}, 0)
      await chrome.tabs.reload(tabId)
    } catch {
      await chrome.storage.session.remove(pendingKey(tabId))
      await toOffscreen('abort', { jobId: id })
      await changeJob(id, { fields: { state: 'failed', error: 'Reload the YouTube page, then try again. MySpace reaches pages that loaded after it was installed or updated.' } })
    }
    return id
  }

  async function takePending(sender) {
    if (!sender.tab || sender.frameId !== 0) return null
    const key = pendingKey(sender.tab.id)
    const pending = (await chrome.storage.session.get(key))[key] ?? null
    if (!pending) return null
    await chrome.storage.session.remove(key)
    const job = (await jobList())[pending.jobId]
    if (!job || RANK[job.state] > 1) return null
    await changeJob(pending.jobId, { fields: { state: 'running' } })
    return pending
  }

  async function ended(sender) {
    const job = Object.values(await jobList()).find((each) => each.tabId === sender.tab?.id && each.kind === 'record' && each.state === 'running')
    if (job) await stop(job.id)
  }

  async function stop(jobId) {
    const job = (await jobList())[jobId]
    if (!job) return
    if (job.kind === 'record') {
      await toPage(job.tabId, 'capture-stop').catch(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    await changeJob(jobId, { fields: { state: 'saving' } })
    await toOffscreen('finish', { jobId }).catch(() => undefined)
  }

  async function cancel(jobId) {
    const job = (await jobList())[jobId]
    if (!job) return
    if (job.file && job.downloadId) await chrome.downloads.cancel(job.downloadId).catch(() => undefined)
    if (job.kind === 'record') {
      await chrome.storage.session.remove(pendingKey(job.tabId)).catch(() => undefined)
      await toPage(job.tabId, 'capture-stop').catch(() => undefined)
    }
    if (!job.file) await toOffscreen('abort', { jobId }).catch(() => undefined)
    await changeJob(jobId, { fields: { state: 'canceled' } })
  }

  async function saveBlob({ jobId, url, extension, size, note }) {
    const job = (await jobList())[jobId]
    if (!job) return
    const label = job.audioOnly ? 'audio' : job.label
    try {
      const downloadId = await chrome.downloads.download({ url, filename: fileName(job.title, label, extension), conflictAction: 'uniquify' })
      await changeJob(jobId, { fields: { state: 'saving', downloadId, bytes: size, note: note ?? '', blob: true } })
    } catch (error) {
      await changeJob(jobId, { fields: { state: 'failed', error: `Chrome did not save the file: ${error.message}` } })
      toOffscreen('release', { jobId }).catch(() => undefined)
    }
  }

  chrome.downloads.onChanged.addListener(async (delta) => {
    if (!delta.state && !delta.error) return
    const list = await jobList()
    const job = Object.values(list).find((each) => each.downloadId === delta.id)
    if (!job) return
    if (delta.state?.current === 'complete') {
      const [download] = await chrome.downloads.search({ id: delta.id }).catch(() => [])
      await changeJob(job.id, { fields: { state: 'done', progress: 1, finished: Date.now(), bytes: download?.fileSize || job.bytes } })
      if (job.blob) toOffscreen('release', { jobId: job.id }).catch(() => undefined)
    } else if (delta.state?.current === 'interrupted' && job.state !== 'canceled') {
      await changeJob(job.id, { fields: { state: 'failed', error: `The download stopped: ${delta.error?.current ?? 'unknown reason'}.` } })
      if (job.blob) toOffscreen('release', { jobId: job.id }).catch(() => undefined)
    }
  })

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    const reply = (promise) => {
      promise.then((value) => respond({ ok: true, value }), (error) => respond({ ok: false, error: error?.message ?? String(error) }))
      return true
    }
    switch (message?.type) {
      case 'video-downloader:download':
        return reply(startDownload(message))
      case 'video-downloader:record':
        return reply(startRecording(message))
      case 'video-downloader:youtube':
        return reply(toPage(message.tabId, 'details', {}, 0))
      case 'video-downloader:youtube-save':
        return reply(startYoutube(message))
      case 'video-downloader:pending':
        return reply(takePending(sender))
      case 'video-downloader:ended':
        ended(sender)
        return undefined
      case 'video-downloader:stop':
        return reply(stop(message.jobId))
      case 'video-downloader:cancel':
        return reply(cancel(message.jobId))
      case 'video-downloader:dismiss':
        return reply(jobList().then((list) => {
          delete list[message.jobId]
          return chrome.storage.session.set({ 'video-downloader:jobs': list })
        }))
      case 'video-downloader:analyze':
        return reply(tabState(message.tabId).then((state) => {
          for (const item of state.items) if ((item.kind === 'hls' || item.kind === 'dash') && (!item.info || item.info.error)) analyze(message.tabId, item)
        }))
      case 'video-downloader:progress':
        changeJob(message.job.id, { fields: message.job })
        return undefined
      case 'video-downloader:save':
        saveBlob(message)
        return undefined
      case 'video-downloader:protected':
        if (sender.tab?.id >= 0) changeTab(sender.tab.id, (state) => {
          if (state.protected) return false
          state.protected = true
          return true
        })
        return undefined
    }
    return undefined
  })
})()
