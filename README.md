# MySpace

A Chrome extension with tools for the page you are on, one tool for each job. Click its icon to see the tools in tabs, one tab for each site they work on, then click one to open it. When the tabs are wider than the popup, scroll the tab row sideways. Type in the search box to find a tool in every tab, and Enter opens the first match. The pin button adds a tool to the Pinned tab, which comes first and is where MySpace opens once you pin a tool; drag pinned tools into your own order, or move the focused one with Alt+Up and Alt+Down. The gear button opens Settings, where Show in MySpace hides the tools you don't use from the tabs, Pinned and search. A hidden tool still works on pages and in DevTools, and keeps its pin for when you show it again.

| Site | Tool | What it does |
| --- | --- | --- |
| Any site | Ad Blocker | Blocks ads and trackers on every site with the lists Brave uses, downloaded again every day, and removes YouTube's video ads. |
| Any site | Screenshot | Captures the entire page, the visible part or an area you drag, and saves it as PNG, JPEG or PDF. |
| Any site | Color Picker | Picks a color from any page with a magnifier, adjusts it, copies it as HEX, RGB or HSL, and keeps every color you pick. |
| Any site | Export Cookies | Saves a site's cookies as a JSON file that Puppeteer loads, so a script starts signed in. |
| Any site | GraphQL Inspector | Adds a GraphQL tab to Chrome's DevTools with each GraphQL operation a page sends: its query, variables, headers, response, tracing and WebSocket messages, with JSON that folds. |
| Any site | JSON Formatter | Shows any page that is JSON as a tree you can fold, search and copy from, with the raw text one click away. |
| Any site | Video Downloader | Finds the videos, audio and subtitles a page loads and saves them, joining HLS and DASH streams into one MP4 inside Chrome. It saves YouTube videos as MP4, records live streams, and its Record mode saves what a player loads when the video's address is hidden. |
| YouTube | Hide Distractions | Hides YouTube's feeds, Shorts, suggested videos, end screens and other distractions, and can turn autoplay off. |
| GitHub | Collapsible Headings | Collapses the sections of READMEs, Markdown files and wikis. |
| GitHub | Collapsible File List | Collapses a repository's file list so its README shows right away. |

## Install

To run it from this repository:

1. Clone it, open `chrome://extensions` and turn on Developer mode.
2. Click Load unpacked and pick the `src` folder.
3. Pin MySpace from the puzzle icon, so its button stays in the toolbar.

Chrome ties an unpacked extension to its folder, so moving or renaming the folder makes a new extension with empty lists. After a file changes, click the reload button on the MySpace card in `chrome://extensions`. Hide Distractions and the GitHub tools restart by themselves in tabs that are already open; reload the tabs of other sites.

## Any site

### Ad Blocker

Blocks ads and trackers with the lists Brave uses by default:

| List | Blocks | Source |
| --- | --- | --- |
| EasyList | Ads | `easylist.to` |
| uBlock filters | Ads, plus uBlock's quick fixes and unbreak rules | uBlock's `uAssets` on GitHub, with every file it includes |
| EasyPrivacy | Trackers | `easylist.to` |
| uBlock privacy | Trackers | uBlock's `uAssets` on GitHub |

MySpace downloads the lists when it is installed or reloaded and again every day, and **Update now** downloads them at once. It turns them into three things:

- Chrome blocking rules for ad and tracker requests. Chrome lets an extension hold 30,000 of these, so MySpace packs the ad domains of a list into shared rules (about 18,000 rules in all). Filters that need features Chrome's rules do not have, such as redirects or regular expressions, are skipped, and the tool's view says how many.
- Hiding rules for the empty boxes ads leave behind, both the ones for every site and the ones written for a given site.
- uBlock's YouTube rules, which strip the ad data out of YouTube's player, its first page load and the Shorts feed. They run only after you turn on **Allow user scripts** on MySpace's details page in `chrome://extensions`, which the tool's view links to. uBlock's newest YouTube tricks, which rewrite YouTube's own scripts, need uBlock's full script engine and are not run.

If a list cannot be downloaded, MySpace keeps using the last copy it saved and says so in the view. **Block ads** turns everything off at once, and **Block on** the current site lets that site and its subdomains show their ads, for a site that refuses to work with an ad blocker. Either switch reloads the current tab once Chrome has the new rules, so the change shows at once.

### Screenshot

Takes a screenshot of the tab you are on, in one of three ways:

