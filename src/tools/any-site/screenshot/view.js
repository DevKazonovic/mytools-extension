const SELECT_FILE = 'tools/any-site/screenshot/select.js'
const $ = (id) => document.getElementById(`screenshot-${id}`)
let current = null
let wired = false

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function capturable(tab) {
  try {
    const url = new URL(tab?.url ?? '')
    const store = url.hostname === 'chromewebstore.google.com' || (url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'))
    return ['http:', 'https:', 'file:'].includes(url.protocol) && !store
  } catch {
    return false
  }
}

async function start(mode) {
  report('')
  try {
    if (mode === 'area') {
      await chrome.scripting.executeScript({ target: { tabId: current.id }, files: [SELECT_FILE] })
    } else {
      const answer = await chrome.runtime.sendMessage({ type: 'screenshot:start', tabId: current.id, mode })
      if (!answer?.ok) throw new Error(answer?.message ?? 'MyTools did not answer.')
    }
    window.close()
  } catch (error) {
    report(`MyTools could not start the screenshot: ${error.message}`)
  }
}

function wire() {
  wired = true
  for (const row of document.querySelectorAll('#screenshot-modes [data-mode]')) row.addEventListener('click', () => start(row.dataset.mode))
  $('shortcut-button').addEventListener('click', () => {
    chrome.tabs
      .create({ url: 'chrome://extensions/shortcuts' })
      .catch((error) => report(`MyTools could not open Chrome’s keyboard shortcuts page: ${error.message}`))
  })
}

export async function open(tab) {
  current = tab
  if (!wired) wire()
  report('')
  const ok = capturable(tab)
  $('blocked').hidden = ok
  $('modes').hidden = !ok
  try {
    const commands = await chrome.commands.getAll()
    const shortcut = commands.find((command) => command.name === 'capture-page')?.shortcut
    $('shortcut-keys').textContent = shortcut || 'Not set'
    $('shortcut-button').textContent = shortcut ? 'Change' : 'Set'
  } catch (error) {
    report(`MyTools could not load the keyboard shortcut: ${error.message}`)
  }
}
