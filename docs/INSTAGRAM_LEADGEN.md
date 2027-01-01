# Instagram Lead Generation + Cold DM — Architecture Guide

A portable subsystem that finds business accounts on Instagram by niche and
location, filters them (notably: **businesses with no website**), enriches and
scores them, writes a personalised DM for each with an LLM, and helps a person
send those DMs by hand.

> **Nothing here sends or reads a message by itself. Keep it that way.** Until
> 1 January 2027 a robot did. That evening it sent one message, and Instagram
> suspended the account it came from. Instagram did not say why, and the account had
> also been used for searches while signed in. See 4.

This document is written to be **self-contained**. An agent dropped into a
different codebase should be able to read this file alone and reimplement or
port the system without reverse-engineering the source.

Everything here has been run against live Instagram. The failure modes
documented are ones that actually happened, not hypotheticals.

---

## 1. What it does, end to end

```
niches × locations
   │
   ▼
[1] QUERY PLANNING          mechanical hashtag combos + LLM-suggested local tags
   │                        "bakery"×"Lagos" → #bakerylagos, #lagosbakery, "bakery Lagos"
   ▼
[2] CANDIDATE COLLECTION    hashtag pages + account search + location pages
   │                        cheap: 1 request per query → ~100s of usernames
   ▼
[3] ENRICHMENT              per-username profile data (followers, bio, link, category)
   │                        expensive: this is the rate-limited step
   ▼
[4] HARD FILTERS            no-website / follower band / activity / business-only
   │                        pure functions, no I/O, cheap rejects before any LLM spend
   ▼
[5] DETERMINISTIC SCORING   0-100 with human-readable reasons
   │
   ▼
[6] LLM QUALIFICATION       "is this actually a fit, and what is the angle?"
   │                        rejects leads the mechanical filters cannot judge
   ▼
[7] LLM DRAFTING            a <400 char DM quoting something real from their bio
   │
   ▼
[8] REVIEW QUEUE            human approves / edits / skips  (default)
   │
   ▼
[9] COMMENT FIRST           the customer leaves a comment, the message waits a day
   │
   ▼
[10] SEND BY HAND           the customer copies, pastes and presses Send; we count
   │                        daily cap + slow start, over all campaigns
   ▼
[11] ANSWERS                the customer says who replied and who said no;
                            a no is permanent
```

The two-phase split at [2]/[3] is the core design decision. Candidate
collection is cheap and broad; enrichment is expensive and rate-limited. Always
dedupe against already-known usernames *before* enriching, or reruns burn the
budget re-fetching leads you already have.

---

## 1b. Where it runs: the customer's own browser

Finding leads was first built as a browser on our server, holding the customer's
cookie. That is now only a testing path (`LEADS_ON_SERVER=true`, and
`test_leadgen.js`). In normal use the browser extension reads Instagram's public
pages in the customer's own Chrome, without their account.

```
Leads page ── start ──► server makes a LeadRun and a code
   │                                   ▲
   └─ code ─► extension window ── "what now?" ── POST /api/leads/robot/step
                    ▲                  │
                    └──── one step ────┘   get, wait, done
```

- **The server decides, the extension obeys.** `services/leadRobot.service.js`
  holds the filters and limits. The extension (`browser-extension/leads/`) does one
  step and reports what it saw. It has no step that clicks, types or opens a chat.
- **Every step has a number**, and an answer counts once.
- **No page fallback.** Three empty answers or one 429 end the run. See 3.2.
- **A warning on the screen ends the run**, also though the account is not used:
  an identity check or a suspension means everything stops.

## 2. File map

