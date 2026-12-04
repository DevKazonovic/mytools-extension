import { paint, rangesIn } from '/shared/find.js'
import { collapseAll, expandAll, hasBranches, jsonTree, materialize, reveal } from '/shared/json-view.js'
import { curlOf, format, tokenize } from './graphql.js'
import { graphqlInspectorSettings } from './settings.js'

const { key, defaults } = graphqlInspectorSettings
const HIGHLIGHT_LIMIT = 300000
const MATCH_LIMIT = 10000
const TYPE_BADGE = { mutation: 'badge-amber', subscription: 'badge-green' }
const $ = (id) => document.getElementById(id)
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 })
const parsed = new WeakMap()
let store = null
let unsubscribe = null
let settings = { ...defaults }
let view = 'requests'
let tab = 'request'
let selected = null
let rendered = ''
let findTerm = ''
let findRanges = []
let findIndex = 0
let shown = false
let sockets = []
let socketError = ''
let selectedSocket = null
let socketTimer = null
let socketBody = ''
let socketCount = 0
let filterError = ''
let saveError = ''

document.documentElement.dataset.theme = chrome.devtools?.panels?.themeName === 'dark' ? 'dark' : 'light'

function showErrors() {
  $('panel-error').textContent = filterError || saveError
  $('panel-error').hidden = !(filterError || saveError)
}

function sizeOf(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1e6) return `${decimal.format(bytes / 1000)} kB`
  return `${decimal.format(bytes / 1e6)} MB`
}

function timeOf(ms) {
  if (!Number.isFinite(ms) || ms < 0) return ''
  return ms < 1000 ? `${Math.round(ms)} ms` : `${decimal.format(ms / 1000)} s`
}

function placeOf(url) {
  try {
    const parsedUrl = new URL(url)
    return `${parsedUrl.host}${parsedUrl.pathname}`
  } catch {
    return url
  }
}

function bodyOf(request) {
  if (request.bodyState !== 'ready') return undefined
  if (!parsed.has(request)) {
    let value
    try {
      value = JSON.parse(request.body)
    } catch {
      value = undefined
    }
    parsed.set(request, value)
  }
  return parsed.get(request)
}

function responseOf(request, operation) {
  const body = bodyOf(request)
  return Array.isArray(body) && operation.batched ? body[operation.index] : body
}

function errorsOf(request, operation) {
  const errors = responseOf(request, operation)?.errors
  return Array.isArray(errors) ? errors : []
}

function allRows() {
  const rows = []
  for (const request of store?.requests ?? []) {
    for (const operation of request.operations) rows.push({ key: `${request.id}:${operation.index}`, request, operation })
  }
  return settings.newestFirst ? rows.reverse() : rows
}

function textOf({ request, operation }) {
  if (settings.search === 'name') return operation.name
  return [
    operation.name,
    request.url,
    operation.query ?? '',
    operation.hash ?? '',
    JSON.stringify(operation.variables ?? ''),
    JSON.stringify(operation.extensions ?? ''),
    ...request.requestHeaders.map((header) => `${header.name}: ${header.value}`),
    ...request.responseHeaders.map((header) => `${header.name}: ${header.value}`),
    request.body ?? '',
  ].join('\n')
}

function visibleRows(rows) {
  const term = $('filter').value.trim()
  filterError = ''
  $('filter').removeAttribute('aria-invalid')
  if (!term) return rows
  let test
  if (settings.regex) {
    try {
      const pattern = new RegExp(term, 'i')
      test = (text) => pattern.test(text)
    } catch (error) {
      filterError = `The filter is not a valid regular expression: ${error.message}`
      $('filter').setAttribute('aria-invalid', 'true')
      return rows
    }
  } else {
    const needle = term.toLowerCase()
    test = (text) => text.toLowerCase().includes(needle)
  }
  return rows.filter((row) => test(textOf(row)) !== settings.invert)
}

function cell(className, content, title) {
  const td = document.createElement('td')
  td.className = className
  td.append(content)
  if (title) td.title = title
  return td
}

function badge(text, variant) {
  const element = document.createElement('span')
  element.className = `badge${variant ? ` ${variant}` : ''}`
  element.textContent = text
  return element
}

