const adBlockerSettings = {
  key: 'ad-blocker:settings',
  defaults: {
    enabled: true,
    paused: [],
  },
}

const adBlockerLists = [
  {
    id: 'easylist',
    title: 'EasyList',
    note: 'Ads',
    sources: ['https://easylist.to/easylist/easylist.txt'],
    trusted: false,
  },
  {
    id: 'ublock',
    title: 'uBlock filters',
    note: 'Ads, with uBlock’s fixes for sites and YouTube',
    sources: [
      'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt',
      'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt',
      'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/unbreak.txt',
    ],
    trusted: true,
  },
  {
    id: 'easyprivacy',
    title: 'EasyPrivacy',
    note: 'Trackers',
    sources: ['https://easylist.to/easylist/easyprivacy.txt'],
    trusted: false,
  },
  {
    id: 'ublock-privacy',
    title: 'uBlock privacy',
    note: 'Trackers',
    sources: ['https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt'],
    trusted: true,
  },
]

const adBlockerYouTubeHosts = ['www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']
