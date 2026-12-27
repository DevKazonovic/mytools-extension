const { key, defaults } = fileListSettings
const $ = (id) => document.getElementById(`file-list-${id}`)
let saved = defaults
let wired = false

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function render(settings) {
  saved = settings
  $('enabled').checked = settings.fileListEnabled
}

async function save() {
  const previous = saved
  render({ ...saved, fileListEnabled: $('enabled').checked })
  try {
    await chrome.storage.sync.set({ [key]: saved })
    report('')
  } catch (error) {
    render(previous)
    report(`MyTools could not save this setting: ${error.message}`)
  }
}

export async function open() {
  if (!wired) {
    wired = true
    $('enabled').addEventListener('change', save)
  }
  report('')
  try {
    const stored = await chrome.storage.sync.get(key)
    render({ ...defaults, ...stored[key] })
  } catch (error) {
    $('enabled').disabled = true
    report(`MyTools could not load the settings: ${error.message}`)
  } finally {
    $('form').removeAttribute('aria-busy')
  }
}
