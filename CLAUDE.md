# PostFlow

AI content studio and social automation. Generates posts, schedules them,
publishes via browser automation, and finds sales leads on Instagram and
Google Maps.

## Layout

```
frontend/            Next.js 16 (App Router), React 19, Tailwind v4, shadcn/ui
backend/             Express + MongoDB (Atlas), Agenda jobs, Playwright automation
browser-extension/   Chrome MV3 helper: connects accounts, fills in X and LinkedIn schedulers,
                     finds Instagram leads, reads posts for helped comments
docs/                INSTAGRAM_LEADGEN.md, the lead system architecture guide
```

## Running it

```bash
cd backend  && npm run dev     # :5000, needs backend/.env
cd frontend && npm run dev     # :3000
```

`backend/.env` is gitignored. Copy `backend/.env.example` and fill in Mongo,
JWT secrets, `DEEPSEEK_API_KEY`, `ENCRYPTION_KEY`, Cloudinary, Paystack.

Dev overrides already in `.env.example`: `DISABLE_PLAN_CHECKS`,
`DISABLE_AI_QUOTA`, `DISABLE_AUTO_RETRY`. Plan gating looks broken in dev
because of the first one. It is not.

## Architecture

**Backend** is layered: `routes -> controllers -> services -> models`, with
`automation/` a separate tree driving Playwright. Jobs live in
`src/jobs/agenda.js`. Every response goes through `utils/apiResponse.js` as
`{ success, message, data }`.

**AI** is DeepSeek through the OpenAI SDK (`services/deepseek.service.js`).
Every prompt demands JSON only and bans em dashes; `extractJson` tolerates
markdown fences.

**A marketing strategy** has two halves. `services/strategyCalendar.js` counts
everything exact: dates, posts a week, hours, targets. The AI only writes the
thinking around it (`services/strategy.service.js`), and figures nobody gave it are
sent back once, then cut. Do not let the AI write a date, a pace or a target number.

**Automation** is cookie-based, never a login flow. `BasePlatform` injects the
stored cookie, verifies the session, then runs a platform workflow. Cookies are
AES-encrypted at rest and decrypted only in the service layer.

**The super admin** (`/admin`, `role: 'superadmin'`) manages customers, plans and the
Zernio keys. The role only comes from `npm run make-admin -- <email>` in `backend/`.
Zernio keys live encrypted in `SocialKey`, and `services/socialKeys.service.js` gives
each paying customer a place on one. Always get a client through it, never from
`ZERNIO_API_KEY`: a customer's accounts only exist in the workspace of their own key.
Zernio's limit is per workspace, so a second key of one workspace adds nothing, and
opening several free Zernio accounts to avoid the limit breaks their terms.

**Two lead sources**, both feeding the same `Lead` model:

- *Instagram* (`/leads`): scraped profiles, AI-drafted DMs, human review queue, and
  the customer sends them by hand. Finding runs in the customer's own Chrome, on public
  pages without their account: `services/leadRobot.service.js` decides each step, the
  extension does it. The Playwright search on the server is off unless
  `LEADS_ON_SERVER=true`.
- *Google Maps* (`/google-leads`): scraped listings, no login, no account risk.
  Produces a phone call sheet. Nothing is ever sent automatically.

Read `docs/INSTAGRAM_LEADGEN.md` before touching either. It documents the
endpoints, selectors and failure modes in detail.

## Conventions

- No semicolons. 2-space indent. Arrow functions.
- Section headers use box-drawing comments: `// ─── Name ───`
- Comments explain *why*, especially where the obvious approach is wrong
- Frontend: shadcn/ui components, `cn()` for class merging, Tailwind v4
- User-facing copy avoids em dashes, matching the AI output rules

## Hard-won gotchas

These cost real debugging time. Do not relearn them.

**Fixed sleeps in browser automation are races.** Instagram and Google render
in stages with latency varying by seconds. `sleep(3000)` before checking for an
element passes locally and fails in production. Poll for the element and do the
click inside the predicate. This caused three separate bugs.

**Mongoose does not drop old indexes.** Changing an index in a schema creates
the new one and leaves the old. A stale unique index on `(user, platform,
username)` silently rejected every Google lead after the first, because they
all share `username: ""`. Run `Model.syncIndexes()` and drop stale ones by name.

**Mongoose does not cast ids inside aggregation pipelines.** It casts in
`find()`, so a string id works there and silently matches nothing in `$match`.
Wrap with `new Types.ObjectId(...)`.

**Never blanket-swallow error codes.** A `catch` that ignored duplicate-key
errors as "expected" hid the stale-index bug completely. Log every failure with
its code.

