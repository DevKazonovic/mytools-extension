const OPTIONS = [
  { name: 'homeFeed', section: 'pages', label: 'Home feed', tip: 'Removes the videos YouTube suggests on its home page, so it opens empty and you search for what you came for.' },
  { name: 'shorts', section: 'pages', label: 'Shorts', tip: 'Removes Shorts everywhere: the Shorts link in the menu, Shorts shelves, and Shorts in feeds, search results and next to videos.' },
  { name: 'explore', section: 'pages', label: 'Explore and Trending', tip: 'Removes the Explore section of the menu and its Trending, Shopping and Music links.' },
  { name: 'subscriptions', section: 'pages', label: 'Subscriptions', tip: 'Removes the Subscriptions link and the list of your channels from the menu.' },
  { name: 'moreFromYouTube', section: 'pages', label: 'More from YouTube', tip: 'Removes the menu section that links to YouTube Premium, YouTube Music and YouTube Kids.' },
  { name: 'searchExtras', section: 'pages', label: 'Extra search results', tip: 'Removes the shelves YouTube adds between your search results, such as People also watched and For you.' },
  { name: 'topBar', section: 'pages', label: 'Top bar', tip: 'Removes the bar at the top with the logo, search box and account menu.' },
  { name: 'notifications', section: 'pages', label: 'Notifications', tip: 'Removes the notification bell from the top bar.' },
  { name: 'sidebar', section: 'watch', label: 'Sidebar', tip: 'Removes the whole column next to the video, including the suggested videos, the playlist and the live chat, and centres the video.' },
  { name: 'recommended', section: 'watch', label: 'Suggested videos', tip: 'Removes only the suggested videos next to the video, and keeps the playlist and live chat there.' },
  { name: 'mixes', section: 'watch', label: 'Mixes', tip: 'Removes the endless Mix playlists YouTube makes for you, in feeds and next to videos.' },
  { name: 'playlist', section: 'watch', label: 'Playlist', tip: 'Removes the playlist panel next to a video you play from a playlist.' },
  { name: 'liveChat', section: 'watch', label: 'Live chat', tip: 'Removes the chat next to live streams and premieres.' },
  { name: 'comments', section: 'watch', label: 'Comments', tip: 'Removes the comments under the video and the comments panel.' },
  { name: 'description', section: 'watch', label: 'Description', tip: 'Removes the box with the views, date and description under the video.' },
  { name: 'merch', section: 'watch', label: 'Merch, tickets and offers', tip: 'Removes the shelves that sell the channel’s merch, concert tickets and other offers under the video.' },
  { name: 'fundraisers', section: 'watch', label: 'Fundraisers', tip: 'Removes the donation shelf some videos show under the player.' },
  { name: 'endScreenVideos', section: 'player', label: 'End screen videos', tip: 'Removes the wall of suggested videos that fills the player when a video ends.' },
  { name: 'endScreenCards', section: 'player', label: 'End screen cards', tip: 'Removes the video, channel and link cards that appear over the last seconds of a video.' },
  { name: 'infoCards', section: 'player', label: 'Info cards and watermark', tip: 'Removes the info card teasers and button, and the channel watermark in the corner of the video.' },
  { name: 'autoplayOff', section: 'playback', label: 'Turn off autoplay', tip: 'Turns off YouTube’s autoplay switch whenever it is on, so the next video never starts by itself.' },
]

const PRESET = ['homeFeed', 'shorts', 'recommended', 'endScreenVideos', 'endScreenCards']

const { key, defaults } = hideDistractionsSettings
const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })
const $ = (id) => document.getElementById(`hide-distractions-${id}`)
let saved = defaults
let wired = false

function report(message) {
  $('status').textContent = message
  $('status').hidden = !message
}

function build() {
  const template = $('row').content.firstElementChild
  OPTIONS.forEach((option, index) => {
    const row = template.cloneNode(true)
    const input = row.querySelector('input')
    const label = row.querySelector('label')
    const tip = row.querySelector('.info-tip')
    const button = row.querySelector('.info-button')
    input.id = `hide-distractions-${option.name}`
    input.name = option.name
    label.htmlFor = input.id
    label.textContent = option.label
    tip.id = `hide-distractions-tip-${option.name}`
    tip.textContent = option.tip
    if (index >= OPTIONS.length - 2) tip.classList.add('up')
    button.setAttribute('aria-label', `About ${option.label}`)
    button.setAttribute('aria-describedby', tip.id)
    $('form').querySelector(`[data-section="${option.section}"]`).append(row)
  })
  const labels = PRESET.map((name) => OPTIONS.find((option) => option.name === name).label)
  $('tip-preset').textContent = `Turns on ${listFormat.format(labels)} in one click. Your other choices stay as they are.`
}

function render(settings) {
  saved = settings
  const { elements } = $('form')
  elements.enabled.checked = settings.enabled
  for (const option of OPTIONS) elements[option.name].checked = settings[option.name]
  $('options').disabled = !settings.enabled
  $('preset').disabled = PRESET.every((name) => settings[name])
}

function save(event) {
  const { name, checked } = event.target
  if (name) store({ [name]: checked })
}

async function store(changes) {
  const previous = saved
  render({ ...saved, ...changes })
  try {
    await chrome.storage.sync.set({ [key]: saved })
    report('')
  } catch (error) {
    render(previous)
    report(`MySpace could not save this setting: ${error.message}`)
  }
}

export async function open() {
  if (!wired) {
    wired = true
    build()
    $('form').addEventListener('change', save)
    $('preset').addEventListener('click', () => store(Object.fromEntries(PRESET.map((name) => [name, true]))))
  }
  report('')
  try {
    const stored = await chrome.storage.sync.get(key)
    render({ ...defaults, ...stored[key] })
  } catch (error) {
    for (const element of $('form').elements) element.disabled = true
    report(`MySpace could not load the settings: ${error.message}`)
  } finally {
    $('form').removeAttribute('aria-busy')
  }
}
