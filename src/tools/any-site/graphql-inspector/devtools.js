import { readOperations } from './graphql.js'
import { graphqlInspectorSettings } from './settings.js'

const { key, defaults } = graphqlInspectorSettings
const listeners = new Set()
let settings = { ...defaults }
let nextId = 1
let panelWindow = null

const store = {
  requests: [],
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  clear() {
    store.requests = []
    emit()
  },
}

function emit() {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      listeners.delete(listener)
    }
  }
}

function decode(content, encoding) {
  if (encoding !== 'base64') return content
  return new TextDecoder().decode(Uint8Array.from(atob(content), (char) => char.charCodeAt(0)))
}

function capture(entry) {
  const operations = readOperations(entry.request)
  if (!operations) return
  const request = {
    id: nextId++,
    url: entry.request.url,
    method: entry.request.method,
    status: entry.response.status,
    statusText: entry.response.statusText,
    requestHeaders: entry.request.headers,
    responseHeaders: entry.response.headers,
    postData: entry.request.postData?.text ?? '',
    size: entry.response._transferSize > 0 ? entry.response._transferSize : Math.max(entry.response.content?.size ?? 0, 0),
    time: entry.time,
    operations,
    body: null,
    bodyState: 'loading',
    bodyError: '',
  }
  store.requests.push(request)
  emit()
  entry.getContent((content, encoding) => {
    if (content === null || content === undefined) {
      request.bodyState = 'failed'
      request.bodyError = 'Chrome did not keep this response. Send the request again to see it.'
    } else {
      try {
        request.body = decode(content, encoding)
        request.bodyState = 'ready'
      } catch (error) {
        request.bodyState = 'failed'
        request.bodyError = `MyTools could not read this response: ${error.message}`
      }
    }
    emit()
  })
}

chrome.storage.sync
  .get(key)
  .then((stored) => {
    settings = { ...defaults, ...stored[key] }
  })
  .catch((error) => console.warn('MyTools could not read the GraphQL Inspector settings.', error.message))
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes[key]) settings = { ...defaults, ...changes[key].newValue }
})
chrome.devtools.network.onRequestFinished.addListener(capture)
chrome.devtools.network.onNavigated.addListener(() => {
  if (!settings.preserveLog) store.clear()
})
chrome.devtools.panels.create('GraphQL', '/icons/icon-32.png', '/tools/any-site/graphql-inspector/panel.html', (panel) => {
  panel.onShown.addListener((shown) => {
    panelWindow = shown
    shown.mytoolsGraphqlStore = store
    shown.dispatchEvent(new Event('mytools-graphql-shown'))
  })
  panel.onHidden.addListener(() => panelWindow?.dispatchEvent(new Event('mytools-graphql-hidden')))
})
