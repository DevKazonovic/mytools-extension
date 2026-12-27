(() => {
  if (typeof MediaSource === 'undefined' || typeof SourceBuffer === 'undefined') return
  const YOUTUBE = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)
  const OTHER_CODECS = /vp0?[89]|av01|opus|webm/i
  const QUALITIES = ['hd1080', 'hd720', 'large', 'medium', 'small', 'tiny']
  const buffers = new Map()
  const times = new WeakMap()
  let next = 1
  let recording = false
  let speed = 1
  let timer = 0
  let watch = null

  const post = (message, transfer = []) => window.postMessage({ source: 'video-downloader:hook', ...message }, '*', transfer)

  function onlyH264() {
    try {
      if (!YOUTUBE || sessionStorage.getItem('video-downloader:h264') !== '1') return
    } catch {
      return
    }
    const isTypeSupported = MediaSource.isTypeSupported.bind(MediaSource)
    MediaSource.isTypeSupported = (type) => !OTHER_CODECS.test(type) && isTypeSupported(type)
    const canPlayType = HTMLMediaElement.prototype.canPlayType
    HTMLMediaElement.prototype.canPlayType = function (type) {
      return OTHER_CODECS.test(type) ? '' : canPlayType.call(this, type)
    }
    const capabilities = navigator.mediaCapabilities
    if (capabilities?.decodingInfo) {
      const decodingInfo = capabilities.decodingInfo.bind(capabilities)
      capabilities.decodingInfo = (config) => (OTHER_CODECS.test(`${config?.video?.contentType ?? ''} ${config?.audio?.contentType ?? ''}`) ? Promise.resolve({ supported: false, smooth: false, powerEfficient: false }) : decodingInfo(config))
    }
  }

  function hasHeader(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (let at = 0; at + 8 <= bytes.length; ) {
      const size = view.getUint32(at)
      if (bytes[at + 4] === 0x6d && bytes[at + 5] === 0x6f && bytes[at + 6] === 0x6f && bytes[at + 7] === 0x76) return true
      if (size < 8) return false
      at += size
    }
    return false
  }

  function send(info, bytes) {
    post({ type: 'append', buffer: info.id, mime: info.mime, bytes }, [bytes.buffer])
  }

  function player() {
    return document.getElementById('movie_player') ?? document.getElementById('shorts-player')
  }

  function inAd() {
    return Boolean(player()?.classList.contains('ad-showing'))
  }

  function mainVideo() {
    const inside = player()?.querySelector('video')
    if (inside) return inside
    return [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ?? null
  }

  function applySpeed() {
    if (inAd()) return
    for (const video of document.querySelectorAll('video')) {
      if (video.playbackRate !== speed) video.playbackRate = speed
    }
  }

  function details() {
    const box = player()
    const data = typeof box?.getVideoData === 'function' ? box.getVideoData() : null
    const levels = typeof box?.getAvailableQualityLevels === 'function' ? box.getAvailableQualityLevels() : []
    const video = mainVideo()
    return {
      found: Boolean(box && video),
      title: data?.title ?? '',
      qualities: QUALITIES.filter((level) => levels.includes(level)),
      live: Boolean(data?.isLive) || video?.duration === Infinity,
    }
  }

  async function prepare({ fromStart, quality }) {
    const started = Date.now()
    while (recording && Date.now() - started < 60000) {
      const video = mainVideo()
      if (video && video.readyState >= 1 && !inAd()) break
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    if (!recording || !watch) return
    const box = player()
    if (quality && typeof box?.setPlaybackQualityRange === 'function') box.setPlaybackQualityRange(quality, quality)
    const video = mainVideo()
    if (video && fromStart) {
      watch.video = video
      watch.muted = video.muted
      video.muted = true
      video.currentTime = 0
      video.play().catch(() => undefined)
    }
    watch.ready = true
  }

  function restore() {
    clearInterval(timer)
    if (speed !== 1) {
      speed = 1
      applySpeed()
    }
    if (watch?.video && watch.muted !== null) watch.video.muted = watch.muted
    watch = null
  }

  function finish() {
    if (!recording) return
    recording = false
    restore()
    post({ type: 'ended' })
  }

  function start(message) {
    recording = true
    speed = message.speed || 1
    watch = { ready: !(message.fromStart || message.quality), video: null, muted: null }
    for (const info of buffers.values()) if (info.init) send(info, info.init.slice())
    clearInterval(timer)
    if (speed !== 1) {
      applySpeed()
      timer = setInterval(applySpeed, 1000)
    }
    if (!watch.ready) prepare(message)
  }

  onlyH264()

  const addSourceBuffer = MediaSource.prototype.addSourceBuffer
  MediaSource.prototype.addSourceBuffer = function (mime) {
    const buffer = addSourceBuffer.call(this, mime)
    buffers.set(buffer, { id: next++, mime, init: null })
    this.addEventListener('sourceclose', () => buffers.delete(buffer), { once: true })
    return buffer
  }

  const appendBuffer = SourceBuffer.prototype.appendBuffer
  SourceBuffer.prototype.appendBuffer = function (data) {
    const info = buffers.get(this)
    if (info) {
      try {
        const view = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        if (hasHeader(view)) info.init = view.slice()
        if (recording) send(info, view.slice())
      } catch (error) {
        console.warn('MyTools could not copy a piece of this video.', error)
      }
    }
    return appendBuffer.call(this, data)
  }

  const setMediaKeys = HTMLMediaElement.prototype.setMediaKeys
  if (setMediaKeys) {
    HTMLMediaElement.prototype.setMediaKeys = function (mediaKeys) {
      if (mediaKeys) post({ type: 'protected' })
      return setMediaKeys.call(this, mediaKeys)
    }
  }

  document.addEventListener('ended', (event) => {
    if (recording && watch?.ready && event.target instanceof HTMLVideoElement && !inAd()) finish()
  }, true)

  document.addEventListener('timeupdate', (event) => {
    const video = event.target
    if (!(video instanceof HTMLVideoElement)) return
    const last = times.get(video) ?? 0
    times.set(video, video.currentTime)
    if (recording && watch?.ready && !inAd() && Number.isFinite(video.duration) && last > video.duration - 1.5 && video.currentTime < 1) finish()
  }, true)

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'video-downloader:bridge') return
    const message = event.data
    if (message.type === 'start') start(message)
    else if (message.type === 'stop') {
      recording = false
      restore()
    } else if (message.type === 'details') post({ type: 'details', id: message.id, details: details() })
  })
})()
