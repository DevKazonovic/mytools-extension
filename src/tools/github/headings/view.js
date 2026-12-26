const { key, defaults } = headingsSettings
const $ = (id) => document.getElementById(`headings-${id}`)
let saved = defaults
let wired = false

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function render(settings) {
  saved = settings
  const { elements } = $('form')
  elements.headingsEnabled.checked = settings.headingsEnabled
  elements.headingIcons.value = settings.headingIcons
  elements.headingsStartCollapsed.checked = settings.headingsStartCollapsed
  elements.headingsCollapseAllButton.checked = settings.headingsCollapseAllButton
  $('options').disabled = !settings.headingsEnabled
}

function showShortcut(shortcut) {
  $('shortcut-keys').textContent = shortcut || 'Not set'
  $('shortcut-button').textContent = shortcut ? 'Change' : 'Set'
}

async function save(event) {
  const { name, type, checked, value } = event.target
  const previous = saved
  render({ ...saved, [name]: type === 'checkbox' ? checked : value })
  try {
    await chrome.storage.sync.set({ [key]: saved })
    report('')
  } catch (error) {
    render(previous)
    report(`MySpace could not save this setting: ${error.message}`)
  }
}

function wire() {
  wired = true
  $('form').addEventListener('change', save)
  $('shortcut-button').addEventListener('click', () => {
    chrome.tabs
      .create({ url: 'chrome://extensions/shortcuts' })
      .catch((error) => report(`MySpace could not open Chrome’s keyboard shortcuts page: ${error.message}`))
  })
}

export async function open() {
  if (!wired) wire()
  report('')
  try {
    const stored = await chrome.storage.sync.get(key)
    render({ ...defaults, ...stored[key] })
  } catch (error) {
    for (const element of $('form').elements) element.disabled = true
    report(`MySpace could not load the settings: ${error.message}`)
  } finally {
    $('form').removeAttribute('aria-busy')
  }
  try {
    const commands = await chrome.commands.getAll()
    showShortcut(commands.find((command) => command.name === 'toggle-headings')?.shortcut)
  } catch (error) {
    report(`MySpace could not load the keyboard shortcut: ${error.message}`)
  }
}
