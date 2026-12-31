# PostFlow Connect, Chrome extension

Connects X, LinkedIn and Instagram to PostFlow in one click, with no copying and
pasting. It is only needed for features that use a session cookie: posting to X,
Instagram lead messages and comments on other people's posts.

It also puts scheduled posts in the platform's own scheduler (X and LinkedIn), so
the platform sends them by itself, even when the computer and our server are off.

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

### Finding leads and sending approved messages

`leads.js` opens a window on instagram.com and asks the server for one step at a
time. `leads/instagram.js` does that step and reports back. It can only read the
addresses in its `READABLE` list, and it sends nothing about people PostFlow did
not ask for. See `docs/INSTAGRAM_LEADGEN.md`.

### Finding posts to comment on

`reading.js` opens one search page and reads what is shown (`readers/`). It never
clicks or types. The customer pastes the comment.

### Importing a post from X

X shows photos only to people who are signed in, so the server cannot see them.
`readers/x-post.js` opens the one post the customer pasted a link to and reads its
text and the addresses of its photos. The server fetches the files, and only from X.
Real videos cannot be copied this way. The customer adds those by hand.

### Scheduling, and posting to X at once

1. PostFlow asks its server for one post (`POST /api/posts/:id/handover`). From
   then on the post counts as "unclear", and nothing else can send it
2. `scheduling.js` opens the platform in a tab and runs `schedulers/page.js`
   (shared helpers) with `schedulers/x.js` or `schedulers/linkedin.js` (the steps)
3. The last button is only pressed when its label changed after choosing a time.
   Without a time, that same button posts at once
4. The answer is `held`, `posted`, `failed` or `unclear`. After `unclear` the customer is
   asked to look, because guessing could post something twice

Threads and posting at once work on X only. Without a time the check in step 3 is
turned around: the label must still be the one for posting.

When X or LinkedIn changes its page, a run stops with the name of the step it
could not find. The selectors to update are in `schedulers/`.

A cookie is only ever read after Connect is pressed on PostFlow's own site, and
only ever sent to the address in `config.js`. The popup checks whether a cookie
exists, so it can say who is signed in, and shows no values.

## Before deploying

Change the site and API addresses in `config.js` **and** in `manifest.json`
(`content_scripts.matches` and `host_permissions`). Both must be `https`.
Set `NEXT_PUBLIC_EXTENSION_URL` on the website to the Chrome Web Store page.
