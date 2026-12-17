function mytoolsYouTubeShield(rules) {
  'use strict'
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
  const NativeResponse = self.Response
  const nativeParse = JSON.parse
  const nativeStringify = JSON.stringify

  function toRegex(pattern, flags) {
    if (pattern.length > 2 && pattern.startsWith('/')) {
      const end = pattern.lastIndexOf('/')
      if (end > 0) {
        try {
          return new RegExp(pattern.slice(1, end), pattern.slice(end + 1))
        } catch {
          return null
        }
      }
    }
    return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)
  }

  function varargs(list) {
    const out = {}
    for (let index = 0; index + 1 < list.length; index += 2) out[list[index]] = list[index + 1]
    return out
  }

  function matcher(propsToMatch) {
    if (!propsToMatch) return () => true
    const needles = propsToMatch.split(/\s+(?=\w+:)/).map((part) => {
      const colon = part.indexOf(':')
      const named = colon > 0 && /^(url|method)$/.test(part.slice(0, colon))
      return { key: named ? part.slice(0, colon) : 'url', regex: toRegex(named ? part.slice(colon + 1) : part) }
    }).filter((needle) => needle.regex)
    return (details) => needles.every((needle) => needle.regex.test(String(details[needle.key] ?? '')))
  }

  function fetchDetails(args) {
    const [resource, options] = args
    const request = resource instanceof Request ? resource : null
    return { url: request ? request.url : String(resource), method: options?.method ?? request?.method ?? 'GET' }
  }

  function findOwner(owner, chain, prune) {
    for (;;) {
      if (typeof owner !== 'object' || owner === null) return false
      const dot = chain.indexOf('.')
      if (dot === -1) {
        if (!prune) return hasOwn(owner, chain)
        if (chain === '*') {
          const keys = Object.keys(owner)
          for (const key of keys) delete owner[key]
          return keys.length > 0
        }
        if (!hasOwn(owner, chain)) return false
        delete owner[chain]
        return true
      }
      const key = chain.slice(0, dot)
      const rest = chain.slice(dot + 1)
      if (key === '[-]' && Array.isArray(owner)) {
        let found = false
        for (let index = owner.length - 1; index >= 0; index--) {
          if (!findOwner(owner[index], rest, false)) continue
          owner.splice(index, 1)
          found = true
        }
        return found
      }
      if (key === '{-}' && owner instanceof Object) {
        let found = false
        for (const name of Object.keys(owner)) {
          if (!findOwner(owner[name], rest, false)) continue
          delete owner[name]
          found = true
        }
        return found
      }
      if ((key === '[]' && Array.isArray(owner)) || ((key === '{}' || key === '*') && owner instanceof Object)) {
        let found = false
        for (const name of Object.keys(owner)) if (findOwner(owner[name], rest, prune)) found = true
        return found
      }
      if (!hasOwn(owner, key)) return false
      owner = owner[key]
      chain = rest
    }
  }

  function prune(object, prunePaths, needlePaths) {
    const paths = prunePaths ? prunePaths.split(/ +/) : []
    const needles = paths.length && needlePaths ? needlePaths.split(/ +/) : []
    if (!paths.length || needles.some((needle) => !findOwner(object, needle, false))) return false
    let changed = false
    for (const path of paths) if (findOwner(object, path, true)) changed = true
    return changed
  }

  function sameResponse(before, body) {
    const after = new NativeResponse(body, { status: before.status, statusText: before.statusText, headers: before.headers })
    Object.defineProperties(after, {
      ok: { value: before.ok },
      redirected: { value: before.redirected },
      type: { value: before.type },
      url: { value: before.url },
    })
    return after
  }

  function onFetch(propsToMatch, change) {
    const matches = matcher(propsToMatch)
    self.fetch = new Proxy(self.fetch, {
      apply(target, thisArg, args) {
        const promise = Reflect.apply(target, thisArg, args)
        let details
        try {
          details = fetchDetails(args)
        } catch {
          return promise
        }
        if (!matches(details)) return promise
        return promise.then((before) => before.clone().text().then((text) => {
          const after = change(text)
          return after === undefined || after === text ? before : sameResponse(before, after)
        }).catch(() => before))
      },
    })
  }

  function onXhr(propsToMatch, change) {
    const matches = matcher(propsToMatch)
    const tracked = new WeakMap()
    self.XMLHttpRequest = class extends self.XMLHttpRequest {
      open(method, url, ...rest) {
        if (matches({ method, url: String(url) })) tracked.set(this, { text: undefined, length: -1, value: undefined })
        return super.open(method, url, ...rest)
      }

      get response() {
        const inner = super.response
        const state = tracked.get(this)
        if (!state || this.readyState !== 4) return inner
        if (typeof inner === 'string') {
          if (state.length !== inner.length) {
            state.length = inner.length
            state.value = change(inner) ?? inner
          }
          return state.value
        }
        if (inner && typeof inner === 'object' && !(inner instanceof ArrayBuffer) && !(inner instanceof Blob) && !(inner instanceof Document)) {
          if (state.value === undefined) {
            const text = change(nativeStringify(inner))
            state.value = text === undefined ? inner : nativeParse(text)
          }
          return state.value
        }
        return inner
      }

      get responseText() {
        const value = this.response
        return typeof value === 'string' ? value : super.responseText
      }
    }
  }

  const pruneText = (prunePaths, needlePaths) => (text) => {
    let object
    try {
      object = nativeParse(text)
    } catch {
      return undefined
    }
    return object && typeof object === 'object' && prune(object, prunePaths, needlePaths) ? nativeStringify(object) : undefined
  }

  const replaceText = (pattern, replacement) => {
    const regex = toRegex(pattern === '*' ? '/.*/' : pattern)
    return (text) => (regex && pattern ? text.replace(regex, replacement) : undefined)
  }

  function constantOf(value) {
    const known = { undefined: undefined, null: null, true: true, false: false, '': '', emptyArr: [], emptyObj: {}, noopFunc() {}, trueFunc: () => true, falseFunc: () => false }
    if (hasOwn(known, value)) return known[value]
    if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value)
    return { invalid: true }
  }

  function setConstant(chain, rawValue) {
    const value = constantOf(rawValue)
    if (value && value.invalid) return
    const trap = (owner, path) => {
      const dot = path.indexOf('.')
      const key = dot === -1 ? path : path.slice(0, dot)
      const rest = dot === -1 ? '' : path.slice(dot + 1)
      if (!rest) {
        try {
          Object.defineProperty(owner, key, { configurable: false, get: () => value, set() {} })
        } catch {}
        return
      }
      let current = owner[key]
      if (current && typeof current === 'object') trap(current, rest)
      const previous = Object.getOwnPropertyDescriptor(owner, key)
      try {
        Object.defineProperty(owner, key, {
          configurable: true,
          get: () => (previous?.get ? previous.get.call(owner) : current),
          set(next) {
            previous?.set?.call(owner, next)
            current = next
            if (next && typeof next === 'object') trap(next, rest)
          },
        })
      } catch {}
    }
    trap(self, chain)
  }

  const scriptlets = {
    'json-prune'(prunePaths = '', needlePaths = '') {
      JSON.parse = new Proxy(JSON.parse, {
        apply(target, thisArg, args) {
          const result = Reflect.apply(target, thisArg, args)
          if (result && typeof result === 'object') prune(result, prunePaths, needlePaths)
          return result
        },
      })
    },
    'json-prune-fetch-response'(prunePaths = '', needlePaths = '', ...rest) {
      onFetch(varargs(rest).propsToMatch, pruneText(prunePaths, needlePaths))
    },
    'json-prune-xhr-response'(prunePaths = '', needlePaths = '', ...rest) {
      onXhr(varargs(rest).propsToMatch, pruneText(prunePaths, needlePaths))
    },
    'replace-fetch-response'(pattern = '', replacement = '', propsToMatch = '') {
      onFetch(propsToMatch, replaceText(pattern, replacement))
    },
    'replace-xhr-response'(pattern = '', replacement = '', propsToMatch = '') {
      onXhr(propsToMatch, replaceText(pattern, replacement))
    },
    'set-constant'(chain = '', value = 'undefined') {
      if (chain) setConstant(chain, value)
    },
  }

  for (const rule of rules) {
    try {
      scriptlets[rule.name]?.(...rule.args)
    } catch {}
  }
}