| Concern | File |
|---|---|
| Instagram JSON API + DOM fallback | `backend/automation/platforms/instagram/igApi.js` |
| Discovery workflow | `backend/automation/platforms/instagram/workflows/discoverLeads.js` |
| Selectors | `backend/automation/platforms/instagram/selectors.js` |
| Filters + scoring (pure) | `backend/src/services/leadScoring.service.js` |
| Pipeline orchestration | `backend/src/services/leadGen.service.js` |
| **Lead robot, steps** | `backend/src/services/leadRobot.service.js`, `models/LeadRun.js` |
| **Lead robot, hands** | `browser-extension/leads.js`, `browser-extension/leads/instagram.js` |
| **Messages by hand** | `backend/src/services/leadMessages.service.js`, `frontend/components/leads/send-by-hand.tsx` |
| **Comment first** | `backend/src/services/leadFirstComment.service.js`, `frontend/components/leads/comment-first.tsx` |
| **Anti-flagging guard** | `backend/src/services/accountHealth.service.js` |
| LLM prompts | `backend/src/services/deepseek.service.js` (`expandLeadQueries`, `qualifyLead`, `draftLeadDm`) |
| Models | `backend/src/models/Lead.js`, `LeadCampaign.js`, `PlatformAccount.js` |
| Jobs | `backend/src/jobs/agenda.js` |
| API | `backend/src/controllers/lead.controller.js`, `routes/lead.routes.js` |
| UI | `frontend/app/leads/page.tsx`, `frontend/components/leads/*` |
| Staged test harness | `backend/test_leadgen.js` |

**Minimum viable port.** To lift just the Instagram mechanics into another
project, you need three files and nothing else:
`igApi.js`, `discoverLeads.js`, `leadScoring.service.js`.
They depend only on a Playwright `page` and a couple of sleep/random helpers.

---

## 3. Data acquisition: what works and what does not

### 3.1 Prefer the web JSON API, but expect it to throttle

> **Closed on 1 January 2027.** Every address in the table below answers 404, the
> same as an address that never existed, signed in and signed out. Nothing may
> depend on them. What we use now:
>
> - **Finding leads and posts to comment on:** the public pages `/popular/<topic>/`
>   (12 posts) and `/p/<code>/` (one post, and the 12 latest of the same account).
>   The posts are JSON inside `<script type="application/json">`. They are fetched
>   with `credentials: "omit"`, so no account is involved and none can be flagged.
>   See `browser-extension/readers/instagram-public.js`.
> - **Not in there:** followers, bio, website, business flag. Such leads have
>   `enrichedVia: 'post'` and those filters are skipped, never failed.
> - **Dates:** the code of a post holds its time (`postedAt`).
> - **Topics with a town** ("bakery lagos") are mostly empty. Google Maps is for that.
>
> `backend/test_leadgen.js` stages 1 to 6 still use the closed addresses.

Instagram's own web app calls these endpoints. Calling them from inside a
logged-in page sends the session cookie automatically and returns exact numbers
rather than the abbreviated `"1.2K"` the DOM renders.

| Purpose | Endpoint |
|---|---|
| Profile | `/api/v1/users/web_profile_info/?username=X` |
| Hashtag media | `/api/v1/tags/web_info/?tag_name=X` |
| Account/place search | `/api/v1/web/search/topsearch/?context=blended&query=X` |
| Location media | `/api/v1/locations/web_info/?location_id=X` |

Required header: `x-ig-app-id: 936619743392459` (the public web app id), with
`credentials: 'include'`. Use an **absolute** URL — a relative path throws if
the page is still `about:blank`.

> **Observed:** `web_profile_info` is by far the most aggressively throttled.
> It returns **HTTP 429 with a ~21KB HTML page** (not JSON) once you exceed its
> limit. The HTML is still marked `logged-in`, so a 429 here does **not** mean
> the session is dead.

`topsearch` user objects do **not** include follower counts, so search cannot
substitute for profile enrichment.

### 3.2 The DOM fallback, and its trap

When the profile API throttles, scrape the profile page instead. The reliable
target is the **`og:description` meta tag**, which Meta maintains for link
previews and therefore changes far less often than obfuscated class names:

```
"559 Followers, 110 Following, 75 Posts - See Instagram photos and videos from BAKERY IN IPAJA, LAGOS (@feedritebakery)"
```

`og:title` gives the display name; the `<header>` innerText gives bio, category
and address; header anchors give the external link (unwrap
`l.instagram.com/?u=<encoded>`).

> **The trap.** The DOM fallback loads a *full page* per lead — roughly 10x the
> traffic of the XHR it replaces. Falling back indefinitely converts an API
> rate limit into a page-load storm, which is a **stronger** spam signal than
> the throttle you were routing around. This mistake contributed to an account
> being checkpointed during development.
>
> Always cap it (`maxDomFallbacksPerRun`, default 10) and end the run when the
> cap is hit.

