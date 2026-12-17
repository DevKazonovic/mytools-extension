# Chrome Web Store submission

Everything the developer dashboard needs is in this folder, and `npm run cws-listing` puts it there.

| What | Where |
| --- | --- |
| Name and summary | the package: `name` and `description` in `src/manifest.json` |
| Description, category and images | `listing` in `listing.json`, images in `assets/` |
| Privacy tab answers | `privacy` in `listing.json` |
| Test instructions for reviewers | `testInstructions` in `listing.json`, 500 characters at most |
| Privacy policy | `PRIVACY.md`, linked from the privacy tab |

## Filling the dashboard

`npm run cws-listing` fills the Store listing, Privacy and Test instructions tabs in your own Chrome,
then reloads each tab and checks every value. It saves a draft and never submits.

1. Put `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID` in `.env`, as `.env.example` shows.
2. In Chrome, signed in to the account that owns the item, open `chrome://inspect/#remote-debugging`
   and turn remote debugging on.
3. Run `npm run cws-listing` and click **Allow** when Chrome asks.

Chrome lets no extension run on the dashboard, so the script drives Chrome through its remote
debugging port instead. Turn remote debugging off on the same page when it is done.

## Releasing

Bump `version` in `src/manifest.json` and push to `main`. The deploy workflow uploads the package and
submits the item for review, and the saved draft goes with it.

## Images

- `npm run assets` makes every image. It loads the extension in a throwaway Chrome for Testing,
  captures its real views against a sample page it serves itself, and lays them out.
- Screenshots are 1280x800 and the promo tiles 440x280 and 1400x560, all 24-bit PNG with no alpha
  channel, which the dashboard requires.
- The store icon is 128x128: 96x96 artwork from `icon.svg` with 16 pixels of transparent padding on
  each side, as Google's image guidelines ask.
- Everything goes under **Global assets**. The item is English only, so the localized fields and both
  promo video fields stay empty.

## Data usage

Three boxes are ticked. Google's user data FAQ counts reading data off a page as handling it, even
when it never leaves the device.

- **Website content**: the Screenshot, Color Picker, JSON Formatter and GitHub tools read the page, and
  the Video Downloader saves its videos.
- **Authentication information**: Export Cookies reads a site's cookies, which hold its sign-in, and the
  Video Downloader asks a video's server for it with the headers the page used.
- **User activity**: the GraphQL Inspector reads the page's network requests while DevTools is open, and
  the Video Downloader reads them to find videos.

Nothing it reads is sent to the developer or to a third party, so no other category applies.