function operationCell(request, operation) {
  const wrap = document.createElement('span')
  wrap.className = 'op-cell'
  const name = document.createElement('span')
  name.className = 'op-name'
  name.dir = 'auto'
  name.textContent = operation.name
  wrap.append(badge(operation.type, TYPE_BADGE[operation.type]), name)
  if (operation.batched) {
    const extra = document.createElement('span')
    extra.className = 'op-extra'
    extra.textContent = `${operation.index + 1}/${request.operations.length}`
    wrap.append(extra)
  }
  return wrap
}

function statusCell(request, operation) {
  const wrap = document.createElement('span')
  wrap.className = 'status-cell'
  const code = document.createElement('span')
  code.textContent = request.status ? String(request.status) : 'Failed'
  if (!request.status || request.status >= 400) code.className = 'status-bad'
  wrap.append(code)
  if (errorsOf(request, operation).length) wrap.append(badge('Errors', 'badge-red'))
  return wrap
}

function rowElement(row, focusable) {
  const { request, operation } = row
  const tr = document.createElement('tr')
  tr.dataset.key = row.key
  tr.tabIndex = focusable ? 0 : -1
  tr.setAttribute('aria-selected', String(row.key === selected))
  if (!request.status || request.status >= 400 || errorsOf(request, operation).length) tr.className = 'row-failed'
  tr.append(
    cell('col-name', operationCell(request, operation), operation.name),
    cell('col-url op-url', placeOf(request.url), request.url),
    cell('col-status', statusCell(request, operation)),
    cell('col-size num', sizeOf(request.size)),
    cell('col-time num', timeOf(request.time)),
  )
  return tr
}

function renderRequests() {
  const focusedKey = document.activeElement?.closest?.('#rows tr')?.dataset.key
  const rows = allRows()
  const visible = visibleRows(rows)
  showErrors()
  const term = $('filter').value.trim()
  const focusKey = visible.some((row) => row.key === selected) ? selected : visible[0]?.key
  $('rows').replaceChildren(...visible.map((row) => rowElement(row, row.key === focusKey)))
  $('ops').hidden = !visible.length
  $('empty').hidden = rows.length > 0
  $('no-match').hidden = !(rows.length > 0 && visible.length === 0)
  $('no-match-title').textContent = `No operations match “${term}”`
  if (focusedKey) $('rows').querySelector(`tr[data-key="${focusedKey}"]`)?.focus()
  renderDetail()
}

function currentRow() {
  if (!selected) return null
  const [requestId, index] = selected.split(':').map(Number)
  const request = store?.requests.find((entry) => entry.id === requestId)
  const operation = request?.operations[index]
  return operation ? { key: selected, request, operation } : null
}

function select(key) {
  selected = key
  renderRequests()
  $('rows').querySelector(`tr[data-key="${key}"]`)?.focus()
}

function closeDetail() {
  const key = selected
  selected = null
  renderRequests()
  $('rows').querySelector(`tr[data-key="${key}"]`)?.focus()
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch (error) {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    if (!copied) throw error
  }
}

function wireCopy(button, getText) {
  const label = button.textContent
  button.addEventListener('click', async () => {
    try {
      await copy(getText())
      button.textContent = 'Copied'
      button.removeAttribute('title')
    } catch (error) {
      button.textContent = 'Copy failed'
      button.title = error.message
    }
    setTimeout(() => {
      button.textContent = label
    }, 1500)
  })
  return button
}

function smallButton(label, onClick) {
  const button = document.createElement('button')
  button.className = 'button small'
  button.type = 'button'
  button.textContent = label
  if (onClick) button.addEventListener('click', onClick)
  return button
}

function iconButton(label, path, onClick) {
  const button = document.createElement('button')
  button.className = 'icon-button'
  button.type = 'button'
  button.title = label
  button.setAttribute('aria-label', label)
  button.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${path}"/></svg>`
  button.addEventListener('click', onClick)
  return button
}

function copyButton(getText, label = 'Copy') {
  return wireCopy(smallButton(label), getText)
}

function actions(buttons) {
  const element = document.createElement('div')
  element.className = 'detail-actions'
  element.append(...buttons)
  return element
}