### 3.3 Unknown is not false

DOM enrichment cannot determine `isBusinessAccount` and has no post date. Early
versions treated missing data as a failed filter, which silently rejected
*every* fallback-enriched lead and emptied the funnel whenever the API
throttled. Filters must skip a check they cannot evaluate:

```js
// activity check only when the date is actually known
if (f.activeWithinDays > 0 && profile.lastPostAt) { ... }
// business-account check only when the API answered
if (f.requireBusinessAccount && profile.enrichedVia !== 'dom' && !profile.isBusinessAccount) { ... }
```

Leads record `enrichedVia: 'api' | 'dom'` so data provenance is visible.

---

## 4. Messages

### 4.1 By hand (`leadMessages.service.js`)

The customer sends every message. PostFlow picks the people, copies the words, opens
the chat and keeps count.

- **Who:** approved, ready by `readyFilter` (see 4.2), best score first, and never
  more people than may still be written to today.
- **"Copied" counts as sent**, because we cannot see Instagram. Counting too early
  costs nothing. Not counting could write to somebody twice. "I did not send it"
  takes it back for 24 hours.
- **The chat opens with `https://ig.me/m/<username>`**, Instagram's own short link.
  Many profiles have no Message button, so there is also a link to their page.
- **The limits are for the Instagram account** (`dmAllowance` in
  `accountHealth.service.js`): 5, 8, 12, 16, then 20 a day, over all campaigns and
  users, and only days with a message count as practice. People who write to many
  strangers by hand get restricted too.
- **Answers come from the customer.** "They replied" ends the follow-ups. "They said
  no" is permanent and counts for every campaign.
- **Follow-ups** are drafted by `prepare-followups` and go through the same list, with
  the advice to look in the chat first.

There is no endpoint, job or extension step that writes or reads a message. Two tests
in `leadRobot.test.js` and one in `agenda.test.js` fail when somebody adds one.

### 4.2 A comment the day before (`leadFirstComment.service.js`)

The first real message from PostFlow was delivered, and Instagram put it in the
recipient's spam folder. So a first message now waits until the customer has left
a comment under one of that person's posts, the day before.

- PostFlow picks as many people as may be messaged tomorrow, approved ones first,
  and writes the words. **The customer posts the comment.** No program ever does.
- "Copied" counts as commented, because we cannot see Instagram. "I did not post
  it" takes it back. It shares the limit of 15 comments a day.
- `readyFilter` decides who may get a message. Every query that looks for somebody
  to write to has to use it. Follow-ups pass: those people know us already.
- Off with `messageSettings.commentFirst: false`, or for one person with "Message
  without a comment".
- Leads found before this only have the words of their post, not its address.

Whether it keeps messages out of the spam folder is not proven. Compare reply rates.

## 5. Anti-flagging — the part that matters most

An account **was checkpointed** during development. The cause was cumulative:

- ~15 browser sessions in one hour
- profile fetches until a 429, then *escalating* to heavier page loads
- repeated DM compose attempts
- a cold DM from an account whose inbox had **zero** prior threads

Any one is survivable. Together they are unmistakable.

### 5.1 Budgets (`accountHealth.service.js`)

| Limit | Value | Why |
|---|---|---|
| Browser sessions / hour | 4 | a person does not start 15 browsing sessions an hour |
| Profile views / hour | 25 | below the level that tripped the 429 |
| Profile views / sitting | 75 | the extension only. Nobody looks at new shops all day |
| Min gap between sessions | 8 min | prevents tight retry loops |
| Profiles per run | 18 | one run can never exhaust the hourly budget |
| DOM fallbacks per run | 10 | stops the page-load storm described in §3.2 |
| Consecutive failures | 3 | trips a 6h circuit breaker |

DM caps live separately in `OUTREACH.dm`: warmup `[5, 8, 12, 16]`
over the first days, hard ceiling 20/day.

### 5.2 Account health states

`PlatformAccount.health` — distinct from `isActive`, which is the user's own toggle:

