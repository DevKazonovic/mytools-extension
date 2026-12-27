(() => {
  const ARTICLES = 'article.markdown-body, #wiki-body .markdown-body'
  const CONTROLS = 'mytools-heading-controls'
  const BUTTON = 'mytools-heading-button'
  const ROOT = 'mytools-headings-root'
  const HOLDER = 'mytools-headings-holder'
  const ACTION = 'data-mytools-action'
  const ICON_MODE = 'data-mytools-heading-icons'
  const COLLAPSE_ALL_BUTTON = 'data-mytools-collapse-all-button'
  const roots = new WeakMap()
  const owners = new WeakMap()
  const observer = new MutationObserver(schedule)
  let states = new WeakMap()
  let settings = headingsSettings.defaults
  let scheduled = false

  function stateOf(article) {
    const page = location.pathname + location.search
    let state = states.get(article)
    if (state?.page !== page) {
      state = { page, folded: new Set(), bare: new Set() }
      states.set(article, state)
      if (settings.headingsStartCollapsed) startCollapsed(article, state)
    }
    return state
  }

  function startCollapsed(article, state) {
    const plan = collapsePlan(outline(blocksOf(article), state))
    if (!plan.some((step) => !step.bare)) return
    collapse(state, plan)
    const target = targetOf(location.hash)
    const place = target && locate(target)
    if (place?.article !== article) return
    uncover(state, place.block)
    requestAnimationFrame(() => target.scrollIntoView())
  }

  function headingOf(block) {
    if (/^H[1-6]$/.test(block.tagName)) return block
    if (!block.classList.contains('markdown-heading')) return null
    return [...block.children].find((child) => /^H[1-6]$/.test(child.tagName)) ?? null
  }

  function level(block) {
    const heading = headingOf(block)
    return heading ? Number(heading.tagName[1]) : 0
  }

  function key(block) {
    return block.querySelector('.anchor')?.id || headingOf(block).textContent.trim()
  }

  function blocksOf(article) {
    return [...article.children].filter((child) => !child.classList.contains(HOLDER))
  }

  function outline(blocks, state) {
    const sections = new Map()
    const open = []
    blocks.forEach((block, index) => {
      const depth = level(block)
      if (!depth) return
      const next = blocks[index + 1]
      const nextDepth = next ? level(next) : 0
      const hasContent = Boolean(next) && (!nextDepth || nextDepth > depth)
      const hasOwnContent = Boolean(next) && !nextDepth
      const isTitle = sections.size === 0 && depth === 1
      const id = key(block)
      const section = {
        block,
        depth,
        hasContent,
        hasOwnContent,
        isTitle,
        isFolded: hasContent && !isTitle && state.folded.has(id),
        isBare: hasOwnContent && state.bare.has(id),
        inside: [],
      }
      while (open.length && open.at(-1).depth >= depth) open.pop()
      if (hasContent) for (const parent of open) parent.inside.push(section)
      open.push(section)
      sections.set(block, section)
    })
    return sections
  }

  function collapsePlan(sections) {
    const plan = []
    for (const section of sections.values()) {
      if (!section.hasContent) continue
      const keepHeadings = section.isTitle || (section.depth === 1 && section.inside.length > 0)
      if (keepHeadings && !section.hasOwnContent) continue
      plan.push({ section, bare: keepHeadings })
    }
    return plan
  }

  function collapse(state, plan) {
    for (const step of plan) (step.bare ? state.bare : state.folded).add(key(step.section.block))
  }

  function isCollapsed(step) {
    return step.section.isFolded || (step.bare && step.section.isBare)
  }

  function collapsedInside(section) {
    return section.isFolded || ((section.isBare || !section.hasOwnContent) && section.inside.every((child) => child.isFolded))
  }

  function apply(article) {
    const blocks = blocksOf(article)
    const sections = outline(blocks, stateOf(article))
    const open = []
    for (const block of blocks) {
      const section = sections.get(block)
      if (section) while (open.length && open.at(-1).depth >= section.depth) open.pop()
      setHidden(block, open.some((parent) => parent.isFolded) || (!section && Boolean(open.at(-1)?.isBare)))
      if (!section) continue
      setControls(headingOf(block), section)
      open.push(section)
    }
    setRoot(article, blocks, collapsePlan(sections))
  }

  function setHidden(block, hide) {
    const hidden = block.getAttribute('hidden') === 'until-found'
    if (hide && !hidden) block.setAttribute('hidden', 'until-found')
    else if (!hide && hidden) block.removeAttribute('hidden')
  }

  function setShown(element, shown) {
    if (element.hidden === shown) element.hidden = !shown
  }

  function setIcon(button, name) {
    const icon = button.children[0]
    if (icon.getAttribute('class') === `octicon octicon-${name}`) return
    icon.setAttribute('class', `octicon octicon-${name}`)
    icon.children[0].setAttribute('d', OCTICONS[name])
  }

  function setControls(heading, section) {
    const canFold = section.hasContent && !section.isTitle
    const canFoldInside = section.inside.length > 0
    let controls = [...heading.children].find((child) => child.classList.contains(CONTROLS))
    if (!canFold && !canFoldInside) {
      controls?.remove()
      return
    }
    if (!controls) {
      controls = createControls()
      heading.append(controls)
    }
    const [toggle, inside] = controls.children[0].children
    setShown(toggle, canFold)
    setShown(inside, canFoldInside)
    assign(toggle, 'aria-label', heading.textContent.trim())
    assign(toggle, 'aria-expanded', String(!section.isFolded && !section.isBare))
    const collapsed = collapsedInside(section)
    setIcon(inside, collapsed ? 'unfold' : 'fold')
    assign(inside, 'aria-label', collapsed ? 'Expand all under this heading' : 'Collapse all under this heading')
  }

  function createControls() {
    const controls = document.createElement('span')
    controls.className = CONTROLS
    const group = document.createElement('span')
    group.append(
      iconButton('toggle', 'chevron-right', BUTTON),
      iconButton('inside', 'fold', `${BUTTON} tooltipped tooltipped-n`, 'Collapse all under this heading'),
    )
    controls.append(group)
    return controls
  }

  function iconButton(action, icon, className, label) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.setAttribute(ACTION, action)
    if (label) button.setAttribute('aria-label', label)
    button.append(createOcticon(icon))
    return button
  }

  function rootAnchor(article) {
    if (article.closest('#wiki-body')) {
      const actions = document.querySelector('#wiki-wrapper .gh-header-actions')
      return actions && { parent: actions, before: actions.firstChild, reference: null }
    }
    let box = article.parentElement
    for (let depth = 0; box && depth < 8; depth++, box = box.parentElement) {
      const outlineButton = box.querySelector('button:has(> svg.octicon-list-unordered)')
      if (!outlineButton) continue
      const row = outlineButton.parentElement
      const pencil = row.querySelector('svg.octicon-pencil')
      let before = outlineButton
      if (pencil) {
        before = pencil
        while (before.parentElement !== row) before = before.parentElement
      }
      return { parent: row, before, reference: pencil?.closest('a, button') ?? outlineButton }
    }
    return null
  }

  function setRoot(article, blocks, plan) {
    let group = roots.get(article)
    const holder = group?.parentElement?.classList.contains(HOLDER) ? group.parentElement : null
    if (!plan.length) {
      ;(holder ?? group)?.remove()
      return
    }
    const anchor = group?.isConnected && !holder ? null : rootAnchor(article)
    if (!group?.isConnected || (holder && anchor)) {
      ;(holder ?? group)?.remove()
      group = createRoot(anchor?.reference ?? null)
      if (anchor) {
        anchor.parent.insertBefore(group, anchor.before)
      } else {
        const floating = document.createElement('div')
        floating.className = HOLDER
        floating.append(group)
        blocks[0].after(floating)
      }
      roots.set(article, group)
      owners.set(group, article)
    }
    const collapsed = plan.every(isCollapsed)
    const button = group.children[0]
    setIcon(button, collapsed ? 'unfold' : 'fold')
    assign(button, 'aria-label', collapsed ? 'Expand all' : 'Collapse all')
  }

  function createRoot(reference) {
    const group = document.createElement('div')
    group.className = ROOT
    const button = iconButton('all', 'fold', 'tooltipped tooltipped-n', 'Collapse all')
    if (reference) {
      for (const name of reference.classList) if (name.startsWith('prc-Button-')) button.classList.add(name)
      for (const name of ['data-size', 'data-variant']) {
        const value = reference.getAttribute(name)
        if (value) button.setAttribute(name, value)
      }
    } else {
      button.classList.add('btn', 'btn-sm')
    }
    group.append(button)
    return group
  }

  function toggleSection(article, block) {
    const state = stateOf(article)
    const section = outline(blocksOf(article), state).get(block)
    const id = key(block)
    if (section.isFolded || section.isBare) {
      state.folded.delete(id)
      state.bare.delete(id)
    } else {
      state.folded.add(id)
    }
    apply(article)
  }

  function toggleInside(article, block) {
    const state = stateOf(article)
    const section = outline(blocksOf(article), state).get(block)
    const collapsed = collapsedInside(section)
    const id = key(block)
    state.folded.delete(id)
    if (collapsed) state.bare.delete(id)
    else if (section.hasOwnContent) state.bare.add(id)
    for (const child of section.inside) {
      const childId = key(child.block)
      state.bare.delete(childId)
      if (collapsed) state.folded.delete(childId)
      else state.folded.add(childId)
    }
    apply(article)
  }

  function toggleAll(article) {
    const state = stateOf(article)
    const plan = collapsePlan(outline(blocksOf(article), state))
    const collapsed = plan.every(isCollapsed)
    state.folded.clear()
    state.bare.clear()
    if (!collapsed) collapse(state, plan)
    apply(article)
  }

  function uncover(state, block) {
    let depth = level(block) || 7
    let owner = !level(block)
    for (let element = block.previousElementSibling; element && depth > 1; element = element.previousElementSibling) {
      const current = level(element)
      if (current && current < depth) {
        state.folded.delete(key(element))
        if (owner) state.bare.delete(key(element))
        owner = false
        depth = current
      }
    }
  }

  function reveal(article, block) {
    uncover(stateOf(article), block)
    apply(article)
  }

  function locate(element) {
    const article = element.closest(ARTICLES)
    if (!article || element === article) return null
    let block = element
    while (block.parentElement !== article) block = block.parentElement
    return { article, block }
  }

  function run(button) {
    const root = button.closest(`.${ROOT}`)
    if (root) {
      const article = owners.get(root)
      if (article?.isConnected) toggleAll(article)
      return
    }
    const place = locate(button)
    if (!place) return
    if (button.getAttribute(ACTION) === 'toggle') toggleSection(place.article, place.block)
    else toggleInside(place.article, place.block)
  }

  function targetOf(hash) {
    let fragment
    try {
      fragment = decodeURIComponent(hash.slice(1))
    } catch {
      return null
    }
    return document.getElementById(`user-content-${fragment}`) ?? document.getElementById(fragment)
  }

  function revealTarget(target) {
    const place = target && locate(target)
    if (place?.block.getAttribute('hidden') !== 'until-found') return false
    reveal(place.article, place.block)
    return true
  }

  const signal = watchSettings(headingsSettings, configure)
  signal.addEventListener('abort', stop)

  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return
      const button = event.target.closest(`[${ACTION}]`)
      const link = event.target.closest('a[href^="#"]')
      if (button) run(button)
      else if (link) revealTarget(targetOf(link.getAttribute('href')))
    },
    { capture: true, signal },
  )

  document.addEventListener('beforematch', (event) => {
    const place = event.target instanceof Element ? locate(event.target) : null
    if (place?.block === event.target) reveal(place.article, place.block)
  }, { signal })

  window.addEventListener('hashchange', () => {
    const target = targetOf(location.hash)
    if (revealTarget(target)) target.scrollIntoView()
  }, { signal })

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'headings:toggle' || signal.aborted) return
    if (settings.headingsEnabled) for (const article of document.querySelectorAll(ARTICLES)) toggleAll(article)
    sendResponse()
  })

  function configure(next) {
    settings = next
    assign(document.documentElement, ICON_MODE, settings.headingIcons)
    assign(document.documentElement, COLLAPSE_ALL_BUTTON, settings.headingsCollapseAllButton ? 'shown' : 'hidden')
    if (settings.headingsEnabled) start()
    else stop()
  }

  function start() {
    observer.observe(document.body, { childList: true, subtree: true })
    scan()
  }

  function stop() {
    observer.disconnect()
    states = new WeakMap()
    for (const element of document.querySelectorAll(`.${CONTROLS}, .${HOLDER}, .${ROOT}`)) element.remove()
    for (const article of document.querySelectorAll(ARTICLES)) for (const block of blocksOf(article)) setHidden(block, false)
  }

  function scan() {
    scheduled = false
    if (signal.aborted || !settings.headingsEnabled) return
    for (const group of document.querySelectorAll(`.${ROOT}`)) {
      if (!owners.get(group)?.isConnected) (group.closest(`.${HOLDER}`) ?? group).remove()
    }
    for (const article of document.querySelectorAll(ARTICLES)) apply(article)
  }

  function schedule() {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(scan)
  }
})()
