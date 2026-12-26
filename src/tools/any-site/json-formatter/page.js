(() => {
  const type = document.contentType
  const declared = /[/+]json$/i.test(type)
  if (!declared && type !== 'text/plain') return
  const source = document.body?.querySelector(':scope > pre')
  if (!source) return
  const text = source.textContent.replace(/^﻿/, '')
  if (!declared && !/^\s*[[{]/.test(text)) return
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  if (value === null || typeof value !== 'object') return
  let showing = false
  let turn = 0

  function restore() {
    showing = false
    turn += 1
    document.getElementById('json-formatter')?.remove()
    for (const link of document.querySelectorAll('link[data-json-formatter]')) link.remove()
    document.body.classList.remove('json-page')
  }

  function format() {
    if (showing) return
    showing = true
    const ticket = ++turn
    import(chrome.runtime.getURL('tools/any-site/json-formatter/viewer.js'))
      .then(({ show }) => show(value, text, () => ticket === turn))
      .catch((error) => {
        console.error('MySpace could not format this JSON page.', error)
        restore()
      })
  }

  watchSettings(jsonFormatterSettings, (settings) => (settings.formatEnabled ? format() : restore()))
})()
