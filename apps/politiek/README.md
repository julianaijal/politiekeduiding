# apps/politiek

Statische webapp (Astro) die publieke politieke data uit meerdere bronnen
**verzamelt, vergelijkt en verrijkt**. Zie
[`../docs/mission.md`](../../docs/mission.md) voor de volledige missie. De
eerste laag is Tweede Kamer moties plus Staatsblad-wetten via KOOP.
Cross-source context (CBS, Open Raadsinformatie, Rechtspraak) staat in
Phase 3 van [`../docs/roadmap.md`](../../docs/roadmap.md). Gedeployd naar
Cloudflare Pages als https://politiekeduiding.nl.

## Stack

| Laag | Technologie |
|------|-------------|
| Framework | [Astro](https://astro.build) 7.5, statische rendering, file-based routing |
| Search | [Pagefind](https://pagefind.app) 1.6 met facets op pagetype, uitslag, jaar en fractie |
| Hosting | [Cloudflare Pages](https://pages.cloudflare.com) |
| Near-real-time | Cloudflare Worker + D1 + Queues (`workers/ingest/`) |
| Data-bronnen | TK OData, Kiesraad, KOOP SRU Staatsblad |
| UI- en a11y-check | [Puppeteer](https://pptr.dev) 22, axe-core 4 |
| PDF | pdfjs-dist 6 voor document-extractie |
| Runtime | Node 22.24.0 (pin via `.nvmrc`), JavaScript modules plus TypeScript in `workers/ingest/` |

## Pagina's

- `/` — homepage met hero, stat-grid en "krapste stemming".
- `/overzicht/` — filter, sorteren, detaildialog, plus drie
  uitslag-landings onder `/overzicht/<uitslag>/`.
- `/actueel/` — dagelijkse groepering van meest recent gewijzigde moties.
- `/zoeken/` — Pagefind met facets en exact-match voor motie-nummer.
- `/moties/<nummer>/` — detailpagina met velden, document, fractie-uitslag
  en cross-refs (debat, dossier, wet, kabinetsadvies).
- `/dossier/<slug>/` en `/dossier/` index.
- `/debat/<slug>/` en `/fractie/<slug>/`.
- `/wet/<stb-id>/` — Staatsblad-wet gekoppeld aan zijn Kamerstukdossier.
- `/verkiezing/2025/`, `/kabinetsadvies/`, `/uitslag/krap/`.
- `/methodologie/` — de telregels achter de site.
- `/privacy/`.

## Lokaal draaien

Vanuit de repo-root (AGENTS.md §Commands and environment: er is geen root
`package.json`, elke call wordt met `--prefix apps/politiek` of na `cd`
gedaan):

```sh
npm --prefix apps/politiek install
npm --prefix apps/politiek run dev
```

Builden:

```sh
npm --prefix apps/politiek run build
```

Uitvoer in `apps/politiek/dist/`. Node 22.23.4 of hoger (project pint
`22.24.0` via `.nvmrc`).

## Data

De site leest twee snapshots plus een wet-koppeling:

- `src/data/recent-moties.json` — 3.000 meest recente moties met direct
  besluit en fractie-uitslag. Gevoed door `npm run data:fetch`.
- `src/data/recent-changes.json` — meest recent gewijzigde moties voor
  `/actueel/`. Gevoed door `npm run data:fetch:changes`.
- `src/data/wet-koppeling.json` — KOOP-Staatsblad-mapping naar
  Kamerstukdossiers. Gevoed door de wet-scripts onder `scripts/`.

Beide motie-snapshots hebben een `.manifest.json` met datum, bron,
tellingen en een sha256. `check:data` en `check:recent-changes` falen
als die niet meer kloppen.

<!-- counts:start -->
<!-- Automatisch bijgewerkt door scripts/update-data-counts.mjs. Niet handmatig bewerken. -->
- Snapshot: 3.000 moties (van 67.170 in de bron)
- Stemmingen: 2629 moties met één direct stemmingbesluit, 371 zonder
- Fractieregels: 44.693 (17 fracties per besluit, 150 zetels)
- Snapshot-datum: 2 januari 2027
<!-- counts:end -->

## Near-real-time pad (phase 2)

Een Cloudflare Worker in `workers/ingest/` pollt elke 5 minuten de OData
en schrijft naar D1. Sinds 25-12-2026 op production. Backt het
near-real-time pad voor `/actueel/`, de dagelijkse snapshot blijft
fallback. Zie `workers/ingest/README.md` en
`docs/phase2-cloudflare-ingest.md`.

## Controles

```sh
npm run check:data           # snapshot + manifest + sha256
npm run check:recent-changes # idem voor recent-changes.json
npm run check:ui             # search, filters en dialog in Puppeteer
npm run check:links          # interne en externe links
npm run check:a11y           # axe op key paginas
npm run check:web-vitals     # LCP/FCP/CLS/TTFB/INP, 5 paginas
npm run check:docs           # invariants, README counts en status.json/md
npm run check:seo            # <title> in [30,60] en description in [120,160]
```

`check:ui`, `check:a11y` en `check:web-vitals` draaien op Chrome of
Chromium. Op macOS valt het default-pad op Google Chrome. Op Linux of
Windows (of een niet-standaard install) via
`CHROME_PATH=... npm --prefix apps/politiek run check:ui`.

`check:docs` schrijft `docs/status.json` en `docs/status.md`
(gegenereerde staat, niet het menselijke beleid) en faalt op drift tussen
de counts in de READMEs en de manifest.

`check:seo` walkt de hele `dist/`-tree en faalt bij iedere pagina wiens
`<title>` buiten [30, 60] valt of `<meta name="description">` buiten
[120, 160]. Binnenkomende content wordt tegen dezelfde band gebouwd via
de helper in `src/lib/seo.mjs`.

`check:deploy` is handmatig en live. Vergelijkt de live site met de
lokale build, draait niet in CI.

Dezelfde scripts draaien in CI: `agent-review` dekt `check:data`,
`check:ui`, `check:links`, `check:a11y`, `check:web-vitals` en
`check:docs` op elke PR die `apps/politiek/**` of `docs/**` raakt.
`site-qa` voegt `npm audit --omit=dev`, pa11y en een live-smoke toe (PR
plus nachtelijk 03:17 UTC). Als `check:*` lokaal groen is, bevestigt CI
dat.

## Secrets

Geen secrets in de repo, logs of commits (AGENTS.md §Human gate and
guards). Tokens leven in GitHub Secrets (scoped, 90 dagen, geen Global
API Key, zie `docs/security.md`). Lokale config staat in
`.claude/settings.local.json` of `.env*`. Die zijn gitignored en blijven
lokaal. Lijkt iets op een secret voor je committen? Stop en raadpleeg
`AGENTS.md`.

## Referentie en legacy prototypes

Referentie (actief):

- OData live-poll (`scripts/odata-live-poll.mjs` +
  `npm run test:odata-live`): phase-1 Node-prototype van het
  near-real-time pad. De Cloudflare Worker in `workers/ingest/` is een
  fresh port hiervan. Blijft staan zodat de Worker tegen het prototype
  te verifiëren is.

Legacy (niet gebruiken voor 2026):

- SyncFeed-client (`scripts/fetch-syncfeed.mjs`,
  `scripts/sync-feed-db.mjs`): read-only en dry-run, de feed eindigt
  rond 2021 of 2022.

Deploy- en DNS-stappen staan in `docs/deploy.md`. Security headers in
`public/_headers` worden door Cloudflare Pages bij de static output
gevoegd.
