const plural = new Intl.PluralRules('en-US')
const number = new Intl.NumberFormat('en-US')
const BUDGET = 3000
const facts = new WeakMap()
const pending = new WeakMap()
let chosen = null

function sizeOf(value) {
  return Array.isArray(value) ? value.length : Object.keys(value).length
}

function isBranch(value) {
  return value !== null && typeof value === 'object' && sizeOf(value) > 0
}

function countOf(value) {
  const size = sizeOf(value)
  const [one, many] = Array.isArray(value) ? ['item', 'items'] : ['key', 'keys']
  return `${number.format(size)} ${plural.select(size) === 'one' ? one : many}`
}

function openDepth(value, budget) {
  if (budget === Infinity) return Infinity
  let level = [value]
  let lines = 1
  let depth = 0
  while (level.length) {
    const next = []
    let added = level.length
    for (const node of level) {
      const children = Array.isArray(node) ? node : Object.values(node)
      added += children.length
      if (depth > 0 && lines + added > budget) return depth
      for (const child of children) if (isBranch(child)) next.push(child)
    }
    lines += added
    depth += 1
    level = next
  }
  return Infinity
}

export function pathOf(segments) {
  return segments
    .map((segment, index) => {
      if (typeof segment === 'number') return `[${segment}]`
      if (/^[A-Za-z_$][\w$]*$/.test(segment)) return index ? `.${segment}` : segment
      return `[${JSON.stringify(segment)}]`
    })
    .join('')
}

