import { pdfFromJpegs } from './pdf.js'

const PAGE_FILE = 'tools/any-site/screenshot/page.js'
const PART_HEIGHT = 16384
const PART_PIXELS = 120_000_000
const MAX_WIDTH = 16384
const MAX_SCREENS = 100
const CAPTURE_GAP_MS = 520
const POINTS_PER_PIXEL = 0.75

const params = new URLSearchParams(location.search)
const targetId = Number(params.get('tab'))
const mode = params.get('mode')
const number = new Intl.NumberFormat('en-US')
const $ = (id) => document.getElementById(`capture-${id}`)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const messageOf = (error) => (error instanceof Error ? error.message : String(error))

let me = null
let shot = null
let lastGrab = 0

class Stitcher {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.partHeight = Math.max(1, Math.min(PART_HEIGHT, Math.floor(PART_PIXELS / width)))
    this.open = new Map()
    this.closing = []
  }

  part(index) {
    if (!this.open.has(index)) {
      const canvas = new OffscreenCanvas(this.width, Math.min(this.partHeight, this.height - index * this.partHeight))
      this.open.set(index, { canvas, context: canvas.getContext('2d') })
    }
    return this.open.get(index)
  }

  close(index) {
    const { canvas } = this.open.get(index)
    this.open.delete(index)
    const { width, height } = canvas
    this.closing[index] = canvas.convertToBlob({ type: 'image/png' }).then((blob) => {
      canvas.width = 1
      canvas.height = 1
      return { blob, width, height }
    })
  }

  draw(bitmap, sx, sy, sw, sh, dx, dy) {
    const first = Math.floor(dy / this.partHeight)
    const last = Math.floor((Math.min(dy + sh, this.height) - 1) / this.partHeight)
    for (const index of [...this.open.keys()]) if (index < first) this.close(index)
    for (let index = first; index <= last; index++) {
      this.part(index).context.drawImage(bitmap, sx, sy, sw, sh, dx, dy - index * this.partHeight, sw, sh)
    }
  }

  finish() {
    for (const index of [...this.open.keys()]) this.close(index)
    return Promise.all(this.closing.filter(Boolean))
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname || url
  } catch {
    return url
  }
}

function assertCapturable(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('MySpace could not read the address of this tab.')
  }
  const store = parsed.hostname === 'chromewebstore.google.com' || (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore'))
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol) || store) {
    throw Object.assign(new Error('Chrome doesn’t let extensions capture its own pages or the Chrome Web Store. Open a website, then capture again.'), { final: true })
  }
}

async function inPage(tabId, func, args = []) {
  const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func, args })
  if (injection?.error) throw new Error(messageOf(injection.error))
  return injection?.result
}

async function ensureActive(tabId) {
  const tab = await chrome.tabs.get(tabId)
  if (!tab.active) throw new Error('The page left the screen, so MySpace stopped. Stay on the page until the screenshot opens.')
  return tab
}

async function grab(windowId) {
  const gap = lastGrab + CAPTURE_GAP_MS - Date.now()
  if (gap > 0) await wait(gap)
  let dataUrl
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
  } catch (error) {
    if (!/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/.test(messageOf(error))) throw error
    await wait(1000)
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
  } finally {
    lastGrab = Date.now()
  }
  return createImageBitmap(await (await fetch(dataUrl)).blob())
}

async function partOf(bitmap, sx, sy, sw, sh) {
  const canvas = new OffscreenCanvas(sw, sh)
  canvas.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh)
  bitmap.close()
  return { blob: await canvas.convertToBlob({ type: 'image/png' }), width: sw, height: sh }
}

function steps(total, view) {
  if (total <= view) return [0]
  const list = []
  for (let at = 0; at + view < total; at += view) list.push(at)
  list.push(total - view)
  return list
}

async function captureVisible(target) {
  await ensureActive(target.id)
  const bitmap = await grab(target.windowId)
  return { parts: [await partOf(bitmap, 0, 0, bitmap.width, bitmap.height)], scale: devicePixelRatio, cut: false }
}

