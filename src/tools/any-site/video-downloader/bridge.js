(() => {
  const FLAG = 'video-downloader:h264'
  const frame = crypto.randomUUID()
  const asked = new Map()
  let jobId = null
  let queue = Promise.resolve()

  function dataUrl(bytes) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.addEventListener('load', () => resolve(reader.result), { once: true })
      reader.addEventListener('error', () => reject(reader.error), { once: true })
      reader.readAsDataURL(new Blob([bytes]))
    })
  }

  function toHook(message) {
    window.postMessage({ source: 'video-downloader:bridge', ...message }, '*')
  }

  function begin(capture) {
    jobId = capture.jobId
    toHook({ type: 'start', speed: capture.speed, fromStart: Boolean(capture.fromStart), quality: capture.quality ?? null })
  }

  function flag(on) {
    try {
      if (on) sessionStorage.setItem(FLAG, '1')
      else sessionStorage.removeItem(FLAG)
    } catch (error) {
      console.warn('MyTools could not mark this page for saving.', error)
    }
  }

  function flagged() {
    try {
      return sessionStorage.getItem(FLAG) === '1'
    } catch {
      return false
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'video-downloader:hook') return
    const message = event.data
    if (message.type === 'protected') {
      chrome.runtime.sendMessage({ type: 'video-downloader:protected' }).catch(() => undefined)
    } else if (message.type === 'ended' && jobId) {
      const id = jobId
      queue.then(() => chrome.runtime.sendMessage({ type: 'video-downloader:ended', jobId: id })).catch(() => undefined)
    } else if (message.type === 'details') {
      asked.get(message.id)?.(message.details)
      asked.delete(message.id)
    } else if (message.type === 'append' && jobId && message.bytes instanceof Uint8Array) {
      const id = jobId
      queue = queue
        .then(() => dataUrl(message.bytes))
        .then((data) => chrome.runtime.sendMessage({ type: 'video-downloader:chunk', jobId: id, buffer: `${frame}:${message.buffer}`, mime: message.mime, data }))
        .catch((error) => console.warn('MyTools could not pass a piece of the recording on.', error))
    }
  })

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === 'video-downloader:capture-start') {
      begin(message)
      respond({ started: true })
    } else if (message?.type === 'video-downloader:capture-stop') {
      jobId = null
      flag(false)
      toHook({ type: 'stop' })
      queue.then(() => respond({ stopped: true }))
      return true
    } else if (message?.type === 'video-downloader:prepare-h264') {
      flag(true)
      respond({ ready: true })
    } else if (message?.type === 'video-downloader:details') {
      const id = crypto.randomUUID()
      const timer = setTimeout(() => {
        asked.delete(id)
        respond({ found: false, title: '', qualities: [], live: false })
      }, 3000)
      asked.set(id, (details) => {
        clearTimeout(timer)
        respond(details)
      })
      toHook({ type: 'details', id })
      return true
    }
    return undefined
  })

  if (window === top && flagged()) {
    chrome.runtime
      .sendMessage({ type: 'video-downloader:pending' })
      .then((reply) => {
        if (reply?.value) begin(reply.value)
        else flag(false)
      })
      .catch((error) => console.warn('MyTools could not pick up the video it was saving.', error))
  }
})()
