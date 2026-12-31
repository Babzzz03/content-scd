# PostFlow Connect, Chrome extension

Connects X, LinkedIn and Instagram to PostFlow in one click, with no copying and
pasting. It is only needed for features that use a session cookie: posting to X,
Instagram lead messages and comments on other people's posts.

## Install (developer mode)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and choose this `browser-extension/` folder
4. Reload PostFlow Settings if it was already open

If version 1 is installed, press the reload arrow on its card instead.

## Use

1. Sign in to the platform in the same Chrome
2. In PostFlow, open Settings and press **Connect with the extension**

## How it works

1. Settings asks the server for a code that lasts 2 minutes and only fits this
   user and platform (`POST /api/platforms/link-code`)
2. `bridge.js` passes the code to `background.js`
3. `background.js` reads the cookie and sends it with the code straight to
   `POST /api/platforms/link`, where it is encrypted
4. The page hears whether it worked and the account name, never the cookie

A cookie is only ever read after Connect is pressed on PostFlow's own site, and
only ever sent to the address in `config.js`. The popup checks whether a cookie
exists, so it can say who is signed in, and shows no values.

## Before deploying

Change the site and API addresses in `config.js` **and** in `manifest.json`
(`content_scripts.matches` and `host_permissions`). Both must be `https`.
Set `NEXT_PUBLIC_EXTENSION_URL` on the website to the Chrome Web Store page.
