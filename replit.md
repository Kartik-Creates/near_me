# Workspace

## Overview

Tech Events Hub — a full-stack monorepo aggregator for tech events
(hackathons, webinars, workshops). Scrapes multiple platforms (Unstop,
Devpost, Devfolio, Eventbrite stub), normalizes the data, performs
cross-platform deduplication, stores it in PostgreSQL, and serves it
through a REST API consumed by a React frontend. A scheduler refreshes
all sources every 8 hours.

## Artifacts

- `artifacts/events-hub` — React + Vite frontend (web), preview path `/`.
  Pages: Home, Browse (filterable grid), EventDetail, MapView (Leaflet
  + OpenStreetMap), ScrapeControl, AddEvent.
- `artifacts/api-server` — Express 5 API server (`/api`).
  Handles events, stats aggregates, and scrape job orchestration.
- `artifacts/mockup-sandbox` — design mockup sandbox.

## Stack

- **Monorepo**: pnpm workspaces
- **Node.js**: 24
- **TypeScript**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Frontend**: React + Vite + Tailwind + shadcn/ui + framer-motion +
  TanStack Query (via generated hooks)
- **Build**: esbuild (CJS bundle for the API server)

## Geocoding

- `eventsTable` has nullable `latitude` / `longitude` (double precision)
  columns; `geocodeCacheTable` stores per-location results to avoid
  hammering Nominatim.
- `artifacts/api-server/src/lib/geocode.ts` calls
  OpenStreetMap Nominatim with a 1.1s throttle and User-Agent header,
  caches both hits and misses (null result is also cached).
- After every scrape (manual or scheduled), `geocodePendingEvents()`
  picks up to 25 events with a `location` but no coordinates and
  back-fills them. Manually-created events trigger a single geocode in
  the background as well.
- `GET /api/events?withCoords=true` filters to events that have lat/lng,
  used by the map page.
- The map page supports a **Near me** mode: it requests browser
  geolocation, drops a pulsing user marker, draws a radius circle, and
  filters / sorts events client-side via the haversine formula. Radius
  is selectable (10 / 25 / 50 / 100 / 250 / 500 / 1000 km / any). A side
  panel lists the 5 closest events.
- The map clamps to a single world copy (`noWrap`, `maxBounds`,
  `minZoom: 2`, `maxZoom: 18`) so users cannot scroll into infinite
  repeated tiles.
- Markers are rendered through a `leaflet.markercluster` group for
  performance: nearby points collapse into a numbered cluster bubble
  that expands on click / zoom. Popups are HTML strings (not React) so
  they survive being re-mounted by the cluster engine.
- `GET /api/events/nearby?lat&lng&radius&type&limit` runs the
  haversine distance formula in PostgreSQL via a subquery and returns
  events sorted by `distanceKm` ascending. Used as the canonical
  server-side "near me" query (the map currently still does the
  filtering client-side because it already has all geocoded events
  loaded for clustering).

## Scraping

- Each source has its own module under
  `artifacts/api-server/src/scrapers/` and implements the `Scraper`
  interface (`source`, `scrape() => Promise<InsertEvent[]>`).
- `unstopScraper`, `devpostScraper`, and `devfolioScraper` use each
  platform's public JSON listings; `eventbriteScraper` is a placeholder
  until credentials are available.
- `devfolioScraper` calls `POST https://api.devfolio.co/api/search/hackathons`.
  Devfolio's public search endpoint silently ignores all filter
  parameters and currently returns mostly archived (2021-2023) records.
  The pipeline-level stale-event filter (60 days past `endDate`) drops
  these so they never reach the dashboard. Source remains wired so it
  becomes useful as soon as their API exposes live data again.
- After all sources scrape, raw events flow through
  `crossPlatformDedupe` (`artifacts/api-server/src/lib/crossPlatformDedupe.ts`),
  which merges duplicates across sources using Jaccard token similarity
  on titles (≥0.7) combined with a date-overlap window (≤7 days). When
  duplicates collide the more complete record wins.
- The 8-hour scheduler in `artifacts/api-server/src/lib/scheduler.ts`
  drives `runAllScrapers` automatically.
- All scrapers emit raw events that flow through `normalizeEvent()`
  (`artifacts/api-server/src/lib/normalize.ts`) into the unified shape.
- `scraperRunner.ts` upserts events by URL (duplicate prevention) and
  records every run as a row in `scrape_jobs`.
- `scheduler.ts` triggers `runAllScrapers()` every 6 hours, with an
  initial run 30s after server boot. `POST /api/scrape` triggers a
  manual run (optionally scoped to a single source).
- The API server seeds 12 curated example events on first boot so the
  app feels alive even before live scrapes succeed.

## Database

- `events`: id, title, platform, type, url (unique), image, start_date,
  end_date, mode, tags[], organizer, location, prize, description,
  created_at, updated_at.
- `scrape_jobs`: id, source, status (running/success/error),
  events_found, events_upserted, error_message, started_at, finished_at.

## API

All routes mounted under `/api`:

- `GET  /healthz`
- `GET  /events?type&platform&mode&tag&search&limit&offset`
- `POST /events` (manual event creation, body must include `title`,
  valid `https://` `url`, `type`, `mode`)
- `GET  /events/:id`
- `GET  /stats/overview`
- `GET  /stats/trending-tags?limit`
- `GET  /stats/upcoming-deadlines?limit`
- `POST /scrape` (body: `{ source?: string }`)
- `GET  /scrape/jobs?limit`

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks
  and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev)
- `pnpm --filter @workspace/api-server run dev` — run the API server

See the `pnpm-workspace` skill for monorepo structure details.
