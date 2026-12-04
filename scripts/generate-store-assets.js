import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import puppeteer from 'puppeteer'
import { stripAlpha, describe } from './png.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = path.join(ROOT, 'src')
const STORE = path.join(ROOT, 'store')
const OUT = path.join(STORE, 'assets')
const ICON = `data:image/svg+xml;base64,${fs.readFileSync(path.join(STORE, 'icon.svg')).toString('base64')}`
const SITE_HOST = 'kilnandleaf.example'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const dataUri = (buffer) => `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`

const COPY = {
  tagline: 'Tools for the page you are on',
  overview: ['Tools for the page you are on', 'Screenshots, colors, cookies, JSON, GraphQL and GitHub, in one popup.'],
  screenshot: ['Screenshot the whole page', 'Save it as PNG, JPEG or PDF, or copy it.'],
  colors: ['Pick any color on a page', 'Adjust it, then copy it as HEX, RGB or HSL.'],
  json: ['Read JSON as a tree', 'Fold, search and copy any JSON page.'],
  graphql: ['See every GraphQL request', 'Each operation with its query, variables and response, in DevTools.'],
}

const SITE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Kiln &amp; Leaf</title>
<style>
  * { box-sizing: border-box; margin: 0; }
  body { font: 16px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d2a2f; background: #f6f1e7; }
  a { color: inherit; text-decoration: none; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 24px 56px; }
  .logo { font: 600 26px ui-serif, Georgia, serif; color: #1f4d3a; }
  nav { display: flex; gap: 34px; font-size: 15px; color: #3c4a4f; }
  .cart { padding: 9px 18px; border-radius: 999px; background: #1f4d3a; color: #f6f1e7; font-size: 14px; font-weight: 600; }
  .hero { display: grid; grid-template-columns: 1.05fr 1fr; gap: 56px; align-items: center; padding: 32px 56px 48px; }
  .eyebrow { font-size: 13px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #c8553d; }
  h1 { margin-top: 14px; font: 500 56px/1.04 ui-serif, Georgia, serif; letter-spacing: -0.02em; }
  .lead { max-width: 470px; margin-top: 18px; font-size: 19px; color: #4c5a5f; }
  .actions { display: flex; gap: 12px; margin-top: 30px; }
  .primary { padding: 13px 26px; border-radius: 999px; background: #c8553d; color: #fff; font-weight: 600; }
  .secondary { padding: 12px 24px; border-radius: 999px; border: 1.5px solid #1d2a2f; font-weight: 600; }
  .art { position: relative; height: 390px; border-radius: 28px; background: linear-gradient(160deg, #ecc15a, #e0a526); overflow: hidden; }
  .sun { position: absolute; right: 44px; top: 40px; width: 104px; height: 104px; border-radius: 50%; background: #f6f1e7; opacity: 0.6; }
  .leaf { position: absolute; left: 50%; bottom: 168px; width: 84px; height: 196px; margin-left: -42px; border-radius: 50% 50% 50% 50% / 64% 64% 36% 36%; transform-origin: 50% 100%; }
  .leaf.a { background: #2e6b50; transform: rotate(-30deg); }
  .leaf.b { background: #1f4d3a; transform: rotate(2deg); height: 222px; }
  .leaf.c { background: #3f7f5f; transform: rotate(32deg); }
  .rim { position: absolute; left: 50%; bottom: 150px; width: 262px; height: 34px; margin-left: -131px; border-radius: 9px; background: #a8432f; }
  .pot { position: absolute; left: 50%; bottom: 0; width: 230px; height: 152px; margin-left: -115px; background: #c8553d; clip-path: polygon(0 0, 100% 0, 86% 100%, 14% 100%); }
  .row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px; padding: 0 56px 56px; }
  .card { padding: 14px; border-radius: 20px; background: #fffaf0; }
  .card .image { height: 150px; border-radius: 14px; }
  .card strong { display: block; margin-top: 12px; font-size: 16px; }
  .card span { font-weight: 700; color: #c8553d; }
</style>
<header>
  <a class="logo">Kiln &amp; Leaf</a>
  <nav><a>Shop</a><a>Plants</a><a>Ceramics</a><a>Care guides</a></nav>
  <a class="cart">Cart (2)</a>
</header>
<section class="hero">
  <div>
    <div class="eyebrow">New this week</div>
    <h1>Handmade pots for slow-growing plants</h1>
    <p class="lead">Glazed in small batches, with a drainage hole and a saucer that fits.</p>
    <div class="actions"><a class="primary">Shop pots</a><a class="secondary">Read the care guide</a></div>
  </div>
  <div class="art"><i class="sun"></i><i class="leaf a"></i><i class="leaf c"></i><i class="leaf b"></i><i class="rim"></i><i class="pot"></i></div>
</section>
<section class="row">
  <div class="card"><div class="image" style="background: radial-gradient(circle at 50% 62%, #c8553d 0 30%, #f3d9c9 31%)"></div><strong>Terracotta pot, small</strong><span>€24</span></div>
  <div class="card"><div class="image" style="background: radial-gradient(circle at 50% 58%, #9bb59a 0 28%, #e3ece0 29%)"></div><strong>Sage mug</strong><span>€18</span></div>
  <div class="card"><div class="image" style="background: radial-gradient(circle at 50% 60%, #1d2a2f 0 26%, #e8e3da 27%)"></div><strong>Speckled bowl</strong><span>€32</span></div>
  <div class="card"><div class="image" style="background: radial-gradient(ellipse 22% 40% at 50% 55%, #2e6b50 0 96%, #dfe9dc 100%)"></div><strong>Fern, 12 cm pot</strong><span>€16</span></div>
</section>
</html>`

const ORDER = {
  id: 1042,
  status: 'shipped',
  placedAt: '2026-11-28T09:14:00Z',
  customer: {
    name: 'Sam Rivera',
    email: 'sam@example.com',
    address: { street: '14 Orchard Lane', city: 'Bristol', country: 'GB' },
  },
  items: [
    { sku: 'POT-TC-S', name: 'Terracotta pot, small', quantity: 2, price: 24 },
    { sku: 'MUG-SAGE', name: 'Sage mug', quantity: 1, price: 18 },
    { sku: 'FERN-12', name: 'Fern, 12 cm pot', quantity: 1, price: 16 },
  ],
  shipping: { carrier: 'Parcel Post', tracking: 'https://example.com/track/PP4821907', cost: 6.5 },
  total: 88.5,
  currency: 'EUR',
}

const HISTORY = ['#c8553d', '#1f4d3a', '#e0a526', '#2e6b50', '#6aa5c9', '#a8432f', '#9bb59a', '#1d2a2f']

const GRAPHQL = [
  {
    operationName: 'Product',
    query: 'query Product($handle: String!) {\n  product(handle: $handle) {\n    id\n    title\n    price { amount currencyCode }\n    variants(first: 3) { nodes { id title available } }\n  }\n}',
    variables: { handle: 'terracotta-pot-small' },
    data: {
      product: {
        id: 'gid://shop/Product/8812',
        title: 'Terracotta pot, small',
        price: { amount: '24.00', currencyCode: 'EUR' },
        variants: {
          nodes: [
            { id: 'gid://shop/Variant/41', title: 'Natural', available: true },
            { id: 'gid://shop/Variant/42', title: 'White glaze', available: true },
            { id: 'gid://shop/Variant/43', title: 'Black glaze', available: false },
          ],
        },
      },
    },
    time: 86,
  },
  {
    operationName: 'Cart',
    query: 'query Cart($id: ID!) {\n  cart(id: $id) {\n    id\n    totalQuantity\n    cost { total { amount currencyCode } }\n  }\n}',
    variables: { id: 'gid://shop/Cart/7f3a' },
    data: { cart: { id: 'gid://shop/Cart/7f3a', totalQuantity: 2, cost: { total: { amount: '48.00', currencyCode: 'EUR' } } } },
    time: 54,
  },
  {
    operationName: 'AddToCart',
    query: 'mutation AddToCart($cartId: ID!, $lines: [CartLineInput!]!) {\n  cartLinesAdd(cartId: $cartId, lines: $lines) {\n    cart { id totalQuantity }\n    userErrors { field message }\n  }\n}',
    variables: { cartId: 'gid://shop/Cart/7f3a', lines: [{ merchandiseId: 'gid://shop/Variant/42', quantity: 1 }] },
    data: { cartLinesAdd: { cart: { id: 'gid://shop/Cart/7f3a', totalQuantity: 3 }, userErrors: [] } },
    time: 132,
  },
  {
    operationName: 'Reviews',
    query: 'query Reviews($productId: ID!, $first: Int!) {\n  reviews(productId: $productId, first: $first) {\n    averageRating\n    nodes { rating title author }\n  }\n}',
    variables: { productId: 'gid://shop/Product/8812', first: 2 },
    data: { reviews: { averageRating: 4.8, nodes: [{ rating: 5, title: 'Perfect for my fern', author: 'Lena' }, { rating: 4, title: 'Lovely glaze', author: 'Omar' }] } },
    time: 71,
  },
  {
    operationName: 'Recommendations',
    query: 'query Recommendations($productId: ID!) {\n  productRecommendations(productId: $productId) { id title }\n}',
    variables: { productId: 'gid://shop/Product/8812' },
    data: { productRecommendations: [{ id: 'gid://shop/Product/8790', title: 'Sage mug' }, { id: 'gid://shop/Product/8833', title: 'Fern, 12 cm pot' }] },
    time: 64,
  },
]

const BASE_CSS = `
  :root {
    --sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    --serif: ui-serif, Georgia, Cambria, "Times New Roman", serif;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { position: relative; font-family: var(--sans); overflow: hidden; }
  body.cream { background: #faf9f5; color: #1f1e1d; }
  body.clay {
    color: #fffdf8;
    background:
      radial-gradient(70% 90% at 28% 0%, rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0) 60%),
      linear-gradient(180deg, #df8160 0%, #ad4b29 100%);
  }
  .scene { display: flex; flex-direction: column; align-items: center; padding-top: 62px; text-align: center; }
  h1 { font-family: var(--serif); font-size: 64px; line-height: 1.08; letter-spacing: -0.02em; font-weight: 500; }
  .sub { margin-top: 14px; font-size: 26px; line-height: 1.35; color: #6b6a64; }
  .lift { box-shadow: 0 0 0 1px rgba(31, 30, 29, 0.11), 0 24px 70px rgba(31, 30, 29, 0.16); }
  .browser { position: absolute; left: 120px; top: 236px; width: 1040px; height: 600px; background: #ffffff; color: #1f1e1d; border-radius: 18px 18px 0 0; overflow: hidden; }
  .bar { display: flex; align-items: center; gap: 18px; height: 54px; padding: 0 22px; background: #f0eee6; border-bottom: 1px solid rgba(31, 30, 29, 0.11); }
  .dots { display: flex; gap: 8px; }
  .dots i { width: 13px; height: 13px; border-radius: 50%; background: rgba(31, 30, 29, 0.18); }
  .address { flex: 1; min-width: 0; height: 34px; display: flex; align-items: center; padding: 0 18px; border-radius: 17px; background: #faf9f5; border: 1px solid rgba(31, 30, 29, 0.11); font-size: 16px; color: #3d3d3a; white-space: nowrap; overflow: hidden; }
  .bar .ext { width: 24px; height: 24px; }
  .shot { display: block; width: 1040px; }
  .popup { position: absolute; top: 284px; right: 130px; width: 396px; border-radius: 14px; overflow: hidden; background: #faf9f5; }
  .popup img { display: block; width: 396px; }
`

function page(width, height, theme, body, extraCss = '') {
  return `<!doctype html><meta charset="utf-8"><style>
    html, body { width: ${width}px; height: ${height}px; }
    ${BASE_CSS}${extraCss}
  </style><body class="${theme}">${body}</body>`
}

const heading = ([title, sub]) => `<div class="scene"><h1>${title}</h1><p class="sub">${sub}</p></div>`

const browser = (address, inner) =>
  `<div class="browser lift"><div class="bar"><span class="dots"><i></i><i></i><i></i></span><span class="address">${address}</span><img class="ext" src="${ICON}" /></div>${inner}</div>`

const withPopup = (copy, shots, popup) =>
  page(1280, 800, 'cream', `${heading(copy)}${browser(SITE_HOST, `<img class="shot" src="${shots.site}" />`)}<div class="popup lift"><img src="${popup}" /></div>`)

const jsonPage = (shots) => page(1280, 800, 'cream', `${heading(COPY.json)}${browser(`${SITE_HOST}/api/orders/1042`, `<img class="shot" src="${shots.json}" />`)}`)

const graphqlPage = (shots) =>
  page(
    1280,
    800,
    'cream',
    `${heading(COPY.graphql)}${browser(
      SITE_HOST,
      `<div class="sliver"><img class="shot" src="${shots.site}" /></div>
      <div class="devtools"><span>Elements</span><span>Console</span><span>Sources</span><span>Network</span><span class="on">GraphQL</span></div>
      <img class="shot" src="${shots.panel}" />`
    )}`,
    `
    .sliver { height: 64px; overflow: hidden; border-bottom: 1px solid rgba(31, 30, 29, 0.14); }
    .devtools { display: flex; gap: 2px; height: 34px; padding: 0 10px; align-items: stretch; background: #f3f3f3; border-bottom: 1px solid #d6d6d6; font-size: 13px; color: #474747; }
    .devtools span { display: flex; align-items: center; padding: 0 12px; }
    .devtools .on { color: #1f1e1d; box-shadow: inset 0 -2px 0 #1a73e8; }
  `
  )

const tileSmall = () =>
  page(
    440,
    280,
    'clay',
    `<div class="tile"><img class="mark" src="${ICON}" /><div><strong>MyTools</strong><span>${COPY.tagline}</span></div></div>`,
    `
    .tile { height: 100%; display: flex; align-items: center; justify-content: center; gap: 22px; padding: 0 28px; }
    .mark { width: 110px; height: 110px; flex: none; filter: drop-shadow(0 12px 24px rgba(92, 41, 20, 0.45)); }
    strong { display: block; font-family: var(--serif); font-size: 52px; line-height: 1; font-weight: 500; letter-spacing: -0.02em; }
    span { display: block; margin-top: 10px; font-size: 19px; line-height: 1.3; color: rgba(255, 253, 248, 0.88); }
  `
  )

const tileMarquee = (shots) =>
  page(
    1400,
    560,
    'clay',
    `<div class="brand"><img class="mark" src="${ICON}" /><strong>MyTools</strong><span>${COPY.tagline}</span></div>
    <div class="popup"><img src="${shots.home}" /></div>`,
    `
    .brand { position: absolute; left: 120px; top: 50%; transform: translateY(-50%); }
    .mark { display: block; width: 150px; height: 150px; filter: drop-shadow(0 16px 30px rgba(92, 41, 20, 0.45)); }
    strong { display: block; margin-top: 30px; font-family: var(--serif); font-size: 108px; line-height: 1; font-weight: 500; letter-spacing: -0.02em; }
    span { display: block; margin-top: 16px; font-size: 36px; color: rgba(255, 253, 248, 0.88); }
    .popup { top: 72px; right: 150px; width: 432px; border-radius: 20px 20px 0 0; box-shadow: 0 30px 80px rgba(92, 41, 20, 0.45); }
    .popup img { width: 432px; }
  `
  )

const storeIcon = () =>
  `<!doctype html><meta charset="utf-8"><style>html, body { margin: 0; width: 128px; height: 128px; background: transparent; } img { position: absolute; left: 16px; top: 16px; width: 96px; height: 96px; }</style><img src="${ICON}" />`

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/api/orders/1042') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(ORDER))
        return
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(SITE)
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function extensionCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytools-assets-'))
  fs.cpSync(SRC, dir, { recursive: true })
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  manifest.host_permissions = [...manifest.host_permissions, 'http://127.0.0.1/*']
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return dir
}

async function popup(capture, base, tool, wait = 900) {
  const view = await capture.newPage()
  await view.setViewport({ width: 360, height: 600, deviceScaleFactor: 2 })
  await view.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await view.evaluateOnNewDocument(() => {
    const query = chrome.tabs.query.bind(chrome.tabs)
    chrome.tabs.query = (info, ...rest) => (info?.active && info?.currentWindow ? query({ url: 'http://127.0.0.1/*' }) : query(info, ...rest))
  })
  await view.goto(`${base}/popup/index.html`, { waitUntil: 'load' })
  await sleep(500)
  if (tool) {
    await view.click(`[data-tool="${tool}"] .home-open`)
    await sleep(wait)
  }
  await view.evaluate(() => document.activeElement?.blur())
  const height = await view.evaluate(() => Math.min(600, Math.ceil(document.body.getBoundingClientRect().height)))
  const buffer = await view.screenshot({ clip: { x: 0, y: 0, width: 360, height } })
  await view.close()
  return buffer
}

async function graphqlPanel(capture, base) {
  const panel = await capture.newPage()
  await panel.setViewport({ width: 1280, height: 552, deviceScaleFactor: 2 })
  await panel.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await panel.evaluateOnNewDocument(() => {
    const listeners = new Set()
    window.mytoolsGraphqlStore = {
      requests: [],
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      clear() {
        this.requests = []
        this.emit()
      },
      emit() {
        for (const listener of listeners) listener()
      },
    }
    chrome.devtools = { network: { getHAR: (callback) => callback({ entries: [] }) }, inspectedWindow: { reload() {} }, panels: { themeName: 'default' } }
  })
  await panel.goto(`${base}/tools/any-site/graphql-inspector/panel.html`, { waitUntil: 'load' })
  await sleep(400)
  await panel.evaluate(async (operations, host) => {
    const { readOperations } = await import('/tools/any-site/graphql-inspector/graphql.js')
    const store = window.mytoolsGraphqlStore
    for (const [index, operation] of operations.entries()) {
      const body = JSON.stringify({ data: operation.data })
      const request = {
        url: `https://${host}/graphql`,
        method: 'POST',
        headers: [
          { name: 'content-type', value: 'application/json' },
          { name: 'accept', value: 'application/graphql-response+json, application/json' },
        ],
        postData: { mimeType: 'application/json', text: JSON.stringify({ operationName: operation.operationName, query: operation.query, variables: operation.variables }) },
      }
      store.requests.push({
        id: index + 1,
        url: request.url,
        method: request.method,
        status: 200,
        statusText: 'OK',
        requestHeaders: request.headers,
        responseHeaders: [{ name: 'content-type', value: 'application/json; charset=utf-8' }],
        postData: request.postData.text,
        size: body.length + 312,
        time: operation.time,
        operations: readOperations(request),
        body,
        bodyState: 'ready',
        bodyError: '',
      })
    }
    store.emit()
  }, GRAPHQL, SITE_HOST)
  await sleep(300)
  await panel.click('#rows tr')
  await sleep(300)
  await panel.evaluate(() => document.querySelector('input[name=tab][value=response]')?.click())
  await sleep(400)
  const buffer = await panel.screenshot()
  await panel.close()
  return buffer
}

async function captureAll() {
  const server = await serve()
  const origin = `http://127.0.0.1:${server.address().port}`
  const extension = extensionCopy()
  const capture = await puppeteer.launch({ headless: true, pipe: true, enableExtensions: [extension] })
  try {
    const worker = await capture.waitForTarget((target) => target.type() === 'service_worker' && target.url().startsWith('chrome-extension://'), { timeout: 20000 })
    const base = `chrome-extension://${new URL(worker.url()).host}`

    const site = (await capture.pages())[0] || (await capture.newPage())
    await site.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 })
    await site.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
    await site.goto(`${origin}/`, { waitUntil: 'load' })
    await sleep(300)
    const shots = { site: await site.screenshot() }

    const seed = await capture.newPage()
    await seed.goto(`${base}/popup/index.html`, { waitUntil: 'load' })
    await seed.evaluate(
      (colors) =>
        chrome.storage.local.set({
          'color-picker:history': colors.map((hex, index) => ({ hex, at: Date.now() - index * 600000 })),
          'color-picker:current': colors[0],
        }),
      HISTORY
    )
    await seed.close()

    shots.home = await popup(capture, base, null)
    shots.screenshot = await popup(capture, base, 'screenshot')
    shots.colors = await popup(capture, base, 'color-picker', 1600)

    const json = await capture.newPage()
    await json.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 })
    await json.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
    await json.goto(`${origin}/api/orders/1042`, { waitUntil: 'load' })
    await sleep(1200)
    shots.json = await json.screenshot()
    await json.close()

    shots.panel = await graphqlPanel(capture, base)
    return Object.fromEntries(Object.entries(shots).map(([name, buffer]) => [name, dataUri(buffer)]))
  } finally {
    await capture.close()
    server.close()
    fs.rmSync(extension, { recursive: true, force: true })
  }
}

const written = []

async function shoot(compose, html, width, height, name, transparent = false) {
  const view = await compose.newPage()
  await view.setViewport({ width, height, deviceScaleFactor: 1 })
  await view.setContent(html, { waitUntil: 'load' })
  await sleep(150)
  const buffer = await view.screenshot({ omitBackground: transparent })
  await view.close()
  const file = path.join(OUT, name)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(file, transparent ? buffer : stripAlpha(buffer))
  written.push({ file, width, height, transparent })
}

const shots = await captureAll()
const compose = await puppeteer.launch({ headless: true })
try {
  await shoot(compose, withPopup(COPY.overview, shots, shots.home), 1280, 800, 'screenshot-1-overview.png')
  await shoot(compose, withPopup(COPY.screenshot, shots, shots.screenshot), 1280, 800, 'screenshot-2-screenshot.png')
  await shoot(compose, withPopup(COPY.colors, shots, shots.colors), 1280, 800, 'screenshot-3-color-picker.png')
  await shoot(compose, jsonPage(shots), 1280, 800, 'screenshot-4-json-formatter.png')
  await shoot(compose, graphqlPage(shots), 1280, 800, 'screenshot-5-graphql-inspector.png')
  await shoot(compose, tileSmall(), 440, 280, 'promo-small-440x280.png')
  await shoot(compose, tileMarquee(shots), 1400, 560, 'promo-marquee-1400x560.png')
  await shoot(compose, storeIcon(), 128, 128, 'store-icon-128.png', true)
} finally {
  await compose.close()
}

const problems = []
for (const { file, width, height, transparent } of written) {
  const info = describe(fs.readFileSync(file))
  if (info.width !== width || info.height !== height) problems.push(`${path.relative(ROOT, file)} is ${info.width}x${info.height}, expected ${width}x${height}`)
  if (!transparent && info.hasAlpha) problems.push(`${path.relative(ROOT, file)} still has an alpha channel`)
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

console.log(`${written.length} files in store/assets, screenshots and tiles are 24-bit PNG with no alpha channel`)
