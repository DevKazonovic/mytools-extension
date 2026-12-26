var myspaceFilters = (() => {
  const ENVIRONMENT = new Set(['env_chromium', 'env_mv3', 'ext_ublock', 'ext_ubol', 'cap_user_stylesheet'])
  const FIRST_RULE_ID = 1000
  const MAX_RULES = 30000
  const DOMAINS_PER_RULE = 4000
  const PRIORITY = { block: 1, allow: 2, important: 3 }
  const ALL_TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other']
  const TYPES = {
    script: ['script'], image: ['image'], stylesheet: ['stylesheet'], css: ['stylesheet'], object: ['object'],
    xmlhttprequest: ['xmlhttprequest'], xhr: ['xmlhttprequest'], subdocument: ['sub_frame'], frame: ['sub_frame'],
    ping: ['ping'], beacon: ['ping'], media: ['media'], font: ['font'], websocket: ['websocket'], other: ['other'],
    all: ALL_TYPES,
  }
  const METHODS = new Set(['connect', 'delete', 'get', 'head', 'options', 'patch', 'post', 'put'])
  const PROCEDURAL = /:(?:has-text|matches-css(?:-before|-after)?|matches-attr|matches-path|matches-prop|matches-media|min-text-length|upward|xpath|remove|remove-attr|remove-class|style|watch-attr|others|if|if-not|-abp-has|-abp-contains|-abp-properties|shadow|nth-ancestor|contains)\(/
  const SCRIPTLETS = new Map([
    ['json-prune', 'json-prune'], ['json-prune.js', 'json-prune'],
    ['json-prune-fetch-response', 'json-prune-fetch-response'], ['json-prune-fetch-response.js', 'json-prune-fetch-response'],
    ['json-prune-xhr-response', 'json-prune-xhr-response'], ['json-prune-xhr-response.js', 'json-prune-xhr-response'],
    ['trusted-replace-fetch-response', 'replace-fetch-response'], ['trusted-replace-fetch-response.js', 'replace-fetch-response'],
    ['trusted-rpfr', 'replace-fetch-response'], ['trusted-rpfr.js', 'replace-fetch-response'],
    ['trusted-replace-xhr-response', 'replace-xhr-response'], ['trusted-replace-xhr-response.js', 'replace-xhr-response'],
    ['set-constant', 'set-constant'], ['set-constant.js', 'set-constant'], ['set', 'set-constant'], ['set.js', 'set-constant'],
  ])
  const TRUSTED_ONLY = new Set(['replace-fetch-response', 'replace-xhr-response'])

  function holds(expression) {
    return expression.split('||').some((any) => any.split('&&').every((term) => {
      const token = term.trim()
      return token.startsWith('!') ? !ENVIRONMENT.has(token.slice(1).trim()) : ENVIRONMENT.has(token)
    }))
  }

  async function expand(url, fetchText, depth = 0) {
    const text = await fetchText(url)
    const lines = []
    const stack = []
    const active = () => stack.every((entry) => entry.on)
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim()
      if (line.startsWith('!#if ')) stack.push({ on: holds(line.slice(5)) })
      else if (line === '!#else') { if (stack.length) stack.at(-1).on = !stack.at(-1).on }
      else if (line === '!#endif') stack.pop()
      else if (!active()) continue
      else if (line.startsWith('!#include ')) {
        if (depth < 2) for (const included of await expand(new URL(line.slice(10).trim(), url).href, fetchText, depth + 1)) lines.push(included)
      } else if (line && !line.startsWith('!') && !line.startsWith('[')) lines.push(line)
    }
    return lines
  }

  function splitDomains(text) {
    const include = []
    const exclude = []
    for (const part of text.split(/[|,]/)) {
      const domain = part.trim().toLowerCase()
      if (!domain) continue
      const negated = domain.startsWith('~')
      const name = negated ? domain.slice(1) : domain
      if (!/^[a-z0-9.-]+$/.test(name) || name.endsWith('.*')) return null
      ;(negated ? exclude : include).push(name)
    }
    return { include, exclude }
  }

  function optionsStart(text) {
    const index = text.lastIndexOf('$')
    if (index <= 0) return -1
    if (text.startsWith('/') && text.lastIndexOf('/') > index) return -1
    return /^[~a-z0-9_-]/i.test(text[index + 1] ?? '') ? index : -1
  }

  function parseNetwork(line) {
    let text = line
    const allow = text.startsWith('@@')
    if (allow) text = text.slice(2)
    const dollar = optionsStart(text)
    const pattern = dollar === -1 ? text : text.slice(0, dollar)
    const options = dollar === -1 ? [] : text.slice(dollar + 1).split(',')
    if (pattern.length > 1 && pattern.startsWith('/') && pattern.endsWith('/')) return null
    const condition = {}
    const types = new Set()
    const excludedTypes = new Set()
    let important = false
    let documentLevel = false
    let cosmetic = null
    for (const option of options) {
      const negated = option.startsWith('~')
      const body = negated ? option.slice(1) : option
      const equals = body.indexOf('=')
      const name = (equals === -1 ? body : body.slice(0, equals)).toLowerCase()
      const value = equals === -1 ? '' : body.slice(equals + 1)
      if (TYPES[name]) {
        for (const type of TYPES[name]) (negated ? excludedTypes : types).add(type)
      } else if (name === 'third-party' || name === '3p' || name === 'strict3p') {
        condition.domainType = negated ? 'firstParty' : 'thirdParty'
      } else if (name === 'first-party' || name === '1p' || name === 'strict1p') {
        condition.domainType = negated ? 'thirdParty' : 'firstParty'
      } else if (name === 'domain' || name === 'from') {
        const domains = splitDomains(value)
        if (!domains) return null
        if (domains.include.length) condition.initiatorDomains = domains.include
        if (domains.exclude.length) condition.excludedInitiatorDomains = domains.exclude
      } else if (name === 'to') {
        const domains = splitDomains(value)
        if (!domains) return null
        if (domains.include.length) condition.requestDomains = domains.include
        if (domains.exclude.length) condition.excludedRequestDomains = domains.exclude
      } else if (name === 'denyallow') {
        const domains = splitDomains(value)
        if (!domains || domains.exclude.length) return null
        condition.excludedRequestDomains = domains.include
      } else if (name === 'method') {
        const methods = value.toLowerCase().split('|').filter((method) => !method.startsWith('~'))
        if (!methods.length || methods.some((method) => !METHODS.has(method))) return null
        condition.requestMethods = methods
      } else if (name === 'important') {
        important = true
      } else if (name === 'match-case') {
        condition.isUrlFilterCaseSensitive = true
      } else if (name === 'document' || name === 'doc') {
        if (!allow) return null
        documentLevel = true
      } else if (['elemhide', 'ehide', 'generichide', 'ghide', 'specifichide', 'shide'].includes(name)) {
        if (!allow) return null
        cosmetic = name.startsWith('g') ? 'generic' : name.startsWith('s') ? 'specific' : 'all'
      } else if (name !== 'reason') {
        return null
      }
    }
    if (cosmetic) {
      const host = pattern.match(/^\|\|([a-z0-9.-]+)\^?$/i)?.[1]?.toLowerCase()
      return host ? { cosmeticException: cosmetic, host } : null
    }
    const urlFilter = pattern === '*' ? '' : pattern
    if (urlFilter && (!/^[\x20-\x7e]+$/.test(urlFilter) || urlFilter.startsWith('||*') || urlFilter === '|' || urlFilter === '||')) return null
    if (!urlFilter && !condition.initiatorDomains && !condition.requestDomains && !types.size) return null
    if (urlFilter) condition.urlFilter = urlFilter
    if (documentLevel) {
      return { action: { type: 'allowAllRequests' }, priority: PRIORITY.allow, condition: { ...condition, resourceTypes: ['main_frame', 'sub_frame'] } }
    }
    if (types.size) condition.resourceTypes = [...types].sort()
    else if (excludedTypes.size) condition.excludedResourceTypes = [...excludedTypes].sort()
    return { action: { type: allow ? 'allow' : 'block' }, priority: allow ? PRIORITY.allow : important ? PRIORITY.important : PRIORITY.block, condition }
  }

  function parseArgs(text) {
    const args = []
    let index = 0
    while (index <= text.length) {
      while (text[index] === ' ') index++
      const quote = text[index]
      if (quote === "'" || quote === '"' || quote === '`') {
        let end = index + 1
        while (end < text.length && !(text[end] === quote && text[end - 1] !== '\\')) end++
        args.push(text.slice(index + 1, end))
        index = text.indexOf(',', end)
        if (index === -1) break
        index++
        continue
      }
      let end = index
      while (end < text.length && !(text[end] === ',' && text[end - 1] !== '\\')) end++
      args.push(text.slice(index, end).trim().replace(/\\,/g, ','))
      if (end >= text.length) break
      index = end + 1
    }
    return args
  }

  function addTo(map, host, field, value) {
    if (!map.has(host)) map.set(host, { hide: [], unhide: [], noGeneric: false, noCosmetic: false })
    const entry = map.get(host)
    if (Array.isArray(entry[field])) entry[field].push(value)
    else entry[field] = value
  }

  function compile(lists, scriptletHosts) {
    const stats = { lines: 0, network: 0, droppedNetwork: 0, cosmetic: 0, droppedCosmetic: 0, scriptlets: 0, droppedScriptlets: 0 }
    const rules = new Map()
    const merged = new Map()
    const generic = new Set()
    const genericUnhide = new Set()
    const hosts = new Map()
    const scriptlets = new Map(scriptletHosts.map((host) => [host, []]))
    const scriptletExceptions = new Map(scriptletHosts.map((host) => [host, new Set()]))

    for (const list of lists) {
      for (const line of list.lines) {
        stats.lines += 1
        const separator = line.match(/^([^#]*)(#@?(?:\$\?|[?$%])?#)(.*)$/)
        if (separator) {
          const [, domainText, kind, body] = separator
          const domains = domainText ? splitDomains(domainText) : { include: [], exclude: [] }
          if (!domains || (kind !== '##' && kind !== '#@#')) {
            stats.droppedCosmetic += 1
            continue
          }
          if (body.startsWith('+js(') && body.endsWith(')')) {
            const args = parseArgs(body.slice(4, -1))
            const name = SCRIPTLETS.get(args[0])
            const covers = (host, domain) => host === domain || host.endsWith(`.${domain}`)
            const targets = scriptletHosts.filter((host) => domains.include.some((domain) => covers(host, domain)) && !domains.exclude.some((domain) => covers(host, domain)))
            if (!targets.length) continue
            if (kind === '#@#') {
              for (const host of targets) scriptletExceptions.get(host).add(args.length ? JSON.stringify([name ?? args[0], ...args.slice(1)]) : '*')
              continue
            }
            if (!name || (TRUSTED_ONLY.has(name) && !list.trusted)) {
              stats.droppedScriptlets += 1
              continue
            }
            for (const host of targets) scriptlets.get(host).push({ name, args: args.slice(1) })
            stats.scriptlets += 1
            continue
          }
          if (body.startsWith('^') || body.startsWith('+') || /[{}]/.test(body) || PROCEDURAL.test(body)) {
            stats.droppedCosmetic += 1
            continue
          }
          stats.cosmetic += 1
          if (kind === '#@#') {
            if (!domains.include.length) genericUnhide.add(body)
            for (const host of domains.include) addTo(hosts, host, 'unhide', body)
          } else if (!domains.include.length) {
            generic.add(body)
            for (const host of domains.exclude) addTo(hosts, host, 'unhide', body)
          } else {
            for (const host of domains.include) addTo(hosts, host, 'hide', body)
            for (const host of domains.exclude) addTo(hosts, host, 'unhide', body)
          }
          continue
        }
        if (line.includes('##') || line.includes('#@#')) continue
        const rule = parseNetwork(line)
        if (!rule) {
          stats.droppedNetwork += 1
          continue
        }
        if (rule.cosmeticException) {
          if (rule.cosmeticException === 'all') addTo(hosts, rule.host, 'noCosmetic', true)
          else if (rule.cosmeticException === 'generic') addTo(hosts, rule.host, 'noGeneric', true)
          continue
        }
        stats.network += 1
        const domain = rule.condition.urlFilter?.match(/^\|\|([a-z0-9.-]+)\^$/i)?.[1]
        if (domain && rule.action.type !== 'allowAllRequests' && !rule.condition.requestDomains && !rule.condition.isUrlFilterCaseSensitive) {
          const { urlFilter, ...rest } = rule.condition
          const key = JSON.stringify([rule.action.type, rule.priority, rest])
          if (!merged.has(key)) merged.set(key, { action: rule.action, priority: rule.priority, condition: rest, domains: new Set() })
          merged.get(key).domains.add(domain.toLowerCase())
          continue
        }
        rules.set(JSON.stringify([rule.action.type, rule.priority, rule.condition]), rule)
      }
    }

    const all = []
    for (const group of merged.values()) {
      const domains = [...group.domains]
      for (let index = 0; index < domains.length; index += DOMAINS_PER_RULE) {
        all.push({ action: group.action, priority: group.priority, condition: { ...group.condition, requestDomains: domains.slice(index, index + DOMAINS_PER_RULE) } })
      }
    }
    for (const rule of rules.values()) all.push(rule)
    all.sort((a, b) => b.priority - a.priority)
    const kept = all.slice(0, MAX_RULES)
    stats.droppedNetwork += all.length - kept.length
    const network = kept.map((rule, index) => ({ id: FIRST_RULE_ID + index, ...rule }))

    for (const selector of genericUnhide) generic.delete(selector)
    const youtube = {}
    for (const [host, list] of scriptlets) {
      const exceptions = scriptletExceptions.get(host)
      const seen = new Set()
      youtube[host] = exceptions.has('*') ? [] : list.filter((entry) => {
        const key = JSON.stringify([entry.name, ...entry.args])
        if (exceptions.has(key) || seen.has(key)) return false
        seen.add(key)
        return true
      })
    }
    return { network, generic: [...generic], hosts, youtube, stats: { ...stats, rules: network.length } }
  }

  return { FIRST_RULE_ID, MAX_RULES, expand, compile, parseNetwork, parseArgs }
})()