function note(text) {
  const element = document.createElement('p')
  element.className = 'block-note'
  element.textContent = text
  return element
}

function block(title, actions, ...content) {
  const element = document.createElement('section')
  element.className = 'block'
  const head = document.createElement('div')
  head.className = 'block-head'
  const heading = document.createElement('h2')
  heading.className = 'block-title'
  heading.textContent = title
  head.append(heading, ...actions)
  element.append(head, ...content)
  return element
}

function state(title, text, error = false) {
  const element = document.createElement('div')
  element.className = `state${error ? ' state-error' : ''}`
  const heading = document.createElement('p')
  heading.className = 'state-title'
  heading.textContent = title
  const body = document.createElement('p')
  body.className = error ? 'state-detail' : 'state-text'
  body.textContent = text
  element.append(heading, body)
  return element
}

function pairs(list) {
  const element = document.createElement('dl')
  element.className = 'pairs'
  for (const [name, value] of list) {
    const term = document.createElement('dt')
    term.textContent = name
    const description = document.createElement('dd')
    description.dir = 'auto'
    description.textContent = value
    element.append(term, description)
  }
  return element
}

function toggle(label, checked, onChange) {
  const wrap = document.createElement('label')
  wrap.className = 'toggle'
  const input = document.createElement('input')
  input.className = 'switch'
  input.type = 'checkbox'
  input.checked = checked
  input.addEventListener('change', () => onChange(input.checked))
  const text = document.createElement('span')
  text.textContent = label
  wrap.append(input, text)
  return wrap
}

function graphqlFragment(text) {
  const fragment = document.createDocumentFragment()
  for (const token of tokenize(text)) {
    if (['space', 'other', 'name', 'spread'].includes(token.type)) {
      fragment.append(token.value)
    } else {
      const span = document.createElement('span')
      span.className = `tok-${token.type}`
      span.textContent = token.value
      fragment.append(span)
    }
  }
  return fragment
}

function code(text, language, extra = '') {
  const pre = document.createElement('pre')
  pre.className = `code${extra ? ` ${extra}` : ''}`
  pre.dir = 'auto'
  if (language === 'plain' || text.length > HIGHLIGHT_LIMIT) pre.textContent = text
  else pre.append(graphqlFragment(text))
  return pre
}

function pretty(value) {
  return JSON.stringify(value, null, 2)
}

function foldButtons(view) {
  if (!view.classList.contains('json') || !hasBranches(view)) return []
  return [smallButton('Expand all', () => expandAll(view)), smallButton('Collapse all', () => collapseAll(view))]
}

function jsonBlock(title, value) {
  const view = jsonTree(value, title)
  return block(title, [...foldButtons(view), copyButton(() => pretty(value))], view)
}

function headerText(headers) {
  return headers.map((header) => `${header.name}: ${header.value}`).join('\n')
}

function headersTab(request) {
  const list = (headers) => (headers.length ? pairs(headers.map((header) => [header.name, header.value])) : note('No headers.'))
  return {
    body: [
      block('General', [], pairs([
        ['Request URL', request.url],
        ['Method', request.method],
        ['Status', `${request.status || 'Failed'} ${request.statusText ?? ''}`.trim()],
        ['Size', sizeOf(request.size)],
        ['Time', timeOf(request.time)],
      ])),
      block('Request headers', request.requestHeaders.length ? [copyButton(() => headerText(request.requestHeaders))] : [], list(request.requestHeaders)),
      block('Response headers', request.responseHeaders.length ? [copyButton(() => headerText(request.responseHeaders))] : [], list(request.responseHeaders)),
    ],
  }
}

function requestTab(request, operation) {
  const body = []
  if (operation.batched) body.push(note(`Operation ${operation.index + 1} of ${request.operations.length} in one batched request.`))
  if (operation.query) {
    const text = () => (settings.formatted ? format(operation.query) : operation.query)
    body.push(block('Query', [toggle('Formatted', settings.formatted, (checked) => saveSettings({ formatted: checked })), copyButton(text)], code(text(), 'graphql')))
  } else {
    body.push(block('Persisted query', operation.hash ? [copyButton(() => operation.hash)] : [], note('The page sent only the hash of a query the server already knows.'), code(operation.hash ?? 'No hash in the request.', 'plain')))
  }
  if (operation.variables && Object.keys(operation.variables).length) body.push(jsonBlock('Variables', operation.variables))
  if (operation.extensions) body.push(jsonBlock('Extensions', operation.extensions))
  if (operation.files.length) body.push(block('Files', [], pairs(operation.files.map((file) => [file.name, file.paths.join(', ')]))))
  return { body }
}

