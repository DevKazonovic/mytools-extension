const OPERATION_TYPES = ['query', 'mutation', 'subscription']
const KEYWORDS = new Set([...OPERATION_TYPES, 'fragment', 'on', 'true', 'false', 'null'])
const SKIPPED_CURL_HEADERS = new Set(['content-length', 'host', 'connection', 'accept-encoding'])

function parseJson(text) {
  if (typeof text !== 'string' || !text.trim()) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function headerOf(headers, name) {
  return headers?.find((header) => header.name.toLowerCase() === name)?.value ?? ''
}

export function tokenize(source) {
  const tokens = []
  let index = 0
  const take = (type, end) => {
    tokens.push({ type, value: source.slice(index, end) })
    index = end
  }
  while (index < source.length) {
    const char = source[index]
    if (/[\s,﻿]/.test(char)) {
      let end = index + 1
      while (end < source.length && /[\s,﻿]/.test(source[end])) end++
      take('space', end)
    } else if (char === '#') {
      const end = source.indexOf('\n', index)
      take('comment', end === -1 ? source.length : end)
    } else if (source.startsWith('"""', index)) {
      let end = index + 3
      while (end < source.length && !(source.startsWith('"""', end) && source[end - 1] !== '\\')) end++
      take('string', Math.min(end + 3, source.length))
    } else if (char === '"') {
      let end = index + 1
      while (end < source.length && source[end] !== '"' && source[end] !== '\n') end += source[end] === '\\' ? 2 : 1
      take('string', Math.min(end + 1, source.length))
    } else if (source.startsWith('...', index)) {
      take('spread', index + 3)
    } else if (char === '$' && /[_A-Za-z]/.test(source[index + 1] ?? '')) {
      let end = index + 2
      while (end < source.length && /\w/.test(source[end])) end++
      take('variable', end)
    } else if (/[_A-Za-z]/.test(char)) {
      let end = index + 1
      while (end < source.length && /\w/.test(source[end])) end++
      take(KEYWORDS.has(source.slice(index, end)) ? 'keyword' : 'name', end)
    } else if (/[-\d]/.test(char) && /^-?\d/.test(source.slice(index, index + 2))) {
      const match = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(source.slice(index, index + 64))
      take('number', index + match[0].length)
    } else if ('!$&()[]{}:=@|'.includes(char)) {
      take('punct', index + 1)
    } else {
      take('other', index + 1)
    }
  }
  return tokens
}

export function describe(query, operationName) {
  const found = []
  let depth = 0
  let parens = 0
  let current = null
  let awaitingName = false
  for (const token of tokenize(query)) {
    if (token.type === 'space' || token.type === 'comment') continue
    if (awaitingName) {
      awaitingName = false
      if (token.type === 'name' || token.type === 'keyword') {
        current.name = token.value
        continue
      }
    }
    if (token.value === '(') parens++
    else if (token.value === ')') parens = Math.max(0, parens - 1)
    else if (token.value === '{' && parens === 0) {
      if (depth === 0 && !current) found.push({ type: 'query', name: null })
      current = null
      depth++
    } else if (token.value === '}' && parens === 0) depth = Math.max(0, depth - 1)
    else if (depth === 0 && parens === 0 && !current && token.type === 'keyword') {
      if (OPERATION_TYPES.includes(token.value)) {
        current = { type: token.value, name: null }
        found.push(current)
        awaitingName = true
      } else if (token.value === 'fragment') current = { type: 'fragment', name: null }
    }
  }
  return found.find((operation) => operationName && operation.name === operationName) ?? found[0] ?? { type: 'query', name: null }
}

function looksLikeGraphql(text) {
  const start = text.replace(/^(\s|,|#[^\n]*(\n|$))*/, '')
  return /^(\{|(query|mutation|subscription|fragment)\b)/.test(start)
}

function isOperation(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const hasQuery = typeof body.query === 'string' && looksLikeGraphql(body.query)
  const persisted = Boolean(body.extensions?.persistedQuery)
  const variables = body.variables === undefined || body.variables === null || typeof body.variables === 'object'
  return (hasQuery || persisted) && variables
}

function multipartParts(text, boundary) {
  return text
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const split = part.indexOf('\r\n\r\n') >= 0 ? part.indexOf('\r\n\r\n') : part.indexOf('\n\n')
      const head = part.slice(0, split)
      const value = part.slice(split).replace(/^\r?\n\r?\n/, '').replace(/\r?\n$/, '')
      return { name: /name="([^"]*)"/.exec(head)?.[1] ?? '', fileName: /filename="([^"]*)"/.exec(head)?.[1], value }
    })
}

function fromMultipart(postData, contentType) {
  const boundary = /boundary=("?)([^";]+)\1/.exec(contentType)?.[2]
  const parts = boundary && postData.text?.includes(`--${boundary}`)
    ? multipartParts(postData.text, boundary)
    : (postData.params ?? []).map((param) => ({ name: param.name, fileName: param.fileName, value: param.value ?? '' }))
  const operations = parseJson(parts.find((part) => part.name === 'operations')?.value)
  if (!operations) return null
  const map = parseJson(parts.find((part) => part.name === 'map')?.value) ?? {}
  const files = Object.entries(map).map(([field, paths]) => ({
    name: parts.find((part) => part.name === field)?.fileName ?? field,
    paths: Array.isArray(paths) ? paths : [],
  }))
  const bodies = Array.isArray(operations) ? operations : [operations]
  if (!bodies.every(isOperation)) return null
  return bodies.map((body, index) => ({
    body,
    files: files.filter((file) => file.paths.some((path) => (Array.isArray(operations) ? path.startsWith(`${index}.`) : true))),
  }))
}

function fromUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const body = {
    query: parsed.searchParams.get('query') ?? undefined,
    operationName: parsed.searchParams.get('operationName') ?? undefined,
    variables: parseJson(parsed.searchParams.get('variables')),
    extensions: parseJson(parsed.searchParams.get('extensions')),
  }
  return isOperation(body) ? [{ body, files: [] }] : null
}

