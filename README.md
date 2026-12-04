# MyTools

A Chrome extension with tools for the page you are on, one tool for each job. Click its icon to see the tools in tabs, one tab for each site they work on, then click one to open it. When the tabs are wider than the popup, scroll the tab row sideways. Type in the search box to find a tool in every tab, and Enter opens the first match. The pin button adds a tool to the Pinned tab, which comes first and is where MyTools opens once you pin a tool; drag pinned tools into your own order, or move the focused one with Alt+Up and Alt+Down. The gear button opens Settings, where Show in MyTools hides the tools you don't use from the tabs, Pinned and search. A hidden tool still works on pages and in DevTools, and keeps its pin for when you show it again.

| Site | Tool | What it does |
| --- | --- | --- |
| Any site | Screenshot | Captures the entire page, the visible part or an area you drag, and saves it as PNG, JPEG or PDF. |
| Any site | Color Picker | Picks a color from any page with a magnifier, adjusts it, copies it as HEX, RGB or HSL, and keeps every color you pick. |
| Any site | Export Cookies | Saves a site's cookies as a JSON file that Puppeteer loads, so a script starts signed in. |
| Any site | GraphQL Inspector | Adds a GraphQL tab to Chrome's DevTools with each GraphQL operation a page sends: its query, variables, headers, response, tracing and WebSocket messages, with JSON that folds. |
| Any site | JSON Formatter | Shows any page that is JSON as a tree you can fold, search and copy from, with the raw text one click away. |
| GitHub | Collapsible Headings | Collapses the sections of READMEs, Markdown files and wikis. |
| GitHub | Collapsible File List | Collapses a repository's file list so its README shows right away. |

## Install

To run it from this repository:

1. Clone it, open `chrome://extensions` and turn on Developer mode.
2. Click Load unpacked and pick the `src` folder.
3. Pin MyTools from the puzzle icon, so its button stays in the toolbar.

Chrome ties an unpacked extension to its folder, so moving or renaming the folder makes a new extension with empty lists. After a file changes, click the reload button on the MyTools card in `chrome://extensions`. The GitHub tools restart by themselves in tabs that are already open; reload the tabs of other sites.

## Any site

### Screenshot

Takes a screenshot of the tab you are on, in one of three ways:

- **Entire page** scrolls down the page and captures all of it. A header that stays on screen shows once at the top, and a bar fixed to the bottom shows once at the end. When a page scrolls inside a box instead of the whole window, like many web apps, it captures the whole box. Alt+Shift+S (⌥⇧S on a Mac) starts it without opening MyTools; change the keys at `chrome://extensions/shortcuts`.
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

The first time you export a site, Chrome asks you to let MyTools read that site's cookies. MyTools never gets cookies of a site you did not allow. To take the access back, open `chrome://extensions`, click **Details** on MyTools and remove the site under **Site access**.

Anyone with the file can sign in to that site as you, so keep it private, like a password.

### GraphQL Inspector

Open DevTools on a page (Option+Command+I on a Mac, Ctrl+Shift+I on Windows) and pick the **GraphQL** tab. It lists each GraphQL operation the page sends once the request finishes, with its type, address, status, size and time. A batched request becomes one row per operation, and persisted queries (sent as a hash), GET requests and file uploads count too. Requests show from the moment DevTools opens, so reload the page to catch the ones it sent while loading.