function bodyState(request) {
  if (request.bodyState === 'loading') return [note('Loading the response…')]
  if (request.bodyState === 'failed') return [state('The response is not available', request.bodyError, true)]
  return null
}

function findBar() {
  const wrap = document.createElement('div')
  wrap.className = 'find'
  const input = document.createElement('input')
  input.className = 'input'
  input.type = 'search'
  input.placeholder = 'Find in response'
  input.setAttribute('aria-label', 'Find in response')
  input.autocomplete = 'off'
  input.spellcheck = false
  input.value = findTerm
  const count = document.createElement('span')
  count.className = 'find-count'
  count.id = 'find-count'
  count.setAttribute('aria-live', 'polite')
  input.addEventListener('input', () => {
    findTerm = input.value
    findIndex = 0
    runFind(0)
  })
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    runFind(event.shiftKey ? -1 : 1)
  })
  wrap.append(input, iconButton('Previous match', 'm18 15l-6-6l-6 6', () => runFind(-1)), iconButton('Next match', 'm6 9l6 6l6-6', () => runFind(1)), count)
  return wrap
}

function responseTab(request, operation) {
  const waiting = bodyState(request)
  if (waiting) return { body: waiting }
  const response = responseOf(request, operation)
  if (response === undefined) {
    return {
      tools: [findBar(), actions([copyButton(() => request.body)])],
      body: [note('The server did not send JSON, so this is the body as it came.'), code(request.body, 'plain')],
    }
  }
  const body = []
  if (operation.batched) body.push(note(`Response ${operation.index + 1} of ${request.operations.length} from one batched request.`))
  const errors = errorsOf(request, operation)
  if (errors.length) {
    const lines = errors.map((error) => [error?.message ?? pretty(error), Array.isArray(error?.path) ? `at ${error.path.join('.')}` : ''].filter(Boolean).join(' '))
    body.push(block(errors.length === 1 ? 'Error' : `${errors.length} errors`, [], code(lines.join('\n'), 'plain', 'code-error')))
  }
  const view = jsonTree(response, 'Response')
  body.push(view)
  return { tools: [findBar(), actions([...foldButtons(view), copyButton(() => pretty(response))])], body }
}

function rawTab(request) {
  const waiting = bodyState(request)
  if (waiting) return { body: waiting }
  return { body: [block('Body as received', [copyButton(() => request.body)], request.body ? code(request.body, 'plain') : note('The response body is empty.'))] }
}

function tracingOf(request, operation) {
  const tracing = responseOf(request, operation)?.extensions?.tracing
  return Array.isArray(tracing?.execution?.resolvers) && tracing.execution.resolvers.length ? tracing : null
}

function tracingTab(request, operation) {
  const tracing = tracingOf(request, operation)
  const resolvers = tracing.execution.resolvers
  const total = Math.max(tracing.duration || 0, ...resolvers.map((resolver) => (resolver.startOffset || 0) + (resolver.duration || 0)), 1)
  const list = document.createElement('div')
  list.className = 'trace'
  for (const resolver of [...resolvers].sort((a, b) => (a.startOffset || 0) - (b.startOffset || 0))) {
    const row = document.createElement('div')
    row.className = 'trace-row'
    const path = document.createElement('span')
    path.className = 'trace-path'
    path.textContent = Array.isArray(resolver.path) ? resolver.path.join('.') : String(resolver.fieldName ?? '')
    path.title = `${resolver.parentType ?? ''}.${resolver.fieldName ?? ''}: ${resolver.returnType ?? ''}`
    const track = document.createElement('span')
    track.className = 'trace-track'
    const bar = document.createElement('span')
    bar.className = 'trace-bar'
    bar.style.insetInlineStart = `${((resolver.startOffset || 0) / total) * 100}%`
    bar.style.width = `${((resolver.duration || 0) / total) * 100}%`
    track.append(bar)
    const time = document.createElement('span')
    time.className = 'trace-time'
    time.textContent = `${decimal.format((resolver.duration || 0) / 1e6)} ms`
    row.append(path, track, time)
    list.append(row)
  }
  return { body: [block(`Resolvers, ${decimal.format(total / 1e6)} ms in all`, [], list)] }
}