- `active` — usable
- `checkpointed` — Instagram demands identity verification. **Halt entirely.**
  Only a human can clear it, and continuing turns a soft flag into a hard one.
- `rate_limited` — soft throttle, pause until `cooldownUntil` (45 min)
- `disabled` — cookie dead, needs reconnecting

### 5.3 Detect checkpoints, do not mistake them for expired cookies

They look alike (neither reaches the feed) but the remedies are opposite. Check
for this **before** the login/feed race:

```js
/confirm that it'?s you|We need to confirm|suspended your account|challenge_required/i
  .test(document.body.innerText)
|| location.pathname.includes('/challenge')
```

Reporting a checkpoint as "refresh your cookie" sends the user to do something
that cannot help, while jobs keep retrying into a wall.

### 5.4 Rules of thumb

1. **Back off, never escalate.** A throttle means reduce traffic. Answering it
   with a heavier scraping strategy is how you get checkpointed.
2. **Warm the account first.** A brand-new account with an empty inbox sending
   a cold DM is the strongest single spam signal. Browse, follow, like for a
   few days first.
3. **Count sessions before opening them**, so a crash still consumes budget and
   cannot be retried in a loop.
4. **One session, many leads** — not one session per lead.
5. **Never automate the checkpoint screen.** Only the human clears it.

---

## 6. LLM layer

Three calls, all returning strict JSON (tolerate markdown fences when parsing):

- **`expandLeadQueries({niches, locations})`** → local hashtags real businesses
  use. Cache on the campaign; reruns should cost nothing.
- **`qualifyLead({lead, offer, icp})`** → `{fit, angle, reasoning}` where fit is
  `strong|moderate|weak|unqualified`. This earns its place: it correctly
  rejected a lead that passed every mechanical filter because the bio revealed
  a *supplier of baking materials*, not a bakery.
- **`draftLeadDm({lead, offer, brandVoice, angle})`** → `{message, hook}`.

Prompt constraints that matter for reply rates: under 400 characters, open with
something concrete from *their* profile, no links (Instagram suppresses DMs
with links from strangers), one low-friction question, never invent proof.

Real output from a live scraped lead:

> "Your menu mentions full breakfast but no website, so customers can't order
> after hours. I build simple sites with online ordering for cafes like yours.
> Open to a quick look at a demo?"

---

## 7. Porting checklist

1. Copy `igApi.js`, `discoverLeads.js`, `selectors.js`,
   `leadScoring.service.js`, `accountHealth.service.js`
2. Provide a Playwright `page` with the `sessionid` cookie injected on
   `.instagram.com` (`sameSite: 'Lax'`, `httpOnly`, `secure`)
3. Provide `sleep`, `randInt`, `pick`, and a logger
4. Point the three LLM functions at your provider (they are provider-agnostic
   prompt + JSON-parse pairs)
5. Port `Lead` and `LeadCampaign` schemas, **keeping the unique index on
   `(user, platform, username)`** — that is the dedupe guarantee
6. Wire `accountHealth` into every entry point **before** any browser opens
7. Adapt `test_leadgen.js` and run the stages in order

## 8. Testing

`test_leadgen.js` runs the real pipeline one layer at a time so a failure names
the broken layer. No stage sends anything.

```
node test_leadgen.js cookie
node test_leadgen.js api --username=X --tag=Y
node test_leadgen.js discover --niche=bakery --location=Lagos --count=3
node test_leadgen.js draft --all
node test_leadgen.js maps --niche=bakery --location="Ikeja Lagos"
```

Run with `BROWSER_HEADLESS=false` to watch. Screenshots land in
`/tmp/leadgen_*.png` on every browser stage.

> **Do not filter the logs.** Piping through `grep -v` to hide timestamps also
> hides the lines that name the failing step.

Respect the budgets while testing. The checkpoint in §5 happened *during testing*,
and so did the suspension in §4. Never test with an account somebody needs.

---

## 9. Legal and ethical

Automated scraping violates Instagram's Terms of Service, and writing to many
strangers can count as spam, also by hand. Accounts can be restricted or banned; the measures here reduce but do not
eliminate that. Use only accounts you own, keep volumes low, honour opt-outs
permanently and across all campaigns, and do not send claims you cannot back.
