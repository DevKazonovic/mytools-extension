(() => {
  const followsSettings = (group) => group.js?.includes('shared/watch-settings.js')

  async function inject(group, tab) {
    const target = { tabId: tab.id, allFrames: Boolean(group.all_frames) }
    try {
      if (group.css) await chrome.scripting.insertCSS({ target, files: group.css })
      await chrome.scripting.executeScript({ target, files: group.js })
    } catch (error) {
      console.warn(`MyTools could not restart its tools in ${tab.url}.`, error.message)
    }
  }

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== 'install' && reason !== 'update') return
    for (const group of chrome.runtime.getManifest().content_scripts.filter(followsSettings)) {
      chrome.tabs
        .query({ url: group.matches })
        .then((tabs) => Promise.all(tabs.filter((tab) => !tab.discarded).map((tab) => inject(group, tab))))
        .catch((error) => console.warn('MyTools could not list its open tabs.', error.message))
    }
  })
})()
