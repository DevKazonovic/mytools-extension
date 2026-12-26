const SECOND_LEVEL = new Set(['ac', 'co', 'com', 'edu', 'gob', 'gouv', 'gov', 'ltd', 'mil', 'ne', 'net', 'nic', 'or', 'org', 'plc'])
const SAME_SITE = { no_restriction: 'None', lax: 'Lax', strict: 'Strict' }
const number = new Intl.NumberFormat('en-US')
const $ = (id) => document.getElementById(`export-cookies-${id}`)
let site = null
let granted = false
let wired = false

function siteOf(url) {
  let parsed
  try {
    parsed = new URL(url ?? '')
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null
  const host = parsed.hostname
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return { name: host, pattern: `*://${host}/*` }
  const labels = host.split('.')
  const take = labels.length > 2 && labels.at(-1).length === 2 && SECOND_LEVEL.has(labels.at(-2)) ? 3 : 2
  const name = labels.slice(-take).join('.')
  return { name, pattern: `*://*.${name}/*` }
}

function toPuppeteer(cookie) {
  const entry = { name: cookie.name, value: cookie.value, domain: cookie.domain, path: cookie.path }
  if (!cookie.session && cookie.expirationDate) entry.expires = cookie.expirationDate
  entry.httpOnly = cookie.httpOnly
  entry.secure = cookie.secure
  if (SAME_SITE[cookie.sameSite]) entry.sameSite = SAME_SITE[cookie.sameSite]
  return entry
}

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function saved(message) {
  $('saved').textContent = message
  $('saved').className = message ? 'note success' : 'note'
  $('saved').hidden = !message
}

const cookiesOf = () => chrome.cookies.getAll({ domain: site.name })
const count = (amount) => `${number.format(amount)} ${amount === 1 ? 'cookie' : 'cookies'}`

async function render() {
  $('loading').hidden = false
  $('summary').hidden = true
  try {
    granted = await chrome.permissions.contains({ origins: [site.pattern] })
    $('access').hidden = granted
    $('access').textContent = `The first time, Chrome asks you to let MySpace read the cookies of ${site.name}.`
    if (granted) {
      const cookies = await cookiesOf()
      $('count').textContent = cookies.length ? `${count(cookies.length)} for ${site.name}` : `No cookies for ${site.name} yet.`
      $('download').disabled = cookies.length === 0
      $('download').textContent = 'Download JSON'
    } else {
      $('count').textContent = site.name
      $('download').disabled = false
      $('download').textContent = 'Allow and download'
    }
    $('summary').hidden = false
  } catch (error) {
    report(`MySpace could not read the cookies: ${error.message}`)
  } finally {
    $('loading').hidden = true
  }
}

async function save() {
  const cookies = await cookiesOf()
  if (!cookies.length) return render()
  const name = `${site.name}-cookies.json`
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(cookies.map(toPuppeteer), null, 2)}\n`], { type: 'application/json' }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  saved(`Saved ${count(cookies.length)} to ${name}.`)
  await render()
}

function download() {
  report('')
  saved('')
  const asking = granted ? Promise.resolve(true) : chrome.permissions.request({ origins: [site.pattern] })
  asking
    .then((allowed) => {
      if (allowed) return save()
      report(`MySpace needs your OK to read the cookies of ${site.name}. Click again and choose Allow.`)
    })
    .catch((error) => report(`MySpace could not export the cookies: ${error.message}`))
}

export async function open(tab) {
  if (!wired) {
    wired = true
    $('download').addEventListener('click', download)
  }
  report('')
  saved('')
  site = siteOf(tab?.url)
  $('blocked').hidden = Boolean(site)
  $('main').hidden = !site
  if (!site) return
  $('intro').textContent = `Saves the cookies of ${site.name} and its subdomains as a JSON file that Puppeteer’s setCookie loads as it is.`
  $('warning').textContent = `Anyone with this file can sign in to ${site.name} as you. Keep it private, like a password.`
  await render()
}
