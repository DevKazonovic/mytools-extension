# Privacy policy, MyTools

Version 2.0.0

## The short version

MyTools collects nothing. There is no account, no analytics, no tracking, no remote server and no
remote code. Everything it reads stays in your browser, and the files it makes are saved only on your
computer.

## What the extension stores

Everything is kept in Chrome's own extension storage. Settings kept in Chrome's sync storage follow
your Chrome profile to your other computers when you are signed in to Chrome. Nothing is ever sent to
the developer.

- **The tool list.** Which tools you pinned, their order, and the tools you hid, in sync storage.
- **Each tool's settings.** The switches of the JSON Formatter, the Color Picker and the GitHub tools,
  the GraphQL Inspector's toolbar choices, and whether you collapsed the GitHub file list, in sync
  storage.
- **The colors you pick.** The Color Picker keeps every color you pick or copy, and the color you last
  used, on this computer.

## What the extension can see

Each tool reads a page only to do its own job, inside your browser.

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
- **The GitHub tools** read the headings and the file list of GitHub pages to add their fold buttons.

## What it does not do

- No collection of personal information, browsing history, location or financial data.
- No transfer of anything it reads, to the developer or to anyone else.
- No selling or sharing of data, because none is collected.
- No advertising and no third-party services of any kind.

## Removing your data

Uninstalling the extension removes everything it stored. To take back a site's cookie access, open
`chrome://extensions`, click **Details** on MyTools and remove the site under **Site access**.

## Contact

Questions about this policy can be sent to the support address on the Chrome Web Store listing, or
opened as an issue at <https://github.com/DevKazonovic/mytools-extension/issues>.

---

Not affiliated with GitHub, Inc.