function renderDetail(force = false) {
  const row = currentRow()
  if (selected && !row) selected = null
  $('requests').classList.toggle('with-detail', Boolean(row))
  $('detail').hidden = !row
  if (!row) {
    rendered = ''
    return
  }
  const { request, operation } = row
  const traced = Boolean(tracingOf(request, operation))
  const openTab = tab === 'tracing' && !traced ? 'response' : tab
  const signature = `${row.key}|${openTab}|${request.bodyState}|${settings.formatted}`
  if (!force && signature === rendered) return
  rendered = signature
  $('detail-name').textContent = operation.name
  $('tracing-tab').hidden = !traced
  for (const input of document.querySelectorAll('.detail-tabs input')) input.checked = input.value === openTab
  const { tools = [], body } = { headers: headersTab, request: requestTab, response: responseTab, raw: rawTab, tracing: tracingTab }[openTab](request, operation)
  $('detail-tools').replaceChildren(...tools)
  $('detail-tools').hidden = !tools.length
  $('detail-body').replaceChildren(...body)
  $('detail-body').scrollTop = 0
  $('detail-path').hidden = true
  if (openTab === 'response') runFind(0)
}

function runFind(step) {
  paint([])
  const count = $('find-count')
  if (!count) return
  const needle = findTerm.trim().toLowerCase()
  if (needle) for (const tree of $('detail-body').querySelectorAll('.json')) materialize(tree)
  findRanges = needle ? [...$('detail-body').querySelectorAll('.code')].flatMap((element) => rangesIn(element, needle, MATCH_LIMIT)) : []
  if (!findRanges.length) {
    count.textContent = needle ? 'No matches' : ''
    return
  }
  findIndex = (((findIndex + step) % findRanges.length) + findRanges.length) % findRanges.length
  reveal(findRanges[findIndex].startContainer.parentElement)
  paint(findRanges, findIndex)
  count.textContent = `${findIndex + 1} of ${findRanges.length}${findRanges.length === MATCH_LIMIT ? '+' : ''}`
  const box = $('detail-body').getBoundingClientRect()
  const spot = findRanges[findIndex].getBoundingClientRect()
  if (spot.top < box.top || spot.bottom > box.bottom) $('detail-body').scrollTop += spot.top - box.top - box.height / 3
}

function socketKey(entry) {
  return `${entry.startedDateTime} ${entry.request.url}`
}

function messageContent(message) {
  const data = message.data ?? ''
  if (message.opcode === 2 || !settings.fullMessages) {
    const line = document.createElement('div')
    line.className = 'message-data'
    line.dir = 'auto'
    line.textContent = message.opcode === 2 ? `Binary message, ${sizeOf(Math.floor(data.length * 0.75))}` : data
    return line
  }
  let value
  try {
    value = JSON.parse(data)
  } catch {
    return code(data, 'plain')
  }
  return jsonTree(value, 'Message')
}

function messageElement(message) {
  const item = document.createElement('div')
  item.className = 'message'
  const head = document.createElement('div')
  head.className = 'message-head'
  const time = document.createElement('span')
  time.textContent = clock.format(new Date(message.time * 1000))
  head.append(badge(message.type === 'send' ? 'Sent' : 'Received', message.type === 'send' ? '' : 'badge-green'), time)
  item.append(head, messageContent(message))
  return item
}