**Unknown is not false.** Scraped data is often missing. Treating a missing bio
or business flag as a failed filter silently emptied the lead funnel whenever
the API throttled. Skip checks you cannot evaluate.

**Back off, never escalate.** When Instagram's profile API returns 429, falling
back to full page loads sends roughly 10x more traffic and gets the account
checkpointed. Reduce volume instead. `services/accountHealth.service.js`
enforces this.

**A checkpoint is not an expired cookie.** They look alike but the remedies are
opposite, and automation must halt entirely on a checkpoint. Health flags must
also be clearable, or a recovered account stays stranded forever.

**Not hearing back is not a failure.** Once a message or post may have gone out,
it counts as sent until a person says otherwise. The handover of scheduled posts saves
"it is going out" before it acts, and a copied message counts as sent, so a crash, a
closed window or a lost answer can never send twice.

**Instagram's data addresses are gone.** On 1 January 2027 every `/api/v1/...` address
we used answered 404. Leads and posts to comment on now come from Instagram's public
pages, read without cookies, so without any account. Our copy of Instagram kept giving
the old answers and every test passed: check the real site before trusting a stand-in.

**Messages to leads are never sent or read by a program.** PostFlow writes, the customer copies,
pastes and presses Send (`services/leadMessages.service.js`). A robot did it until
1 January 2027, when Instagram suspended the account it had just sent one message from.
The customer also says who replied and who said no.

**Comment to DM is the one message that goes out by itself.** Somebody writes a keyword
under the customer's own post and gets one message, over Instagram's official route at
Zernio (`services/commentDm.service.js`). The rules live at Zernio and are read from there,
there is no copy in our database. A suspended customer's rules are paused, and
disconnecting deletes them. Never use this route to write to somebody who did not ask.

**A first message waits for a comment.** The customer comments the day before, or the
message lands in the spam folder of a stranger. Use `readyFilter` of
`leadFirstComment.service.js` in every query for people to message.

**Comments are never posted by a program.** PostFlow finds the posts and writes, the
customer presses the button, on every platform. The old automatic comments ran from our
server with the customer's cookie, and on LinkedIn they came out as a post on the
customer's own page, because that robot could only publish.

**X is only used from the customer's own browser.** X replaced its post window at
the end of 2026, and every `data-testid` went with it. `browser-extension/schedulers/x.js`
knows the new one, checked on the real site. The Playwright robot in
`automation/platforms/x` still looks for the old one and is no longer used.

**"Still loading" is not "none".** Three pages switched Brand Voice off when there
was no brand voice, which is also what a page looks like in its first second. It
never came back on, so everything written there ignored the brand. Derive such a
switch from the data, never store it from an effect.

**Test the extension in Google Chrome itself.** Playwright's own Chromium passed
every upload that failed for customers. In Chrome, Cloudinary answers with
`video/mp4;codecs=avc1`, which X drops without a word, and X also ignores the first
file it is given. Chrome only loads an unpacked extension from a script over
`--remote-debugging-pipe` with `Extensions.loadUnpacked`.

**A library can reject a promise nobody holds.** Cloudinary did so on every
failed upload, next to the error it reports normally, and one bad connection took
the whole server down. See `disable_promises` in `upload.middleware.js`.

**nodemon watches `automation/sessions/`.** Playwright writing its session file
restarted the server mid-job until `nodemon.json` excluded it.

**Do not filter logs while debugging.** Piping through `grep -v` to hide
timestamps also hides the lines naming the failing step. Read the raw log.

## Testing

`backend/test_leadgen.js` runs the real pipeline one layer at a time, so a
failure names the broken layer. No stage sends anything.

```bash
node test_leadgen.js cookie          # is the stored session valid
node test_leadgen.js api             # do Instagram JSON endpoints still work
node test_leadgen.js discover        # full discovery, sends nothing
node test_leadgen.js draft --all     # AI qualification and drafting
node test_leadgen.js maps --niche=bakery --location="Ikeja Lagos"
```

Set `BROWSER_HEADLESS=false` to watch. Screenshots land in `/tmp/leadgen_*.png`.

## Rules that are not negotiable

- Opt-outs are permanent and apply across every campaign
- Never message the same account twice; the unique index on
  `(user, source, externalId)` is the guarantee
- Never automate a checkpoint or CAPTCHA screen; only a human clears those
- Test outreach against an account you own before any stranger
- Scraping and automated messaging violate platform terms. The safeguards
  reduce but do not remove the risk of restriction.
