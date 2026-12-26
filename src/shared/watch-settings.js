function watchSettings({ key, defaults }, apply) {
  const replaced = `myspace-replaced:${key}`
  const controller = new AbortController()
  document.dispatchEvent(new Event(replaced))
  document.addEventListener(replaced, () => controller.abort(), { once: true })
  chrome.storage.sync
    .get(key)
    .then((stored) => ({ ...defaults, ...stored[key] }))
    .catch((error) => {
      console.error(`MySpace could not read the settings in ${key}.`, error)
      return defaults
    })
    .then((settings) => {
      if (!controller.signal.aborted) apply(settings)
    })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[key] && !controller.signal.aborted) apply({ ...defaults, ...changes[key].newValue })
  })
  return controller.signal
}
