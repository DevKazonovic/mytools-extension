(() => {
  const FILES = ['tools/any-site/color-picker/colors.js', 'tools/any-site/color-picker/picker.js']

  async function startPicker(tab) {
    const { key, defaults } = colorPickerSettings
    const settings = { ...defaults, ...(await chrome.storage.sync.get(key))[key] }
    const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES })
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (url, options) => globalThis.myspaceColorPicker.start(url, options),
      args: [image, settings],
    })
  }

  chrome.commands.onCommand.addListener((command, tab) => {
    if (command !== 'pick-color' || tab?.id === undefined) return
    startPicker(tab).catch((error) => console.warn('MySpace could not start the color picker.', error.message))
  })

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'color-picker:start') return false
    chrome.tabs
      .get(message.tabId)
      .then(startPicker)
      .then(() => sendResponse({ ok: true }), (error) => sendResponse({ ok: false, message: error.message }))
    return true
  })
})()
