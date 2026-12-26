(() => {
  const BUTTON = 'myspace-file-list-button'
  const STATE = 'data-myspace-file-list'
  const observer = new MutationObserver(schedule)
  let settings = fileListSettings.defaults
  let scheduled = false

  function createButton() {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `${BUTTON} tooltipped tooltipped-n`
    button.append(createOcticon('chevron-right'))
    button.addEventListener('click', () => {
      chrome.storage.sync
        .set({ [fileListSettings.key]: { ...settings, fileListCollapsed: !settings.fileListCollapsed } })
        .catch((error) => console.error('MySpace could not save the file list state.', error))
    })
    return button
  }

  function apply(content) {
    const box = content.parentElement
    const details =
      box.querySelector('[data-testid="latest-commit-details"]') ?? document.querySelector('[data-testid="latest-commit-details"]')
    if (!details) return
    const row = details.parentElement
    let button = [...row.children].find((child) => child.classList.contains(BUTTON))
    if (!button) {
      button = createButton()
      row.append(button)
    }
    const collapsed = settings.fileListCollapsed
    assign(box, STATE, collapsed ? 'collapsed' : 'expanded')
    assign(button, 'aria-expanded', String(!collapsed))
    assign(button, 'aria-label', collapsed ? 'Expand file list' : 'Collapse file list')
  }

  function scan() {
    scheduled = false
    if (signal.aborted || !settings.fileListEnabled) return
    for (const content of document.querySelectorAll('[data-testid="directory-content"]')) apply(content)
  }

  function schedule() {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(scan)
  }

  function start() {
    observer.observe(document.body, { childList: true, subtree: true })
    scan()
  }

  function stop() {
    observer.disconnect()
    for (const button of document.querySelectorAll(`.${BUTTON}`)) button.remove()
    for (const box of document.querySelectorAll(`[${STATE}]`)) box.removeAttribute(STATE)
  }

  const signal = watchSettings(fileListSettings, (next) => {
    settings = next
    if (settings.fileListEnabled) start()
    else stop()
  })
  signal.addEventListener('abort', stop)
})()
