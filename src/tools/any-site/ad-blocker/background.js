(() => {
  const ALARM = 'ad-blocker:update'
  const STATUS = 'ad-blocker:status'
  const DAY_MS = 24 * 60 * 60 * 1000
  const OFF_RULE = 1
  const PAUSE_RULE = 2
  let updating = null
  let switching = Promise.resolve()

  const settingsOf = async () => ({ ...adBlockerSettings.defaults, ...(await chrome.storage.sync.get(adBlockerSettings.key))[adBlockerSettings.key] })
  const css = (selectors) => selectors.map((selector) => `${selector}{display:none!important}`).join('\n')

  async function fetchText(url) {
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}.`)
    return response.text()
  }

  async function userScriptsReady() {
    try {
      await chrome.userScripts.getScripts()
      return true
    } catch {
      return false
    }
  }

  async function applyYouTube(settings) {
    if (!(await userScriptsReady())) return false
    const rules = (await chrome.storage.local.get('ad-blocker:youtube'))['ad-blocker:youtube'] ?? {}
    const ours = (await chrome.userScripts.getScripts()).filter((script) => script.id.startsWith('ad-blocker-')).map((script) => script.id)
    if (ours.length) await chrome.userScripts.unregister({ ids: ours })
    if (!settings.enabled) return true
    const scripts = adBlockerYouTubeHosts
      .filter((host) => rules[host]?.length && !settings.paused.some((site) => host === site || host.endsWith(`.${site}`)))
      .map((host) => ({
        id: `ad-blocker-${host.replace(/\./g, '-')}`,
        matches: [`https://${host}/*`],
        js: [{ code: `(${mytoolsYouTubeShield})(${JSON.stringify(rules[host])});` }],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: true,
      }))
    if (scripts.length) await chrome.userScripts.register(scripts)
    return true
  }

  function applySwitches() {
    switching = switching.then(applySwitchesNow, applySwitchesNow)
    return switching
  }

  async function applySwitchesNow() {
    const settings = await settingsOf()
    const addRules = []
    if (!settings.enabled) addRules.push({ id: OFF_RULE, priority: 100, action: { type: 'allowAllRequests' }, condition: { resourceTypes: ['main_frame', 'sub_frame'] } })
    if (settings.paused.length) addRules.push({ id: PAUSE_RULE, priority: 100, action: { type: 'allowAllRequests' }, condition: { requestDomains: settings.paused, resourceTypes: ['main_frame', 'sub_frame'] } })
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [OFF_RULE, PAUSE_RULE], addRules })
    return applyYouTube(settings)
  }

  async function applyNetwork(rules) {
    const removeRuleIds = (await chrome.declarativeNetRequest.getDynamicRules()).filter((rule) => rule.id >= mytoolsFilters.FIRST_RULE_ID).map((rule) => rule.id)
    let addRules = rules
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules })
        return { rules: addRules.length, rejected: rules.length - addRules.length }
      } catch (error) {
        const id = Number(error.message.match(/Rule with id (\d+)/)?.[1])
        if (!id) throw error
        addRules = addRules.filter((rule) => rule.id !== id)
      }
    }
    throw new Error('Chrome kept refusing the blocking rules.')
  }

  async function download(list) {
    const cacheKey = `ad-blocker:list:${list.id}`
    try {
      const lines = []
      for (const source of list.sources) for (const line of await mytoolsFilters.expand(source, fetchText)) lines.push(line)
      await chrome.storage.local.set({ [cacheKey]: lines.join('\n') })
      return { lines, report: { id: list.id, ok: true, filters: lines.length } }
    } catch (error) {
      const cached = (await chrome.storage.local.get(cacheKey))[cacheKey]
      return { lines: cached ? cached.split('\n') : null, report: { id: list.id, ok: false, cached: Boolean(cached), error: error.message } }
    }
  }

  async function run() {
    const previous = (await chrome.storage.local.get(STATUS))[STATUS] ?? {}
    await chrome.storage.local.set({ [STATUS]: { ...previous, running: true, startedAt: Date.now(), error: null } })
    try {
      const timings = {}
      let mark = Date.now()
      const lap = (name) => {
        timings[name] = Date.now() - mark
        mark = Date.now()
      }
      const lists = []
      const reports = []
      for (const list of adBlockerLists) {
        const { lines, report } = await download(list)
        reports.push(lines && !report.ok ? { ...report, filters: lines.length } : report)
        if (lines) lists.push({ id: list.id, trusted: list.trusted, lines })
      }
      if (!lists.length) throw new Error('No list could be downloaded. Check the internet connection, then update again.')
      lap('download')
      const compiled = mytoolsFilters.compile(lists, adBlockerYouTubeHosts)
      lap('compile')
      const network = await applyNetwork(compiled.network)
      lap('rules')
      const data = { 'ad-blocker:generic': compiled.generic, 'ad-blocker:generic-css': css(compiled.generic), 'ad-blocker:youtube': compiled.youtube }
      const buckets = Array.from({ length: mytoolsAdBlockerHosts.BUCKETS }, () => ({}))
      for (const [host, entry] of compiled.hosts) buckets[mytoolsAdBlockerHosts.bucketOf(host)][host] = entry
      buckets.forEach((bucket, index) => {
        data[`ad-blocker:hosts:${index}`] = bucket
      })
      await chrome.storage.local.set(data)
      lap('store')
      const youtubeReady = await applySwitches()
      await chrome.storage.local.set({
        [STATUS]: {
          running: false,
          updatedAt: Date.now(),
          error: null,
          lists: reports,
          rules: network.rules,
          rejected: network.rejected,
          skipped: compiled.stats.droppedNetwork,
          hiding: compiled.generic.length + [...compiled.hosts.values()].reduce((sum, entry) => sum + entry.hide.length, 0),
          youtubeRules: compiled.youtube['www.youtube.com']?.length ?? 0,
          youtubeSkipped: compiled.stats.droppedScriptlets,
          youtubeReady,
          timings,
        },
      })
    } catch (error) {
      await chrome.storage.local.set({ [STATUS]: { ...previous, running: false, error: error.message } })
      throw error
    }
  }

  function update() {
    updating ??= run().finally(() => {
      updating = null
    })
    return updating
  }

  async function setup() {
    await chrome.alarms.create(ALARM, { periodInMinutes: 24 * 60 })
    await applySwitches()
    const status = (await chrome.storage.local.get(STATUS))[STATUS]
    if (!status?.updatedAt || Date.now() - status.updatedAt > DAY_MS) await update()
  }

  chrome.runtime.onInstalled.addListener(() => {
    setup().catch((error) => console.warn('MyTools could not set up the ad blocker.', error.message))
  })
  chrome.runtime.onStartup.addListener(() => {
    setup().catch((error) => console.warn('MyTools could not start the ad blocker.', error.message))
  })
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) update().catch((error) => console.warn('MyTools could not update the ad blocker lists.', error.message))
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[adBlockerSettings.key]) applySwitches().catch((error) => console.warn('MyTools could not apply the ad blocker settings.', error.message))
  })
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'ad-blocker:update') {
      update().then(() => sendResponse({ ok: true }), (error) => sendResponse({ ok: false, message: error.message }))
      return true
    }
    if (message?.type === 'ad-blocker:apply') {
      applySwitches().then(() => sendResponse({ ok: true }), (error) => sendResponse({ ok: false, message: error.message }))
      return true
    }
    if (message?.type === 'ad-blocker:youtube') {
      settingsOf()
        .then(applyYouTube)
        .then(async (ready) => {
          const status = (await chrome.storage.local.get(STATUS))[STATUS]
          if (status) await chrome.storage.local.set({ [STATUS]: { ...status, youtubeReady: ready } })
          sendResponse({ ready })
        }, (error) => sendResponse({ ready: false, message: error.message }))
      return true
    }
    return false
  })
})()