async function captureArea(target) {
  const [x, y, width, height, viewport] = ['x', 'y', 'width', 'height', 'viewport'].map((key) => Number(params.get(key)))
  await ensureActive(target.id)
  const bitmap = await grab(target.windowId)
  const scale = bitmap.width / viewport
  const sx = Math.min(Math.max(0, Math.round(x * scale)), bitmap.width - 1)
  const sy = Math.min(Math.max(0, Math.round(y * scale)), bitmap.height - 1)
  const sw = Math.max(1, Math.min(Math.round(width * scale), bitmap.width - sx))
  const sh = Math.max(1, Math.min(Math.round(height * scale), bitmap.height - sy))
  return { parts: [await partOf(bitmap, sx, sy, sw, sh)], scale, cut: false }
}

async function capturePage(target) {
  await ensureActive(target.id)
  await chrome.scripting.executeScript({ target: { tabId: target.id }, files: [PAGE_FILE] })
  const plan = await inPage(target.id, () => globalThis.myspaceScreenshot.prepare())
  try {
    const allColumns = steps(plan.width, plan.viewWidth)
    const columns = allColumns.slice(0, Math.max(1, Math.floor(MAX_WIDTH / (plan.viewWidth * plan.ratio))))
    const allRows = steps(plan.height, plan.viewHeight)
    const rows = allRows.slice(0, Math.max(1, Math.floor(MAX_SCREENS / columns.length)))
    const width = Math.min(plan.width, columns.at(-1) + plan.viewWidth)
    const height = Math.min(plan.height, rows.at(-1) + plan.viewHeight)
    const total = rows.length * columns.length
    let stitcher = null
    let scale = 0
    let done = 0
    for (const [index, y] of rows.entries()) {
      for (const x of columns) {
        await ensureActive(target.id)
        const at = await inPage(target.id, (left, top, firstRow, lastRow) => globalThis.myspaceScreenshot.show(left, top, firstRow, lastRow), [x, y, index === 0, index === rows.length - 1])
        const bitmap = await grab(target.windowId)
        scale ||= bitmap.width / plan.viewport
        stitcher ??= new Stitcher(Math.round(width * scale), Math.round(height * scale))
        const area = plan.area
        stitcher.draw(bitmap, Math.round(area.x * scale), Math.round(area.y * scale), Math.round(area.width * scale), Math.round(area.height * scale), Math.round(at.x * scale), Math.round(at.y * scale))
        bitmap.close()
        done += 1
        progress(done, total)
      }
    }
    showRunning('Putting the screenshot together…', 1)
    return { parts: await stitcher.finish(), scale, cut: rows.length < allRows.length || columns.length < allColumns.length }
  } finally {
    await inPage(target.id, () => globalThis.myspaceScreenshot.restore()).catch(() => undefined)
  }
}

function showRunning(text, fraction) {
  const percent = Math.round(fraction * 100)
  $('running').hidden = false
  $('progress-text').textContent = text
  $('progress-bar').style.width = `${percent}%`
  $('progress').setAttribute('aria-valuenow', String(percent))
}

function progress(done, total) {
  showRunning(`Capturing screen ${number.format(done)} of ${number.format(total)}…`, done / total)
  chrome.action.setBadgeText({ tabId: targetId, text: `${Math.round((done / total) * 100)}%` }).catch(() => undefined)
}

function say(text, tone) {
  $('status').textContent = text
  $('status').className = tone ? `note ${tone}` : 'note'
  $('status').hidden = !text
}

function showError(error) {
  $('running').hidden = true
  $('actions').hidden = true
  $('error').hidden = false
  $('error-detail').textContent = messageOf(error)
  $('retry').hidden = Boolean(error?.final)
}

function showShot() {
  $('running').hidden = true
  $('error').hidden = true
  const height = shot.parts.reduce((sum, part) => sum + part.height, 0)
  const cssWidth = shot.parts[0].width / shot.scale
  $('meta').hidden = false
  $('meta').textContent = [hostOf(shot.url), `${number.format(Math.round(cssWidth))} × ${number.format(Math.round(height / shot.scale))} px`, shot.takenAt.toLocaleString()].join(' · ')
  const notes = []
  if (shot.cut) notes.push(`This page is longer than MySpace captures, so the screenshot holds its first ${number.format(MAX_SCREENS)} screens.`)
  if (shot.parts.length > 1) notes.push(`The page is too long for one image, so the screenshot is in ${shot.parts.length} parts. PNG and JPEG save each part as its own file, and the PDF puts each part on its own page.`)
  $('notes').textContent = notes.join(' ')
  $('notes').hidden = !notes.length
  $('copy').disabled = shot.parts.length > 1
  $('copy').title = shot.parts.length > 1 ? 'Only a screenshot in one part can be copied.' : ''
  $('shots').replaceChildren(...shot.parts.map((part, index) => {
    part.url ??= URL.createObjectURL(part.blob)
    const image = document.createElement('img')
    image.src = part.url
    image.alt = shot.parts.length > 1 ? `Screenshot, part ${index + 1} of ${shot.parts.length}` : 'Screenshot'
    image.style.width = `min(100%, ${Math.round(part.width / shot.scale)}px)`
    return image
  }))
  $('actions').hidden = false
}