- **Entire page** scrolls down the page and captures all of it. A header that stays on screen shows once at the top, and a bar fixed to the bottom shows once at the end. When a page scrolls inside a box instead of the whole window, like many web apps, it captures the whole box. Alt+Shift+S (⌥⇧S on a Mac) starts it without opening MySpace; change the keys at `chrome://extensions/shortcuts`.
- **Visible part** captures what you see in the tab.
- **Selected area** dims the page so you can drag a box over the part you want. A click without dragging, or Escape, cancels it.

The screenshot opens in a new tab next to the page, with **Save PNG**, **Save JPEG**, **Save PDF**, **Copy** and **Print**. Files are named after the page's title and the time of the capture, and go where Chrome saves your downloads. The PDF holds the screenshot as an image.

A very long page comes out in parts, each up to 16,384 pixels tall: PNG and JPEG save one file per part, the PDF puts each part on its own page, and Copy works only on a screenshot in one part. Entire page stops after 100 screens and says so. Stay on the page until the screenshot opens: switching tabs stops the capture. Chrome doesn't let extensions capture its own pages or the Chrome Web Store.

### Color Picker

**Pick from page**, or Alt+Shift+C (⌥⇧C on a Mac), starts the eyedropper on the tab you are on:

- A magnifier follows the cursor and shows the color under it, in your format, with the element it belongs to (tag, id, classes and size).
- Click to pick that color. **Sample size** sets how many pixels a click averages, from 1 up to a 25 × 25 square.
- Drag over an area to pick its average color.
- The arrow keys move the cursor one pixel (ten with Shift), Enter picks, and Escape cancels.
- **Pick outside the browser** opens Chrome's own eyedropper, which reads any pixel on the screen.

The eyedropper reads the page as it looked when it started, and the page cannot scroll while it is open.

A picked color is copied right away in the format chosen under **Copy as** (HEX, RGB or HSL), unless **Copy when picking** is off. The tool's view shows the color in a square for saturation and brightness and a hue slider, with HEX, RGB and HSL boxes you can type in and copy from. **History** keeps every color you pick or copy, newest first, and **Colors on this page** lists the colors the page's elements use, most used first. Pointing at one of those outlines the elements that use it on the page.

### Export Cookies

Saves the cookies of the site you are on, and of its subdomains, as `<site>-cookies.json`. On `mail.google.com`, for example, it saves every `google.com` cookie, so the file also holds the sign-in cookies of `accounts.google.com`.

The file is a list of cookies with Puppeteer's fields: `name`, `value`, `domain`, `path`, `expires` (left out for cookies that end with the browser session), `httpOnly`, `secure` and `sameSite`. Load it before the script opens the site:

```js
import { readFile } from 'node:fs/promises'

const cookies = JSON.parse(await readFile('google.com-cookies.json', 'utf8'))
await browser.setCookie(...cookies)
```

Older Puppeteer versions take the same list with `page.setCookie(...cookies)`.

The first time you export a site, Chrome asks you to let MySpace read that site's cookies. MySpace never gets cookies of a site you did not allow. To take the access back, open `chrome://extensions`, click **Details** on MySpace and remove the site under **Site access**.

Anyone with the file can sign in to that site as you, so keep it private, like a password.

### GraphQL Inspector

Open DevTools on a page (Option+Command+I on a Mac, Ctrl+Shift+I on Windows) and pick the **GraphQL** tab. It lists each GraphQL operation the page sends once the request finishes, with its type, address, status, size and time. A batched request becomes one row per operation, and persisted queries (sent as a hash), GET requests and file uploads count too. Requests show from the moment DevTools opens, so reload the page to catch the ones it sent while loading.

