(() => {
  if (globalThis.myspaceHideDistractions) return
  globalThis.myspaceHideDistractions = true

  const ACTIONS = new Set(['enabled', 'autoplayOff'])
  let autoplayTimer = null

  function turnOffAutoplay() {
    const toggle = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]')
    if (toggle?.offsetParent) toggle.click()
  }

  function apply(settings) {
    const hidden = settings.enabled ? Object.keys(settings).filter((name) => !ACTIONS.has(name) && settings[name] === true) : []
    if (hidden.length) document.documentElement.dataset.myspaceHide = hidden.join(' ')
    else delete document.documentElement.dataset.myspaceHide
    clearInterval(autoplayTimer)
    autoplayTimer = settings.enabled && settings.autoplayOff ? setInterval(turnOffAutoplay, 1000) : null
  }

  const signal = watchSettings(hideDistractionsSettings, apply)
  signal.addEventListener('abort', () => clearInterval(autoplayTimer))
})()
