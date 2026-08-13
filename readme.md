# Gather

**From group chat chaos to one shareable link.**

A mobile-first activity planner for volunteer coordinators of youth and young-adult
groups. One event becomes one link that carries the details, the map, the weather
outlook, the RSVP count, the assignment board, QR check-in, and the post-event
report — built entirely in HTML, CSS and vanilla JavaScript.

> WDD 330 — Web Frontend Development II · Final Project
> Alejandro Rodríguez · BYU-Idaho Pathway

---

## Contents

- [Quick start](#quick-start)
- [API keys](#api-keys)
- [Architecture](#architecture)
- [The four external APIs](#the-four-external-apis)
- [What is stored, and what is not](#what-is-stored-and-what-is-not)
- [Accessibility](#accessibility)
- [Animation](#animation)
- [Scripts](#scripts)
- [Deployment](#deployment)
- [Attribution](#attribution)

---

## Quick start

There is **no build step**. The browser loads the ES modules directly.

```bash
npm install          # ESLint and Prettier only — the app itself has zero dependencies
npm run dev          # serves the project at http://localhost:3000
```

You do need a local HTTP server rather than opening `index.html` from the
filesystem: ES modules and `fetch()` for the language dictionaries are both
blocked over `file://`.

`serve.json` sets `cleanUrls: false`, which matters more than it looks. By
default `serve` rewrites `/event.html` to `/event` **and discards the query
string** — which would silently break opening an event (`?id=`), share links
(`?e=`), check-in and reports, since all four read query parameters. Netlify's
own pretty-URL redirects preserve the query string, so this is a local-only
guard.

To get the keyed APIs working locally as well, use the Netlify CLI instead, which
runs the serverless proxies alongside the static site:

```bash
npm install -g netlify-cli
netlify dev
```

---

## API keys

Anything shipped to a browser is public, so **no key is ever in the client
bundle**. Keyed requests go through a small Netlify function that injects the key
from an environment variable:

| Provider       | Function                       | Environment variable |
| -------------- | ------------------------------ | -------------------- |
| Geoapify       | `netlify/functions/geoapify.js` | `GEOAPIFY_KEY`       |
| OpenWeatherMap | `netlify/functions/weather.js`  | `OPENWEATHER_KEY`    |

Set them once in the Netlify UI (*Site configuration → Environment variables*), or
locally in a `.env` file that `netlify dev` reads. Both providers also support
HTTP-referrer restrictions in their dashboards — worth turning on.

**Locally**, keys live in a standard git-ignored `.env`:

```bash
cp .env.example .env     # then paste your keys in
npm run dev
```

Both consumers read that one file, and you do not have to think about which is
active:

| Command | How the key is used |
| ------- | ------------------- |
| `netlify dev` | `.env` is read natively and injected into the functions as `process.env.*`. The browser never sees a key — same path as production. |
| `npm run dev` | There is no server to inject anything, so `scripts/sync-env.mjs` mirrors `.env` into `js/config/env.js` for the browser fallback. It runs automatically. |

A browser with no build step cannot read a `.env` file — there is no bundler to
inline it and `.env` is not valid JavaScript to import — which is the only
reason the generated file exists. `js/config/env.js` is a build artifact: it is
git-ignored, regenerated on every `npm run dev`, and safe to delete.

The fallback is only attempted after the proxy returns 404, so in production the
request is never made. Without any key at all, the map and forecast degrade to a
designed "unavailable" state and everything else keeps working.

> **Why `.env` is blocked from being served.** There is no build step, so the
> publish directory *is* the project root — a plain `.env` would otherwise be
> readable at `/.env`. Both `serve.json` and `netlify.toml` return 404 for it.

**Nager.Date and QR Server need no key at all**, which is why the holiday warning
and the check-in QR code work out of the box.

---

## Architecture

Gather is a **multi-page application**. Every view is a real HTML document with
its own `<title>`, meta description, canonical URL and Open Graph tags, which
satisfies the SEO requirement far better than hash routing would. All pages share
one ES module graph, loaded with `<script type="module">`.

```
Static HTML shell  →  main.js reads body[data-page]  →  dynamic import of one view
```

The layers, and the one rule each:

```
js/
├── main.js              entry point; boots exactly one view per page
├── config/              constants, API bases, TTLs, key resolution
├── core/
│   ├── Store.js         the ONLY module that touches Web Storage
│   ├── ApiClient.js     the ONLY module that calls fetch()
│   ├── EventBus.js      publish/subscribe — why no view imports another view
│   ├── Repository.js    base class: CRUD over Store, emits change events
│   └── settings.js      preferences + theme (a leaf, so main.js ↔ views cannot cycle)
├── models/              EventModel, Attendee, Assignment, BudgetItem
│                        business rules live here, never inside a template
├── repositories/        the bridge between models and Store, one per collection
├── services/            one module per external integration
│                        a view asks WeatherService.forEvent(event) and gets a clean object
├── views/               one per page, each exporting init() and destroy()
│                        views orchestrate; they never fetch, persist, or compute
├── components/          render functions and small classes returning DOM nodes
└── utils/               dom, dateUtils, validate, format, i18n, a11y, id
```

**Data flows in exactly one direction.** A view calls a repository; the repository
writes through `Store` and publishes on the `EventBus`; subscribed components
re-render from state. Views never mutate each other's DOM and never import each
other. This is what keeps an RSVP change consistent across the capacity bar, the
coverage maths, the dashboard card and the report without a reactive framework.

### Notable hand-written pieces

Each of these is normally one `npm install`. The point of the exercise was to
write them:

| Module                     | What it does                                                             |
| -------------------------- | ------------------------------------------------------------------------ |
| `utils/dateUtils.js`       | Month grid built from `Date` arithmetic; always 42 cells so the calendar never reflows. Parses `YYYY-MM-DD` from its parts, because `new Date('2026-08-06')` is UTC and renders a day early west of Greenwich. |
| `components/Autocomplete.js` | The ARIA combobox-with-listbox pattern: focus stays on the input, selection travels via `aria-activedescendant`, arrows wrap, and each keystroke aborts the previous request. |
| `services/IcsService.js`   | RFC 5545 by hand — CRLF endings, 75-**octet** line folding (measured after UTF-8 encoding, so "Cuscatlán" does not overflow), and escaping for `\ ; , \n`. |
| `core/ApiClient.js`        | `AbortController` timeout, one retry with backoff, a TTL cache that doubles as the offline fallback, and normalized `ApiError` objects so every view renders one consistent failure state. |
| `core/Store.js`            | Namespacing, schema versioning with numbered migrations, `QuotaExceededError` recovery by pruning caches, and an in-memory fallback when storage is blocked in private browsing. |
| `services/ShareService.js` | Base64**URL** encoding of a compacted event into the query string — `+`, `/` and `=` all misbehave in a link that gets auto-linkified by a chat client. |

---

## The four external APIs

Four are integrated — two above the required minimum, and three of the four are
something other than OpenWeatherMap.

| API                         | Endpoints                                          | Powers                                                | Auth   |
| --------------------------- | -------------------------------------------------- | ----------------------------------------------------- | ------ |
| **Geoapify**                | `/v1/geocode/autocomplete`, `/v1/staticmap`         | Venue search-as-you-type, coordinates, static map      | Key    |
| **OpenWeatherMap**          | `/data/2.5/forecast`                                | Five-day forecast, rain-risk badge                     | Key    |
| **Nager.Date**              | `/v3/PublicHolidays/{year}/{code}`, `/v3/AvailableCountries` | Holiday warnings, calendar shading            | None   |
| **QR Server**               | `/v1/create-qr-code/`                               | Check-in QR code                                       | None   |

Geoapify is the anchor: the coordinates it returns are the input to the weather
request, so venue search is what makes the forecast possible at all.

### Where the JSON-to-view-model work is

None of these responses can be rendered directly. Each service normalizes a
different vendor shape into one internal view model:

- **Selecting one item from an array of forty.** OpenWeatherMap returns 40
  three-hour slots across five days. `WeatherService` converts the event's ISO
  start time to a Unix timestamp, scans for the nearest `dt`, and **rejects the
  whole response** when the nearest slot is more than 4.5 hours away rather than
  showing a misleading forecast.
- **Deriving values the API does not return.** Rain risk is computed from `pop`
  *and* the `weather[].id` condition code — a thunderstorm ruins an outdoor
  activity at a probability where drizzle would not.
- **Flattening nested GeoJSON.** Geoapify's ~22 `properties` fields plus nested
  `rank`, `timezone` and `bbox` collapse into the five-field location object
  stored on an event.
- **Cross-referencing two datasets.** The holiday array is filtered to the event's
  date range and joined against the locally stored events array to produce the
  scheduling warning — one API array against one localStorage array.
- **Serializing both ways.** Models convert to and from JSON for storage, and an
  event is Base64URL-encoded into a share link and decoded back into a model on
  the recipient's device.
- **Caching envelopes.** Every response is wrapped as
  `{ payload, fetchedAt, expiresAt }` and re-hydrated on later visits.

---

## What is stored, and what is not

All persistence is client-side. There is no backend database and no user account.

| Key                          | Store   | Shape                                                            |
| ---------------------------- | ------- | ---------------------------------------------------------------- |
| `gather:schema-version`      | local   | Integer, for migrating stored data instead of throwing on it      |
| `gather:events`              | local   | Array of event objects                                            |
| `gather:attendees:<id>`      | local   | Roster per event: name, status, guests, `checkedInAt`             |
| `gather:assignments:<id>`    | local   | Board per event: label, quantity needed, claims                   |
| `gather:budget:<id>`         | local   | Budget lines per event                                            |
| `gather:settings`            | local   | `lang`, `theme`, `country`, `defaultCapacity`, `units`            |
| `gather:cache:<hash>`        | local   | `{ payload, fetchedAt, expiresAt }` — also the offline fallback   |
| `gather:draft`               | session | In-progress builder state, so a refresh does not lose the work    |
| `?e=<base64url>`             | URL     | A compact event payload — how an event reaches another device     |

**Not stored:** no passwords, no email addresses, no phone numbers, no location
tracking. Attendee records hold a display name only. Settings exposes *export all
data as JSON* and *erase everything*, and the About page states plainly that data
never leaves the device except through a link the user chooses to share.

Deleting an event removes its roster, board and budget too, so no orphaned keys
are left consuming the ~5 MB budget.

---

## Accessibility

Built in from day one rather than retrofitted, because the two failure modes that
dynamically generated content causes — content a screen reader never hears, and
focus dumped to `<body>` — cannot be fixed at the end.

- `utils/a11y.js` provides the announcer, focus trap and focus restore used
  everywhere. The announcer clears before writing, because an identical string
  repeated into a live region is often not re-announced.
- One `<h1>` per page, ordered heading hierarchy, semantic landmarks.
- `:focus-visible` only, with a white inner ring so it survives on dark chrome.
  It is never removed.
- Full keyboard operation: the calendar is a composite widget with roving
  tabindex (arrows move within it, Tab enters and leaves once); the combobox
  follows the APG pattern; modals trap focus and restore it on close.
- Labels are always visible above their field, never placeholder-only. Errors are
  linked with `aria-describedby` and announced.
- Every colour pair in `tokens.css` clears WCAG AA. The saturated tones are used
  for fills, bars and borders; their `Deep` counterparts carry any text on a light
  background.
- The capacity bar exposes `aria-valuetext` as a human sentence ("18 of 40
  going"), because "45%" alone tells a screen-reader user nothing useful.

---

## Animation

Eleven distinct animations, catalogued in `css/animations.css`. Two rules govern
all of them:

1. Only `transform` and `opacity` are animated, so the work stays on the
   compositor and does not stutter on a mid-range Android phone.
2. **Every single one** is disabled under `prefers-reduced-motion: reduce`, which
   collapses durations to `0.01ms` and removes transforms.

Exactly one animation loops — the rain badge's two-second breathing pulse. The
card stagger uses a CSS custom property delay rather than JavaScript timers.

---

## Scripts

```bash
npm run dev            # static server on :3000
npm run lint           # ESLint — target is zero errors and zero warnings
npm run lint:fix
npm run format         # Prettier
npm run format:check
```

---

## Deployment

Netlify, continuous deploy from `main`. `netlify.toml` publishes the repository
root, points functions at `netlify/functions`, and routes unmatched paths to
`404.html`. There is nothing to build.

---

## Attribution

- Geocoding and static maps by [Geoapify](https://www.geoapify.com/) — map data
  © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Weather data by [OpenWeatherMap](https://openweathermap.org/)
- Public holiday data by [Nager.Date](https://date.nager.at/)
- QR codes by [QR Server](https://goqr.me/api/)

Typography intends Poppins (display), Inter (body) and IBM Plex Mono (data). The
stacks in `tokens.css` fall back to strong system equivalents; to self-host,
drop subset WOFF2 files into `assets/fonts/` and add the matching `@font-face`
rules with `font-display: swap`.

Icons, the application mark and all other code are original work for this course.

## Licence

MIT.