function renderSockets() {
  const focusedKey = document.activeElement?.closest?.('#socket-rows tr')?.dataset.key
  const term = $('socket-filter').value.trim().toLowerCase()
  const visible = sockets.filter((socket) => socket.request.url.toLowerCase().includes(term))
  $('socket-failed').hidden = !socketError
  $('socket-failed-detail').textContent = socketError
  $('socket-rows').replaceChildren(...visible.map((socket) => {
    const tr = document.createElement('tr')
    const socketId = socketKey(socket)
    tr.dataset.key = socketId
    tr.tabIndex = socketId === (selectedSocket ?? socketKey(visible[0])) ? 0 : -1
    tr.setAttribute('aria-selected', String(socketId === selectedSocket))
    tr.append(
      cell('col-name op-url', socket.request.url, socket.request.url),
      cell('col-status', socket.response.status === 101 ? 'Open' : String(socket.response.status || 'Failed')),
      cell('col-time num', String(socket._webSocketMessages?.length ?? 0)),
    )
    return tr
  }))
  $('socket-table').hidden = !visible.length
  $('socket-empty').hidden = Boolean(socketError) || sockets.length > 0
  $('socket-no-match').hidden = !(sockets.length > 0 && visible.length === 0)
  $('socket-no-match-title').textContent = `No connections match “${$('socket-filter').value.trim()}”`
  if (focusedKey) $('socket-rows').querySelector(`tr[data-key="${CSS.escape(focusedKey)}"]`)?.focus()
  const socket = sockets.find((entry) => socketKey(entry) === selectedSocket)
  $('sockets').classList.toggle('with-detail', Boolean(socket))
  $('socket-detail').hidden = !socket
  if (!socket) {
    socketBody = ''
    return
  }
  const messages = socket._webSocketMessages ?? []
  $('socket-name').textContent = placeOf(socket.request.url)
  $('socket-meta').textContent = `${socket.request.url} · ${messages.length} ${messages.length === 1 ? 'message' : 'messages'}`
  const signature = `${selectedSocket}|${settings.fullMessages}`
  if (signature === socketBody && messages.length === socketCount) return
  const existing = $('socket-body').querySelector('.messages')
  if (signature === socketBody && existing && messages.length > socketCount) {
    existing.append(...messages.slice(socketCount).map(messageElement))
  } else if (!messages.length) {
    $('socket-body').replaceChildren(note('No messages on this connection yet.'))
    $('socket-path').hidden = true
  } else {
    const list = document.createElement('div')
    list.className = 'messages'
    list.append(...messages.map(messageElement))
    $('socket-body').replaceChildren(list)
    $('socket-path').hidden = true
  }
  socketBody = signature
  socketCount = messages.length
}

function pollSockets() {
  chrome.devtools.network.getHAR((log) => {
    if (!log?.entries) {
      socketError = 'Chrome did not return the network log.'
      sockets = []
    } else {
      socketError = ''
      sockets = log.entries.filter((entry) => entry._resourceType === 'websocket')
    }
    renderSockets()
  })
}

function syncPolling() {
  const active = shown && view === 'sockets'
  if (active && !socketTimer) {
    pollSockets()
    socketTimer = setInterval(pollSockets, 1000)
  } else if (!active && socketTimer) {
    clearInterval(socketTimer)
    socketTimer = null
  }
}

function renderToolbar() {
  for (const input of $('toolbar').querySelectorAll('input[type="radio"], input[type="checkbox"]')) {
    if (input.name === 'view') input.checked = input.value === view
    else if (input.type === 'radio') input.checked = settings[input.name] === input.value
    else input.checked = Boolean(settings[input.name])
  }
  $('requests-tools').hidden = view !== 'requests'
  $('sockets-tools').hidden = view !== 'sockets'
  $('requests').hidden = view !== 'requests'
  $('sockets').hidden = view !== 'sockets'
}

function render() {
  renderToolbar()
  if (view === 'requests') renderRequests()
  else renderSockets()
}

function saveSettings(changes) {
  settings = { ...settings, ...changes }
  rendered = ''
  render()
  chrome.storage.sync.set({ [key]: settings }).then(
    () => {
      saveError = ''
      showErrors()
    },
    (error) => {
      saveError = `MyTools could not save this setting: ${error.message}`
      showErrors()
    },
  )
}