- The toolbar filters by operation name, or by **Everything** in the request, its headers and its response, with **Regex** and **Invert**. **Preserve log** keeps requests when the page reloads or opens another page, **Newest first** puts the latest on top, and **Clear** empties the list.
- Clicking an operation opens its details, with its tabs, **Copy as cURL** and the close button on one row: **Headers** (the address, method, status, size and time, then both header lists), **Request** (the query, formatted and colored or as sent, its variables, extensions and files), **Response** (the operation's own result, its errors first, with Find and next and previous match), **Raw** (the body as received) and **Tracing** (Apollo resolver timings, a tab that shows only when the server sends them). Esc closes them.
- Every JSON block (the response, variables, extensions and full WebSocket messages) folds like a JSON viewer. Click an arrow or a folded `{…}` to fold or open that part, and a folded part says how many keys or items it holds. Option-click (Alt-click on Windows) folds or opens a part with everything inside it. **Expand all** and **Collapse all** sit above the response, and beside variables and extensions that have nested parts. Clicking a row shows its path at the bottom, such as `data.customers[2].address.city`, with **Copy path** and **Copy value**. The arrow keys move between rows, Left and Right fold and open, and Home and End go to the first and last row. Find counts matches in folded parts too, and opens the parts around the match it shows.
- **WebSocket** lists the page's connections with every message sent and received since DevTools opened, and updates while you watch. It reads them from DevTools' own network log, so it needs no debugger and Chrome shows no "started debugging this browser" bar. **Show full messages** shows each message in full, as JSON that folds when it is JSON, and keeps what you folded as new messages arrive.

The tab follows DevTools' light or dark theme. A request shows once it has finished, not while it is still loading, because seeing requests early would need access to every site's network traffic.

### JSON Formatter

Open any address that returns JSON, like an API endpoint or a `.json` file, and MySpace shows it as a tree instead of one long line of text.

- The tree folds like the GraphQL Inspector's: click an arrow or a folded `{…}`, and folded parts show how many keys or items they hold. Option-click (Alt-click on Windows) folds or opens a whole branch, and **Expand all** and **Collapse all** sit in the toolbar.
- **Find** counts the matches in folded parts too and opens the part around the match it shows. Enter and Shift+Enter step through them.
- Clicking a row shows its path at the bottom, like `data.customers[2].address.city`, with **Copy path** and **Copy value**.
- Web addresses in the data are links that open in a new tab. **Raw** shows the text exactly as it came, and **Copy** copies the formatted JSON, or the original text in Raw.
- Type `json` in that page's console to work with the data.
- Big files stay fast: the tree opens folded after its first 3,000 rows, so a file of several megabytes shows in under a second. Find and Expand all open the rest.
- It formats pages whose type is JSON, including types like `application/ld+json`, and plain-text pages whose text is JSON, such as raw files on GitHub. To format `.json` files you open from your computer, turn on **Allow access to file URLs** on MySpace's details page in `chrome://extensions`.

Its view has one switch, **Format JSON pages**, which turns it off and on in open tabs at once.

### Video Downloader

Finds the videos, audio and subtitles a page loads and saves them as files. HLS (`.m3u8`) and DASH (`.mpd`) streams come in many small pieces, and it joins them into one MP4 inside Chrome, with no website, server or extra app in between.

- The first time, click **Allow** in its view. It reads the network requests pages make to find their videos, so Chrome asks for access to every site. Record mode works without it.
- The MySpace icon shows how many videos the open tab has. The view lists them with a row for each quality, with the length and about how big the file will be, and **Audio only**, which saves an M4A. Plain video, audio and subtitle files download as they are.
- It asks for the pieces with the page's own address, cookies and tokens, so servers that only answer their own player answer MySpace too. Encrypted HLS (AES-128) is decrypted. Pieces download six at a time and retry by themselves.
- **Downloads** shows each file's progress, size and speed with **Cancel**, and **Show in folder** once Chrome has saved it. Downloads keep going when the popup closes.
- A live stream gets **Record** instead. It records from now until you press **Stop and save**, skips a missing piece, and keeps the recording if the stream stops answering.
- **Record mode** is for players that hide their video's address. Press **Start recording**, then play the video from where the file should start: it copies the video data the player loads, at its original quality, and saves an MP4 when the video ends or when you press **Stop and save**. It keeps only the main video and its sound, so an ad that plays first stays out of the file. **Speed** plays the video up to 16 times faster, so a long video records sooner.
- On a YouTube video, **This YouTube video** lists the qualities YouTube sends as MP4, up to 1080p, and **Audio only**. **Save** reloads the video once so YouTube sends H.264 and AAC, plays it from the start at 16 times speed with the sound off, and saves the file by itself when it ends. A live YouTube stream gets **Record** instead.
- Video protected with DRM, like Netflix, Disney+, Prime Video or YouTube's paid movies, can't be saved, and the view says so. WebM streams can't be saved yet, and live DASH streams only with Record mode.

Save only videos you have the right to keep.

## YouTube

### Hide Distractions

Hides the parts of YouTube that pull you into watching more, one switch for each. Changes apply right away, also on YouTube tabs that are already open, and in YouTube players embedded on other sites.

| Group | Switches |
| --- | --- |
| Hide on YouTube's pages | Home feed, Shorts, Explore and Trending, Subscriptions, More from YouTube, Extra search results, Top bar, Notifications |
| Hide on the video page | Sidebar, Suggested videos, Mixes, Playlist, Live chat, Comments, Description, Merch, tickets and offers, Fundraisers |
| Hide in the player | End screen videos, End screen cards, Info cards and watermark |
| Playback | Turn off autoplay |

Every switch starts off, so YouTube looks as usual until you choose what to hide. **Focus preset** turns on Home feed, Shorts, Suggested videos, End screen videos and End screen cards in one click, and leaves your other choices as they are. **Use on YouTube** turns all of it off at once and keeps your choices. Each switch's info icon says exactly what it hides.

The tool finds each part by the names YouTube gives it in its pages. When YouTube rebuilds a page, a part can show again until the tool is updated.

## GitHub

### Collapsible Headings

Works on GitHub READMEs, `.md` file pages and wiki pages.

- Hover a heading to show its icons after the text. The arrow collapses or expands that section.
- A heading with sub-headings also gets a fold icon. It hides the heading's own text and collapses every heading inside it, so you see its list of sub-sections. Click it again to expand everything inside.
- The same icon sits beside GitHub's edit button and does this for the whole file. The first title line always stays, so a collapsed file shows the title and its list of sections.
- Alt+Shift+H (⌥⇧H on a Mac) does the same from the keyboard. Change the keys at `chrome://extensions/shortcuts`.
- Find (⌘F or Ctrl+F) still searches inside collapsed sections and opens the one it lands in. A link to a heading inside a collapsed section opens that section too.
- Collapsed headings stay collapsed until you leave or reload the page. The Markdown file itself never changes.

Its view turns it on or off and sets when the icons show, whether pages open collapsed, the collapse all button and the keyboard shortcut.

### Collapsible File List

Works on a repository's main page and its folder pages.

- An arrow at the end of the file list's top row collapses the list of files and folders, so the README sits right under that row. Click it again to expand the list.
- A collapsed file list stays collapsed on every repository until you expand it.

Its view turns it on or off.

## What it keeps

Everything stays in Chrome's extension storage, and nothing leaves the browser except the files you save. [store/PRIVACY.md](store/PRIVACY.md) is the privacy policy.

- The tool list keeps your pinned tools, their order and the tools you hid in Chrome's sync storage.
- Ad Blocker keeps the last copy of each list and what it built from them on this computer, and its switches in Chrome's sync storage. It downloads the lists from `easylist.to` and GitHub, and sends nothing anywhere.
- Video Downloader keeps the videos it found in each tab, with the request headers it needs to fetch them, and its list of downloads, in Chrome's memory for the session. Closing Chrome clears them, and a tab's list clears when the tab opens another page or closes. It sends a video's requests only to that video's own server, through rules that change only MySpace's own requests and end when Chrome closes, and the files go to Chrome's downloads folder. While it saves a YouTube video, it leaves a mark in that tab's YouTube session so YouTube sends H.264 after the reload, and removes it when the save ends.
- Hide Distractions keeps its switches in Chrome's sync storage, so they follow your Chrome profile to your other computer.
- Color Picker keeps every color you pick or copy, and the color you last used, on this computer, and its settings in Chrome's sync storage. It reads a page only when you start the eyedropper or open its view on that page.
- Export Cookies keeps nothing. It reads a site's cookies only while its view is open on that site, and only for sites you allowed.
- JSON Formatter keeps only its switch, in Chrome's sync storage. It never stores the pages it formats.
- GraphQL Inspector keeps the requests it shows only while DevTools stays open, and its toolbar choices in Chrome's sync storage. It sends nothing anywhere.
- Screenshot keeps nothing. A screenshot lives only in its tab until you save it or close the tab, and the tool reaches only the tab you capture, when you open MySpace or press its shortcut on it.
- The GitHub tools keep their settings, and whether you collapsed the file list, in Chrome's sync storage, so they follow your Chrome profile to your other computer.

## How it is built

The extension is plain JavaScript and CSS in `src/`, with no build step and no dependencies. Puppeteer, the one development dependency, is only for the store scripts.

```text
src/manifest.json          one manifest for every tool
src/background.js          loads each tool's background part
src/devtools.html, src/devtools.js   the one DevTools page Chrome allows; loads each tool's DevTools part
src/icons/                 the extension's icon as PNGs, drawn from store/icon.svg
src/popup/                 the popup: the tool list, and each tool's view inside it
src/shared/ui.css          the look every view uses
src/shared/json-view.js, src/shared/json-view.css   the JSON tree the GraphQL Inspector and the JSON Formatter share; it builds folded parts when they open
src/shared/find.js         Find over the JSON tree and code blocks
src/shared/watch-settings.js   reads a tool's settings on a site's pages, follows their changes, and hands over to a newer copy
src/shared/reinject.js     after MySpace is installed or reloaded, starts the tools that follow settings in tabs already open
src/tools/index.js         the tool list the popup shows
src/tools/<site>/          one folder per site, with the code its tools share
src/tools/<site>/<tool>/   one folder per tool
scripts/                   packaging, store images and the Chrome Web Store scripts
store/                     the store listing, its images and the privacy policy
```

A tool's folder holds:

- `view.html` and `view.js`: its view in the popup. `view.js` exports `open(tab)`, and `close()` when it needs one.
- `icon.svg`: its icon in the tool list, a 24 by 24 Lucide icon drawn in `currentColor`.
- `page.js` and `page.css`: what it runs on its site's pages.
- `background.js`: its part of the background, when it has one.
- `offscreen.html` and `offscreen.js`: a hidden page for long work that must outlive the popup, when it has one. The Video Downloader joins streams there.
- `devtools.js` and `panel.html`, `panel.js`, `panel.css`: its DevTools part and its tab in DevTools, when it has one.

A page script that loads modules into the page, as the JSON Formatter does with its viewer, lists those files and the shared files they import in `web_accessible_resources` in `manifest.json`.

## Add a tool

1. Make `src/tools/<site>/<tool>/` with its `view.html`, `view.js`, `icon.svg` and the files that run on the site.
2. Add it to `src/tools/index.js`: its `id`, `site`, `folder`, `name` and `note`, plus `scripts` for any plain script its view needs first.
3. In `src/manifest.json`, add its page files to its site's content script group, or a new group for a new site. Add the site to `host_permissions` only when the tool injects scripts or fetches there itself, or when its page script uses `watchSettings`, so MySpace can start it in tabs already open after a reload.
4. If it has a background part, add the file to `src/background.js`. If it has a DevTools part, import it in `src/devtools.js`.
5. Run `npm run build`, which checks that every file the manifest and the tool list name exists, then reload MySpace in `chrome://extensions`.

Rules that keep the tools apart:

- Every element id in a view starts with the tool's id (`color-picker-status`), because all views share one page.
- Every storage key and message type starts with the tool's id and a colon (`color-picker:history`, `screenshot:start`).
- Plain scripts on the same site, in the background, or loaded for views share one scope. Keep a tool's code inside a function, as the GitHub page scripts do, or start its top-level names with the tool's name.
- Views use the classes in `src/shared/ui.css`.
- `watchSettings` returns a signal that aborts when a newer copy of the same tool starts on the page, for example after MySpace reloads. A page script stops its observers and timers and removes what it added to the page then, and passes the signal to its page listeners.

## Releasing

| Command | What it does |
| --- | --- |
| `npm run build` | Checks `src/` and packages it as `dist/myspace-<version>.zip` |
| `npm run assets` | Makes the store screenshots, promo tiles and icon in `store/assets/` |
| `npm run cws-listing` | Puts the store text and images in the developer dashboard, as [store/LISTING.md](store/LISTING.md) says |
| `npm run cws-token` | Makes a refresh token for the store's API |

Every push runs CI, which runs `npm run build`. A push to `main` that changes `version` in `src/manifest.json` also tags the release on GitHub with the package, uploads it to the Chrome Web Store and submits it for review. The deploy reads five repository secrets: `CWS_CLIENT_ID` and `CWS_CLIENT_SECRET` (a Desktop app OAuth client in a Google Cloud project with the Chrome Web Store API turned on), `CWS_REFRESH_TOKEN` (from `npm run cws-token`), `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID`. When the deploy says Google refused the store credentials with `invalid_grant`, make a new refresh token with `npm run cws-token` and replace `CWS_REFRESH_TOKEN`.

## License

MIT, see [LICENSE](LICENSE), except one file. `src/tools/any-site/ad-blocker/youtube.js`, which removes YouTube's video ads, is adapted from [uBlock Origin](https://github.com/gorhill/uBlock) and is under the GNU General Public License, version 3 or later, as [its notice](src/tools/any-site/ad-blocker/NOTICE.txt) says. The packaged extension includes that file, so the package as a whole is shared under that license too.