- The toolbar filters by operation name, or by **Everything** in the request, its headers and its response, with **Regex** and **Invert**. **Preserve log** keeps requests when the page reloads or opens another page, **Newest first** puts the latest on top, and **Clear** empties the list.
- Clicking an operation opens its details, with its tabs, **Copy as cURL** and the close button on one row: **Headers** (the address, method, status, size and time, then both header lists), **Request** (the query, formatted and colored or as sent, its variables, extensions and files), **Response** (the operation's own result, its errors first, with Find and next and previous match), **Raw** (the body as received) and **Tracing** (Apollo resolver timings, a tab that shows only when the server sends them). Esc closes them.
- Every JSON block (the response, variables, extensions and full WebSocket messages) folds like a JSON viewer. Click an arrow or a folded `{…}` to fold or open that part, and a folded part says how many keys or items it holds. Option-click (Alt-click on Windows) folds or opens a part with everything inside it. **Expand all** and **Collapse all** sit above the response, and beside variables and extensions that have nested parts. Clicking a row shows its path at the bottom, such as `data.customers[2].address.city`, with **Copy path** and **Copy value**. The arrow keys move between rows, Left and Right fold and open, and Home and End go to the first and last row. Find counts matches in folded parts too, and opens the parts around the match it shows.
- **WebSocket** lists the page's connections with every message sent and received since DevTools opened, and updates while you watch. It reads them from DevTools' own network log, so it needs no debugger and Chrome shows no "started debugging this browser" bar. **Show full messages** shows each message in full, as JSON that folds when it is JSON, and keeps what you folded as new messages arrive.

The tab follows DevTools' light or dark theme. A request shows once it has finished, not while it is still loading, because seeing requests early would need access to every site's network traffic.

### JSON Formatter

Open any address that returns JSON, like an API endpoint or a `.json` file, and MyTools shows it as a tree instead of one long line of text.

- The tree folds like the GraphQL Inspector's: click an arrow or a folded `{…}`, and folded parts show how many keys or items they hold. Option-click (Alt-click on Windows) folds or opens a whole branch, and **Expand all** and **Collapse all** sit in the toolbar.
- **Find** counts the matches in folded parts too and opens the part around the match it shows. Enter and Shift+Enter step through them.
- Clicking a row shows its path at the bottom, like `data.customers[2].address.city`, with **Copy path** and **Copy value**.
- Web addresses in the data are links that open in a new tab. **Raw** shows the text exactly as it came, and **Copy** copies the formatted JSON, or the original text in Raw.
- Type `json` in that page's console to work with the data.
- Big files stay fast: the tree opens folded after its first 3,000 rows, so a file of several megabytes shows in under a second. Find and Expand all open the rest.
- It formats pages whose type is JSON, including types like `application/ld+json`, and plain-text pages whose text is JSON, such as raw files on GitHub. To format `.json` files you open from your computer, turn on **Allow access to file URLs** on MyTools' details page in `chrome://extensions`.

Its view has one switch, **Format JSON pages**, which turns it off and on in open tabs at once.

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
- Color Picker keeps every color you pick or copy, and the color you last used, on this computer, and its settings in Chrome's sync storage. It reads a page only when you start the eyedropper or open its view on that page.
- Export Cookies keeps nothing. It reads a site's cookies only while its view is open on that site, and only for sites you allowed.
- JSON Formatter keeps only its switch, in Chrome's sync storage. It never stores the pages it formats.
- GraphQL Inspector keeps the requests it shows only while DevTools stays open, and its toolbar choices in Chrome's sync storage. It sends nothing anywhere.
- Screenshot keeps nothing. A screenshot lives only in its tab until you save it or close the tab, and the tool reaches only the tab you capture, when you open MyTools or press its shortcut on it.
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
src/shared/reinject.js     after MyTools is installed or reloaded, starts the tools that follow settings in tabs already open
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
- `devtools.js` and `panel.html`, `panel.js`, `panel.css`: its DevTools part and its tab in DevTools, when it has one.

A page script that loads modules into the page, as the JSON Formatter does with its viewer, lists those files and the shared files they import in `web_accessible_resources` in `manifest.json`.

## Add a tool

1. Make `src/tools/<site>/<tool>/` with its `view.html`, `view.js`, `icon.svg` and the files that run on the site.
2. Add it to `src/tools/index.js`: its `id`, `site`, `folder`, `name` and `note`, plus `scripts` for any plain script its view needs first.
3. In `src/manifest.json`, add its page files to its site's content script group, or a new group for a new site. Add the site to `host_permissions` only when the tool injects scripts or fetches there itself, or when its page script uses `watchSettings`, so MyTools can start it in tabs already open after a reload.
4. If it has a background part, add the file to `src/background.js`. If it has a DevTools part, import it in `src/devtools.js`.
5. Run `npm run build`, which checks that every file the manifest and the tool list name exists, then reload MyTools in `chrome://extensions`.

Rules that keep the tools apart:

- Every element id in a view starts with the tool's id (`color-picker-status`), because all views share one page.
- Every storage key and message type starts with the tool's id and a colon (`color-picker:history`, `screenshot:start`).
- Plain scripts on the same site, in the background, or loaded for views share one scope. Keep a tool's code inside a function, as the GitHub page scripts do, or start its top-level names with the tool's name.
- Views use the classes in `src/shared/ui.css`.
- `watchSettings` returns a signal that aborts when a newer copy of the same tool starts on the page, for example after MyTools reloads. A page script stops its observers and timers and removes what it added to the page then, and passes the signal to its page listeners.

## Releasing

| Command | What it does |
| --- | --- |
| `npm run build` | Checks `src/` and packages it as `dist/mytools-<version>.zip` |
| `npm run assets` | Makes the store screenshots, promo tiles and icon in `store/assets/` |
| `npm run cws-listing` | Puts the store text and images in the developer dashboard, as [store/LISTING.md](store/LISTING.md) says |
| `npm run cws-token` | Makes a refresh token for the store's API |

Every push runs CI, which runs `npm run build`. A push to `main` that changes `version` in `src/manifest.json` also tags the release on GitHub with the package, uploads it to the Chrome Web Store and submits it for review. The deploy reads five repository secrets: `CWS_CLIENT_ID` and `CWS_CLIENT_SECRET` (a Desktop app OAuth client in a Google Cloud project with the Chrome Web Store API turned on), `CWS_REFRESH_TOKEN` (from `npm run cws-token`), `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID`. When the deploy says Google refused the store credentials with `invalid_grant`, make a new refresh token with `npm run cws-token` and replace `CWS_REFRESH_TOKEN`.

## License

MIT, see [LICENSE](LICENSE).