function wirePathBar(source, bar) {
  const text = bar.querySelector('.path-text')
  const [copyPath, copyValue] = bar.querySelectorAll('button')
  let current = null
  wireCopy(copyPath, () => current.path)
  wireCopy(copyValue, () => (typeof current.value === 'string' ? current.value : pretty(current.value)))
  source.addEventListener('json-select', (event) => {
    current = event.detail
    text.textContent = current.path || current.label
    copyPath.disabled = !current.path
    bar.hidden = false
  })
}

function moveSelection(listId, step, onPick) {
  const rows = [...$(listId).querySelectorAll('tr')]
  const index = rows.indexOf(document.activeElement)
  const next = rows[Math.min(rows.length - 1, Math.max(0, index + step))]
  if (next) onPick(next.dataset.key)
}

function start() {
  if (store) return
  store = window.mytoolsGraphqlStore
  unsubscribe = store.subscribe(() => {
    if (view === 'requests') renderRequests()
  })
}

$('toolbar').addEventListener('change', (event) => {
  const { name, value, checked, type } = event.target
  if (name === 'view') {
    view = value
    render()
    syncPolling()
  } else if (name && type === 'radio') saveSettings({ [name]: value })
  else if (name && type === 'checkbox') saveSettings({ [name]: checked })
})
$('filter').addEventListener('input', renderRequests)
$('socket-filter').addEventListener('input', renderSockets)
$('clear').addEventListener('click', () => {
  selected = null
  store?.clear()
  if (!store) renderRequests()
})
$('clear-filter').addEventListener('click', () => {
  $('filter').value = ''
  renderRequests()
  $('filter').focus()
})
$('clear-socket-filter').addEventListener('click', () => {
  $('socket-filter').value = ''
  renderSockets()
  $('socket-filter').focus()
})
for (const button of document.querySelectorAll('[data-reload]')) button.addEventListener('click', () => chrome.devtools.inspectedWindow.reload())
$('rows').addEventListener('click', (event) => {
  const row = event.target.closest('tr')
  if (row) select(row.dataset.key)
})
$('rows').addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    moveSelection('rows', event.key === 'ArrowDown' ? 1 : -1, select)
  } else if (event.key === 'Enter') select(event.target.closest('tr')?.dataset.key)
})
$('socket-rows').addEventListener('click', (event) => {
  const row = event.target.closest('tr')
  if (!row) return
  selectedSocket = row.dataset.key
  renderSockets()
  $('socket-rows').querySelector(`tr[data-key="${CSS.escape(selectedSocket)}"]`)?.focus()
})
$('socket-rows').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return
  event.preventDefault()
  const pick = (socketId) => {
    selectedSocket = socketId
    renderSockets()
    $('socket-rows').querySelector(`tr[data-key="${CSS.escape(socketId)}"]`)?.focus()
  }
  if (event.key === 'Enter') pick(event.target.closest('tr')?.dataset.key)
  else moveSelection('socket-rows', event.key === 'ArrowDown' ? 1 : -1, pick)
})
document.querySelector('.detail-tabs').addEventListener('change', (event) => {
  tab = event.target.value
  renderDetail(true)
})
wireCopy($('curl'), () => curlOf(currentRow().request))
wirePathBar($('detail-body'), $('detail-path'))
wirePathBar($('socket-body'), $('socket-path'))
$('close').addEventListener('click', closeDetail)
$('socket-close').addEventListener('click', () => {
  selectedSocket = null
  renderSockets()
})
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  if (view === 'requests' && selected) {
    event.preventDefault()
    closeDetail()
  } else if (view === 'sockets' && selectedSocket) {
    event.preventDefault()
    selectedSocket = null
    renderSockets()
  }
})
window.addEventListener('mytools-graphql-shown', () => {
  shown = true
  start()
  render()
  syncPolling()
})
window.addEventListener('mytools-graphql-hidden', () => {
  shown = false
  syncPolling()
})
window.addEventListener('pagehide', () => unsubscribe?.())

try {
  settings = { ...defaults, ...(await chrome.storage.sync.get(key))[key] }
} catch (error) {
  saveError = `MyTools could not load the GraphQL Inspector settings: ${error.message}`
}
if (window.mytoolsGraphqlStore) {
  shown = true
  start()
}
render()
showErrors()
syncPolling()