function fileBase() {
  const pad = (value) => String(value).padStart(2, '0')
  const at = shot.takenAt
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} at ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}`
  const name = (shot.title || hostOf(shot.url)).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return `${name || 'Screenshot'} ${stamp}`
}

function fileNames(extension) {
  const base = fileBase()
  const count = shot.parts.length
  return shot.parts.map((_, index) => (count > 1 ? `${base} (${index + 1} of ${count}).${extension}` : `${base}.${extension}`))
}

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

async function jpegOf(part) {
  if (!part.jpeg) {
    const bitmap = await createImageBitmap(part.blob)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    part.jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
    canvas.width = 1
    canvas.height = 1
  }
  return part.jpeg
}

async function busy(text, work) {
  const buttons = [...$('actions').querySelectorAll('button')]
  const enabled = buttons.map((button) => !button.disabled)
  for (const button of buttons) button.disabled = true
  say(text)
  try {
    say(await work(), 'success')
  } catch (error) {
    say(`MySpace couldn’t do that: ${messageOf(error)}`, 'error')
  } finally {
    buttons.forEach((button, index) => {
      button.disabled = !enabled[index]
    })
  }
}

function wire() {
  $('save-png').addEventListener('click', () => busy('Saving…', async () => {
    fileNames('png').forEach((name, index) => download(shot.parts[index].blob, name))
    return shot.parts.length > 1 ? `Saved ${shot.parts.length} PNG files.` : 'Saved as PNG.'
  }))
  $('save-jpeg').addEventListener('click', () => busy('Making the JPEG…', async () => {
    const names = fileNames('jpg')
    for (const [index, part] of shot.parts.entries()) download(await jpegOf(part), names[index])
    return shot.parts.length > 1 ? `Saved ${shot.parts.length} JPEG files.` : 'Saved as JPEG.'
  }))
  $('save-pdf').addEventListener('click', () => busy('Making the PDF…', async () => {
    const pages = []
    for (const part of shot.parts) {
      pages.push({ jpeg: await jpegOf(part), width: part.width, height: part.height, pointWidth: (part.width / shot.scale) * POINTS_PER_PIXEL, pointHeight: (part.height / shot.scale) * POINTS_PER_PIXEL })
    }
    download(await pdfFromJpegs(pages), `${fileBase()}.pdf`)
    return 'Saved as PDF.'
  }))
  $('copy').addEventListener('click', () => busy('Copying…', async () => {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': shot.parts[0].blob })])
    return 'Copied to the clipboard.'
  }))
  $('print').addEventListener('click', () => window.print())
  $('retry').addEventListener('click', async () => {
    try {
      await chrome.tabs.update(targetId, { active: true })
      await wait(400)
    } catch (error) {
      showError(error)
      return
    }
    run()
  })
}

async function run() {
  shot = null
  say('')
  $('error').hidden = true
  $('actions').hidden = true
  showRunning('Getting ready…', 0)
  let target = null
  try {
    target = await chrome.tabs.get(targetId)
    const title = target.title || hostOf(target.url)
    document.title = `Screenshot of ${title}`
    $('title').textContent = title
    assertCapturable(target.url)
    chrome.action.setBadgeBackgroundColor({ tabId: target.id, color: '#c6613f' }).catch(() => undefined)
    const takenAt = new Date()
    const result = mode === 'page' ? await capturePage(target) : mode === 'area' ? await captureArea(target) : await captureVisible(target)
    shot = { ...result, title: target.title, url: target.url, takenAt }
    showShot()
  } catch (error) {
    showError(error)
  } finally {
    if (target) chrome.action.setBadgeText({ tabId: target.id, text: '' }).catch(() => undefined)
    if (me) chrome.tabs.update(me.id, { active: true }).catch(() => undefined)
  }
}

me = await chrome.tabs.getCurrent()
wire()
run()
