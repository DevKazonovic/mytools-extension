(() => {
  if (globalThis.mytoolsAdBlockerPage) return
  globalThis.mytoolsAdBlockerPage = true
  const host = location.hostname
  if (!host) return
  const { chainOf, bucketKey } = mytoolsAdBlockerHosts
  const top = window === window.top
  const rule = (selector) => `${selector}{display:none!important}`

  function topHost() {
    if (top) return host
    try {
      return new URL(location.ancestorOrigins[location.ancestorOrigins.length - 1]).hostname
    } catch {
      return host
    }
  }

  async function apply() {
    const settings = { ...adBlockerSettings.defaults, ...(await chrome.storage.sync.get(adBlockerSettings.key))[adBlockerSettings.key] }
    if (!settings.enabled || chainOf(topHost()).some((part) => settings.paused.includes(part))) return
    const chain = chainOf(host)
    const keys = [...new Set(chain.map(bucketKey))]
    const data = await chrome.storage.local.get(top ? [...keys, 'ad-blocker:generic-css'] : keys)
    const hide = []
    const unhide = new Set()
    let noGeneric = false
    for (const part of chain) {
      const entry = data[bucketKey(part)]?.[part]
      if (!entry) continue
      if (entry.noCosmetic) return
      noGeneric ||= entry.noGeneric
      hide.push(...entry.hide)
      for (const selector of entry.unhide) unhide.add(selector)
    }
    let text = hide.filter((selector) => !unhide.has(selector)).map(rule).join('\n')
    if (top && !noGeneric) {
      if (unhide.size) {
        const generic = (await chrome.storage.local.get('ad-blocker:generic'))['ad-blocker:generic'] ?? []
        text += `\n${generic.filter((selector) => !unhide.has(selector)).map(rule).join('\n')}`
      } else {
        text += `\n${data['ad-blocker:generic-css'] ?? ''}`
      }
    }
    if (!text.trim()) return
    const style = document.createElement('style')
    style.textContent = text
    ;(document.head ?? document.documentElement).append(style)
  }

  apply().catch(() => undefined)
})()
