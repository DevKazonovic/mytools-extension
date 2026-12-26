chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'toggle-headings' || !tab) return
  chrome.tabs
    .sendMessage(tab.id, { type: 'headings:toggle' })
    .catch((error) => console.warn('MySpace could not run the headings shortcut on this tab.', error.message))
})
