# Privacy policy, MyTools

Version 2.1.0

## The short version

MyTools collects nothing. There is no account, no analytics, no tracking, no server of ours and no
remote code. Everything it reads stays in your browser, and the files it makes are saved only on your
computer. The one thing it downloads by itself is the Ad Blocker's lists, once a day.

## What the extension stores

Everything is kept in Chrome's own extension storage. Settings kept in Chrome's sync storage follow
your Chrome profile to your other computers when you are signed in to Chrome. Nothing is ever sent to
the developer.

- **The tool list.** Which tools you pinned, their order, and the tools you hid, in sync storage.
- **Each tool's settings.** The switches of the Ad Blocker, with the sites you turned it off for, and of
  Hide Distractions, the JSON Formatter, the Color Picker and the GitHub tools, the GraphQL Inspector's
  toolbar choices, and whether you collapsed the GitHub file list, in sync storage.
- **The Ad Blocker's lists.** The last copy of each list and the rules made from them, on this computer.
- **The videos found in open tabs.** Their addresses, the page's title and address, and the request
  headers needed to fetch them, which can hold that site's cookies, plus your list of downloads. They stay
  in memory only: a tab's list goes when the tab opens another page or closes, and everything goes when
  Chrome closes.
- **The colors you pick.** The Color Picker keeps every color you pick or copy, and the color you last
  used, on this computer.

## What the extension can see

Each tool reads a page only to do its own job, inside your browser.

- **Ad Blocker** compares the addresses a page loads with its lists, inside Chrome, and reads the page's
  site name to hide the empty boxes ads leave. On YouTube it removes the ad data from what the player
  loads, once you turn on **Allow user scripts**. It keeps no record of the pages you visit.
- **Video Downloader** reads the network requests pages make, to find their videos. It does so on GitHub
  and YouTube, and on every other site only after you click **Allow** in its view. It copies the video a
  player loads only after you start a recording or a YouTube save.
- **Screenshot** reads the tab you capture, when you open MyTools on it or press its shortcut. The
  screenshot lives only in its own tab until you save it or close the tab.
- **Color Picker** reads the page when you start the eyedropper or open its view on that page, to show
  the color under the cursor and the colors the page uses.
- **Export Cookies** reads the cookies of the site you are on, only while its view is open there, and
  only for sites you allowed in Chrome's permission prompt. It writes them to a file you save. It keeps
  no copy. Anyone with that file can sign in to the site as you, so keep it private, like a password.
- **GraphQL Inspector** reads the GraphQL requests and responses of the page you inspect, from
  DevTools' own network log, only while DevTools is open. It keeps them only until DevTools closes.
- **JSON Formatter** reads a page to check whether it is JSON, and if it is, shows it as a tree. It
  never stores the pages it formats.
- **Hide Distractions** changes YouTube pages to hide the parts you choose. It stores nothing from them.
- **The GitHub tools** read the headings and the file list of GitHub pages to add their fold buttons.

## What it connects to

- **The Ad Blocker's lists** come from `easylist.to` and `raw.githubusercontent.com`, once a day and when
  you click **Update now**. Like any download, this shows those sites your IP address. It tells them
  nothing about the pages you visit.
- **A video you save** is downloaded from its own server, with the same request headers the page used, and
  from nowhere else.

## What it does not do

- No collection of personal information, browsing history, location or financial data.
- No transfer of anything it reads to the developer or to any third party.
- No selling or sharing of data, because none is collected.
- No advertising.

## Removing your data

Uninstalling the extension removes everything it stored. To take back access you gave with **Allow**, open
`chrome://extensions`, click **Details** on MyTools and change it under **Site access**.

## Contact

Questions about this policy can be sent to the support address on the Chrome Web Store listing, or
opened as an issue at <https://github.com/DevKazonovic/mytools-extension/issues>.

---

Not affiliated with GitHub, YouTube, Brave, EasyList or uBlock Origin.
