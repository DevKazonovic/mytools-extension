const { key, defaults } = jsonFormatterSettings
const $ = (id) => document.getElementById(`json-formatter-${id}`)
let saved = defaults
let wired = false

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function render(settings) {
  saved = settings
  $('form').elements.formatEnabled.checked = settings.formatEnabled
}

async function save(event) {
  const { name, checked } = event.target
  const previous = saved
  render({ ...saved, [name]: checked })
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
  $('details').addEventListener('click', () => {
    chrome.tabs
      .create({ url: `chrome://extensions/?id=${chrome.runtime.id}` })
      .catch((error) => report(`MySpace could not open its details page: ${error.message}`))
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
  $('files').hidden = await chrome.extension.isAllowedFileSchemeAccess().catch(() => false)
}
