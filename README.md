# Fresh Drop

See what's new on the shelves at your H‑E‑B this week. Pick a store and you get
every product in heb.com's **New products** category for that store, with
prices, sales and stock, plus filtering by category, search and sort.

No dependencies, no database, no cookies, no `localStorage`. HEB responses are
cached **in memory only** (30 min fresh, then served stale while refreshing) and
disappear when the process stops. Your chosen store lives in the URL
(`/?store=92`), so links are shareable and bookmarkable.

## Run it

Requires Node 18.17+.

```bash
npm start
```

Then open http://localhost:3000.

To preview the UI with made-up sample data (no network needed):

```bash
npm run demo
```

## Important: run it from a home network

heb.com sits behind Incapsula bot protection, which refuses requests from
cloud and datacenter IPs. On a server or in a CI container you'll get the
"H‑E‑B turned us away" screen. On a normal home connection, plain requests
usually go through. The app doesn't try to get around the protection. If HEB
blocks a request, the app says so.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HEB_NEW_PRODUCTS_PATH` | `/category/shop/new-products/490015` | heb.com category page that lists new products |
| `HEB_MAX_PAGES` | `3` | Category pages fetched per store, in parallel |
| `HEB_TIMEOUT_MS` | `15000` | Upstream request timeout |
| `DEMO` | unset | `1` serves made-up sample data |
| `NODE_USE_ENV_PROXY` | unset | `1` makes Node honour `HTTPS_PROXY` (Node 22.21+/24+) |

If HEB moves the New products category, update `HEB_NEW_PRODUCTS_PATH` to the
new URL path.

## How it works

- `lib/heb.js` fetches the category page with the `CURR_SESSION_STORE=<id>`
  cookie, which is how heb.com picks a store. It then reads the page's
  `__NEXT_DATA__` JSON. The parser looks for anything shaped like a product
  (name, id, image, prices) instead of relying on one exact path, so it holds up
  when HEB reshuffles its layout.
- Store search uses heb.com's store locator endpoint.
- `lib/cache.js` is a small LRU cache with TTL, stale-while-revalidate and
  de-duplication of identical in-flight requests.
- `public/` is a dependency-free front end: skeleton loading, prefetching when
  you hover a store, view transitions, dark mode, keyboard shortcuts (`/` to
  filter, arrow keys in store search) and a responsive grid.

## Tests

```bash
npm test
```

_Not affiliated with H‑E‑B._
