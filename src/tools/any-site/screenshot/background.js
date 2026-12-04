(() => {
  const CAPTURE_PAGE = 'tools/any-site/screenshot/capture.html'

  async function openCapture(tab, params) {
    const query = new URLSearchParams({ tab: String(tab.id), window: String(tab.windowId), ...params })
    await chrome.tabs.create({
      url: chrome.runtime.getURL(`${CAPTURE_PAGE}?${query}`),
      active: false,
      windowId: tab.windowId,
      index: tab.index + 1,
      openerTabId: tab.id,
    })
  }

  chrome.commands.onCommand.addListener((command, tab) => {
    if (command !== 'capture-page' || tab?.id === undefined) return
    openCapture(tab, { mode: 'page' }).catch((error) => console.warn('MyTools could not start the screenshot.', error.message))
  })

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'screenshot:start') {
      chrome.tabs
        .get(message.tabId)
        .then((tab) => openCapture(tab, { mode: message.mode }))
        .then(() => sendResponse({ ok: true }), (error) => sendResponse({ ok: false, message: error.message }))
      return true
    }
    if (message?.type === 'screenshot:area' && sender.tab) {
      const area = { mode: 'area', x: message.x, y: message.y, width: message.width, height: message.height, viewport: message.viewport }
      openCapture(sender.tab, Object.fromEntries(Object.entries(area).map(([key, value]) => [key, String(value)])))
        .then(() => sendResponse({ ok: true }), (error) => sendResponse({ ok: false, message: error.message }))
      return true
    }
    return false
  })
})()