function span(className, text) {
  const element = document.createElement('span')
  element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function valueToken(value, links) {
  if (value !== null && typeof value === 'object') return span('tok-punct', Array.isArray(value) ? '[]' : '{}')
  if (typeof value !== 'string') return span(typeof value === 'number' ? 'tok-number' : 'tok-literal', JSON.stringify(value))
  const text = JSON.stringify(value)
  const element = span('tok-string')
  if (links && /^https?:\/\/[^\s"]+$/i.test(value)) {
    const link = document.createElement('a')
    link.href = value
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.textContent = text.slice(1, -1)
    element.append('"', link, '"')
    return element
  }
  element.textContent = text
  element.dir = 'auto'
  return element
}

function slot(branch) {
  const element = span(branch ? 'json-toggle' : 'json-gap')
  element.setAttribute('aria-hidden', 'true')
  return element
}

function fillChildren(container, value, segments, depth, plan) {
  const array = Array.isArray(value)
  const entries = array ? value.map((item, index) => [index, item]) : Object.entries(value)
  entries.forEach(([name, item], index) => {
    container.append(build(item, array ? undefined : name, [...segments, name], depth + 1, index + 1, entries.length, plan))
  })
}

function build(value, key, segments, depth, position, total, plan) {
  const branch = isBranch(value)
  const last = position === total
  const indent = '  '.repeat(depth)
  const line = document.createElement('div')
  line.className = 'json-line'
  line.style.setProperty('--depth', depth)
  line.tabIndex = -1
  line.setAttribute('role', 'treeitem')
  line.setAttribute('aria-level', depth + 1)
  line.setAttribute('aria-posinset', position)
  line.setAttribute('aria-setsize', total)
  facts.set(line, { segments, value })
  if (indent) line.append(indent)
  line.append(slot(branch))
  if (key !== undefined) {
    const name = span('tok-key', JSON.stringify(key))
    name.dir = 'auto'
    line.append(name, ': ')
  }
  if (!branch) {
    line.append(valueToken(value, plan.links))
    if (!last) line.append(span('tok-punct', ','))
    return line
  }
  const array = Array.isArray(value)
  const fold = span('json-fold')
  fold.dataset.close = `${array ? ']' : '}'}${last ? '' : ','}`
  fold.dataset.count = countOf(value)
  fold.setAttribute('aria-hidden', 'true')
  line.append(span('tok-punct', array ? '[' : '{'), fold)
  const children = document.createElement('div')
  children.className = 'json-children'
  const close = document.createElement('div')
  close.className = 'json-line json-close'
  close.style.setProperty('--depth', depth)
  close.setAttribute('aria-hidden', 'true')
  if (indent) close.append(indent)
  close.append(slot(false), span('tok-punct', array ? ']' : '}'))
  if (!last) close.append(span('tok-punct', ','))
  const node = document.createElement('div')
  node.className = 'json-node'
  node.append(line, children, close)
  if (depth < plan.depth) {
    line.setAttribute('aria-expanded', 'true')
    fillChildren(children, value, segments, depth, plan)
  } else {
    node.classList.add('collapsed')
    line.setAttribute('aria-expanded', 'false')
    pending.set(node, { value, segments, depth, links: plan.links })
  }
  return node
}

function fill(node, budget) {
  const job = pending.get(node)
  if (!job) return
  pending.delete(node)
  const { value, segments, depth, links } = job
  fillChildren(node.children[1], value, segments, depth, { depth: depth + openDepth(value, budget), links })
}

function nodeOf(line) {
  return line.parentElement.classList.contains('json-node') ? line.parentElement : null
}

function headOf(item) {
  return item.classList.contains('json-node') ? item.firstElementChild : item
}

function isOpen(item) {
  return item.classList.contains('json-node') && !item.classList.contains('collapsed')
}

function parentHead(item) {
  return item.parentElement.closest('.json-node')?.firstElementChild ?? null
}

function lastLine(item) {
  while (isOpen(item)) item = item.children[1].lastElementChild
  return headOf(item)
}

function nextLine(item) {
  if (isOpen(item)) return headOf(item.children[1].firstElementChild)
  for (let at = item; at; at = at.parentElement.closest('.json-node')) {
    if (at.nextElementSibling) return headOf(at.nextElementSibling)
  }
  return null
}

function previousLine(item) {
  return item.previousElementSibling ? lastLine(item.previousElementSibling) : parentHead(item)
}

function setOpen(node, open) {
  if (open) fill(node, BUDGET)
  node.classList.toggle('collapsed', !open)
  node.firstElementChild.setAttribute('aria-expanded', String(open))
}

function keepTabStop(tree) {
  const stop = tree.querySelector('.json-line[tabindex="0"]')
  let target = stop
  for (let at = stop.parentElement; at !== tree; at = at.parentElement) {
    if (at.classList.contains('json-children') && at.parentElement.classList.contains('collapsed')) target = at.parentElement.firstElementChild
  }
  if (target === stop) return
  stop.tabIndex = -1
  target.tabIndex = 0
}

function fold(node, open, branch) {
  if (branch && open) fill(node, Infinity)
  for (const each of branch ? [node, ...node.querySelectorAll('.json-node')] : [node]) setOpen(each, open)
  keepTabStop(node.closest('.json'))
}

function choose(line, keyboard) {
  const tree = line.closest('.json')
  const stop = tree.querySelector('.json-line[tabindex="0"]')
  if (stop !== line) {
    stop.tabIndex = -1
    line.tabIndex = 0
  }
  chosen?.removeAttribute('aria-selected')
  line.setAttribute('aria-selected', 'true')
  chosen = line
  line.focus({ preventScroll: true })
  if (keyboard) line.scrollIntoView({ block: 'nearest' })
  const { segments, value } = facts.get(line)
  line.dispatchEvent(new CustomEvent('json-select', { bubbles: true, detail: { path: pathOf(segments), value, label: tree.getAttribute('aria-label') } }))
}

function onClick(event) {
  const line = event.target.closest('.json-line[role="treeitem"]')
  if (!line || event.target.closest('a')) return
  const control = event.target.closest('.json-toggle, .json-fold')
  if (control) {
    const node = nodeOf(line)
    fold(node, node.classList.contains('collapsed'), event.altKey)
  }
  if (control || document.getSelection().isCollapsed) choose(line, false)
}

function onKeydown(event) {
  const line = event.target
  if (!line.matches('.json-line[role="treeitem"]')) return
  const node = nodeOf(line)
  const item = node ?? line
  let next = null
  if (event.key === 'ArrowDown') next = nextLine(item)
  else if (event.key === 'ArrowUp') next = previousLine(item)
  else if (event.key === 'ArrowRight') {
    if (node && (event.altKey || node.classList.contains('collapsed'))) fold(node, true, event.altKey)
    else if (node) next = headOf(node.children[1].firstElementChild)
  } else if (event.key === 'ArrowLeft') {
    if (node && (event.altKey || !node.classList.contains('collapsed'))) fold(node, false, event.altKey)
    else next = parentHead(item)
  } else if (event.key === 'Home') next = event.currentTarget.querySelector('.json-line')
  else if (event.key === 'End') next = lastLine(event.currentTarget.firstElementChild)
  else if (event.key === 'Enter' && node) fold(node, node.classList.contains('collapsed'), event.altKey)
  else return
  event.preventDefault()
  if (next) choose(next, true)
}

export function jsonTree(value, label, { links = false } = {}) {
  const tree = document.createElement('div')
  tree.className = 'code json'
  tree.dir = 'ltr'
  tree.setAttribute('role', 'tree')
  tree.setAttribute('aria-label', label)
  tree.append(build(value, undefined, [], 0, 1, 1, { depth: isBranch(value) ? openDepth(value, BUDGET) : 0, links }))
  tree.querySelector('.json-line').tabIndex = 0
  tree.addEventListener('click', onClick)
  tree.addEventListener('keydown', onKeydown)
  return tree
}

export function hasBranches(tree) {
  return tree.querySelector('.json-node .json-node') !== null
}

export function materialize(tree) {
  for (const node of [...tree.querySelectorAll('.json-node')]) fill(node, Infinity)
}

export function expandAll(tree) {
  materialize(tree)
  for (const node of tree.querySelectorAll('.json-node.collapsed')) setOpen(node, true)
}

export function collapseAll(tree) {
  for (const node of tree.querySelectorAll('.json-node .json-node')) setOpen(node, false)
  keepTabStop(tree)
}

export function reveal(element) {
  const tree = element.closest('.json')
  for (let at = element; tree && at !== tree; at = at.parentElement) {
    if ((at.classList.contains('json-children') || at.classList.contains('json-close')) && at.parentElement.classList.contains('collapsed')) setOpen(at.parentElement, true)
  }
}