function bodiesOf(request) {
  if (request.method === 'GET') return fromUrl(request.url)
  const postData = request.postData
  if (!postData) return null
  const contentType = (postData.mimeType || headerOf(request.headers, 'content-type')).toLowerCase()
  if (contentType.includes('multipart/form-data')) return fromMultipart(postData, postData.mimeType || headerOf(request.headers, 'content-type'))
  if (contentType.includes('application/graphql')) {
    const body = { query: postData.text ?? '' }
    return isOperation(body) ? [{ body, files: [] }] : null
  }
  const parsed = parseJson(postData.text)
  const bodies = Array.isArray(parsed) ? parsed : [parsed]
  if (!bodies.length || !bodies.every(isOperation)) return null
  return bodies.map((body) => ({ body, files: [] }))
}

export function readOperations(request) {
  const bodies = bodiesOf(request)
  if (!bodies) return null
  const batched = bodies.length > 1
  return bodies.map(({ body, files }, index) => {
    const query = typeof body.query === 'string' ? body.query : null
    const described = query ? describe(query, body.operationName) : null
    const hash = body.extensions?.persistedQuery?.sha256Hash ?? null
    return {
      index,
      batched,
      query,
      variables: body.variables ?? null,
      extensions: body.extensions ?? null,
      name: body.operationName || described?.name || (query ? 'Anonymous' : 'Persisted query'),
      type: described?.type ?? 'persisted',
      hash,
      files,
    }
  })
}

function separator(previous, token, parens, lineStart) {
  if (lineStart) return ''
  const value = token.value
  if ([')', ']', '!', ':'].includes(value)) return ''
  if (value === '}' && parens > 0) return ''
  if (['(', '[', '@'].includes(previous.value)) return ''
  if (previous.value === '{' && parens > 0) return ''
  if (previous.type === 'spread') return value === 'on' ? ' ' : ''
  if (value === '(') return ''
  const valueEnd = ['name', 'keyword', 'variable', 'number', 'string'].includes(previous.type) || [')', ']', '}', '!'].includes(previous.value)
  const valueStart = ['name', 'keyword', 'variable', 'number', 'string', 'spread'].includes(token.type) || ['[', '{'].includes(value)
  if (parens > 0 && valueEnd && valueStart) return ', '
  return ' '
}

export function format(query) {
  const tokens = tokenize(query).filter((token) => token.type !== 'space')
  const lines = ['']
  let indent = 0
  let parens = 0
  let previous = null
  let beforePrevious = null
  const lineStart = () => lines[lines.length - 1].trim() === ''
  const newline = () => {
    lines[lines.length - 1] = lines[lines.length - 1].trimEnd()
    lines.push('  '.repeat(indent))
  }
  for (const token of tokens) {
    const value = token.value
    if (token.type === 'comment') {
      if (!lineStart()) newline()
      lines[lines.length - 1] += value
      newline()
      continue
    }
    if (value === '(') parens++
    if (value === ')') parens = Math.max(0, parens - 1)
    const selection = parens === 0 && indent > 0
    if (value === '}' && parens === 0) {
      indent = Math.max(0, indent - 1)
      if (!lineStart()) newline()
      lines[lines.length - 1] = `${'  '.repeat(indent)}}`
    } else {
      const startsSelection = ['name', 'keyword', 'spread'].includes(token.type)
      const continues = previous && ([':', '@'].includes(previous.value) || previous.type === 'spread' || (previous.value === 'on' && beforePrevious?.type === 'spread'))
      if (selection && startsSelection && previous && !continues && !lineStart()) newline()
      if (indent === 0 && parens === 0 && previous?.value === '}' && token.type !== 'punct') lines.push('', '')
      lines[lines.length - 1] += (lineStart() ? '' : separator(previous, token, parens, false)) + value
      if (value === '{' && parens === 0) {
        indent++
        newline()
      }
    }
    beforePrevious = previous
    previous = token
  }
  return lines.join('\n').trim()
}

export function curlOf(request) {
  const quote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`
  const parts = [`curl ${quote(request.url)}`]
  if (!['GET', 'POST'].includes(request.method) || (request.method === 'POST' && !request.postData)) parts.push(`-X ${request.method}`)
  for (const header of request.requestHeaders) {
    if (header.name.startsWith(':') || SKIPPED_CURL_HEADERS.has(header.name.toLowerCase())) continue
    parts.push(`-H ${quote(`${header.name}: ${header.value}`)}`)
  }
  if (request.postData) parts.push(`--data-raw ${quote(request.postData)}`)
  return parts.join(' \\\n  ')
}
