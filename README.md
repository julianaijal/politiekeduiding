# duiding.tech

Live op **[politiekeduiding.nl](https://politiekeduiding.nl)**

[![Live](https://img.shields.io/website?url=https%3A%2F%2Fpolitiekeduiding.nl&label=live&logo=cloudflare&logoColor=white)](https://politiekeduiding.nl)
[![agent-review](https://img.shields.io/github/actions/workflow/status/julianaijal/politiekeduiding/agent-review.yml?label=agent-review&logo=githubactions&logoColor=white)](https://github.com/julianaijal/politiekeduiding/actions/workflows/agent-review.yml)
[![site-qa](https://img.shields.io/github/actions/workflow/status/julianaijal/politiekeduiding/site-qa.yml?label=site-qa&logo=githubactions&logoColor=white)](https://github.com/julianaijal/politiekeduiding/actions/workflows/site-qa.yml)
[![post-deploy](https://img.shields.io/github/actions/workflow/status/julianaijal/politiekeduiding/post-deploy-check.yml?label=post-deploy&logo=githubactions&logoColor=white)](https://github.com/julianaijal/politiekeduiding/actions/workflows/post-deploy-check.yml)
![last commit](https://img.shields.io/github/last-commit/julianaijal/politiekeduiding?label=updated)
![Astro 7](https://img.shields.io/badge/Astro-7.5-BC52EE?logo=astro&logoColor=white)
![Pagefind 1](https://img.shields.io/badge/Pagefind-1.6-0f62fe)
![License](https://img.shields.io/badge/code-AGPL--3.0-green)

---

Een betrouwbare nieuwsbron voor Nederlandse politieke besluitvorming, gebouwd
door publieke data uit meerdere bronnen **te verzamelen, te vergelijken en te
verrijken**. De volledige missie staat in [`docs/mission.md`](docs/mission.md).

De eerste laag is de Tweede Kamer. De huidige snapshot bevat 3.000 recente
moties, per motie het directe besluit en de fractie-uitslag met een link naar
de bron. Daarbovenop verrijking vanuit drie bronnen: mandaat-balken uit de
Kiesraad (`/verkiezing/2025/`, `/fractie/<slug>/`), wet-koppeling vanuit KOOP
Staatsblad (`/wet/<stb-id>/`) en cross-refs naar het bijbehorende
Kamerstukdossier. Volledige tekst-zoek via Pagefind, inclusief facets op
pagetype, uitslag, jaar en fractie. De overige cross-source lagen (CBS, Open
Raadsinformatie, Rechtspraak) staan in Phase 3 van
[`docs/roadmap.md`](docs/roadmap.md).

Omgeving voor meerdere onderwerpen, dit project begint politiek. Het denken
over waar het heen gaat staat open in [`docs/roadmap.md`](docs/roadmap.md)
(thinking-in-progress, geen belofte). De actuele, door CI gegenereerde staat
in [`docs/status.md`](docs/status.md).

## Architectuur

**Hoe het werkt:** de site is statisch. Elke nacht verzamelt een
GitHub Action verse data uit drie bronnen (Tweede Kamer OData, Kiesraad,
KOOP Staatsblad), voegt die samen tot één snapshot en bouwt ruim 3.000
pagina's die direct op Cloudflare Pages landen. Daarnaast draait een
near-real-time pad waarin een Cloudflare Worker elke vijf minuten de
Tweede Kamer pollt en nieuwe moties naar D1 schrijft, zodat tussentijds
gewijzigde moties zichtbaar zijn zonder op de nacht-build te wachten.
Een axe-a11y-, SEO- en web-vitals-poort moet groen voor elke deploy.

```mermaid
graph LR
    USER["👤 Bezoeker"]
    SITE["🌐 politiekeduiding.nl<br/>3.393 statische pagina's"]
    DAG["📅 Dagelijkse snapshot<br/>3.000 moties + wetten"]
    LIVE["⚡ Real-time pad<br/>polls elke 5 min"]
    TK["🏛️ Tweede Kamer<br/>OData"]
    KOOP["📜 KOOP Staatsblad"]
    KIES["🗳️ Kiesraad"]

    USER --> SITE
    SITE --> DAG
    SITE --> LIVE
    DAG --> TK
    DAG --> KOOP
    DAG --> KIES
    LIVE --> TK

    style USER fill:#e8f4f8,stroke:#bee5eb
    style SITE fill:#d4edda,stroke:#28a745
    style DAG fill:#fff3cd,stroke:#ffc107
    style LIVE fill:#fff3cd,stroke:#ffc107
    style TK fill:#f8d7da,stroke:#dc3545
    style KOOP fill:#f8d7da,stroke:#dc3545
    style KIES fill:#f8d7da,stroke:#dc3545
```

### Onder de motorkap

```mermaid
graph TB
    subgraph Sources["Data-bronnen"]
        ODATA["TK OData<br/><small>moties, stemmingen, fracties</small>"]
        KOOP2["KOOP SRU<br/><small>Staatsblad-wetten</small>"]
        KIES2["Kiesraad<br/><small>zetelverdeling 2025</small>"]
    end

    subgraph Build["Snapshot-pad (dagelijks)"]
        DR["data-refresh<br/><small>04:17 UTC</small>"]
        JSON["src/data/*.json<br/><small>recent-moties, wet-koppeling, verkiezing</small>"]
        ASTRO["astro build + Pagefind"]
        HTML["3.393 HTML pages<br/><small>incl. facets en sitemap</small>"]
    end

    subgraph Worker["Near-real-time pad (phase 2)"]
        ING["duiding-politiek-ingest<br/><small>Worker, poll elke 5 min</small>"]
        D1[("D1<br/>recent motions")]
        STA["/status<br/><small>watermark + lag</small>"]
        BD["cf-ingest-build-deploy<br/><small>elke 5 min, op change</small>"]
        MON["cf-ingest-monitor<br/><small>elke 15 min, alert op stale</small>"]
    end

    subgraph Gate["Quality gate"]
        CI["agent-review + site-qa<br/><small>check:data/ui/links/a11y/web-vitals/docs/seo</small>"]
        PD["post-deploy-check<br/><small>live smoke na elke deploy</small>"]
    end

    subgraph Pages["Cloudflare Pages"]
        PROD["politiekeduiding.nl"]
        PREV["preview branches"]
    end

    DR --> ODATA
    DR --> KOOP2
    DR --> KIES2
    DR --> JSON
    JSON --> ASTRO
    ASTRO --> HTML
    HTML --> PROD
    ING --> ODATA
    ING --> D1
    ING --> STA
    BD --> STA
    BD --> D1
    BD --> ASTRO
    BD --> PREV
    MON --> STA
    CI -.->|blokkeert merge| PROD
    PROD --> PD

    style Sources fill:#f8d7da,stroke:#dc3545
    style Build fill:#fff3cd,stroke:#ffc107
    style Worker fill:#e2e3f1,stroke:#6c757d
    style Gate fill:#d4edda,stroke:#28a745
    style Pages fill:#e8f4f8,stroke:#bee5eb
```

## Live

De hoofd-URL is https://politiekeduiding.nl. Belangrijkste paden:

- `/` — homepage met hero, stat-grid en "krapste stemming".
- `/overzicht/` — lijst met filter (uitslag, kabinetsadvies), sorteren
  (datum of zetelmarge) en cross-refs. Drie uitslag-landings onder
  `/overzicht/aangenomen/`, `/overzicht/verworpen/` en
  `/overzicht/zonder-stemming/`.
- `/actueel/` — dagelijkse groepering van meest recent gewijzigde moties.
- `/zoeken/` — Pagefind-facets plus een exact-match-shortcut voor een
  geplakt motie-nummer.
- `/moties/<nummer>/` — detailpagina per motie met velden, document,
  fractie-uitslag, kabinetsadvies en doorklik naar debat, dossier en wet.
- `/dossier/<slug>/` en `/dossier/` index.
- `/debat/<slug>/` en `/fractie/<slug>/` met mandaat-balk.
- `/wet/<stb-id>/` — Staatsblad-wet gekoppeld aan zijn Kamerstukdossier.
- `/verkiezing/2025/` — referentiepagina met de zetelverdeling.
- `/kabinetsadvies/` en `/uitslag/krap/` — thematische indexen.
- `/methodologie/` — de telregels achter de site (welk Soort telt als
  motie, hoe besluitSoort op uitkomst mapt, de zetelmarge-formule).
- `/privacy/` — privacy- en cookieverklaring.

`https://politiek-duiding.pages.dev` is een 301-alias naar het custom
domein, inclusief pad en querystring. `/overzicht.html`, `/overzicht-v2`
en `/overzicht-v2.html` redirecten naar `/overzicht/`.

## Data

De site leest een build-time snapshot van de Tweede Kamer OData, aangevuld
met een KOOP-Staatsblad-koppeling. Geen live feed, wel honest lastmod per
URL. Het manifest `apps/politiek/src/data/recent-moties.manifest.json`
legt de exacte tellingen en een sha256 vast.

<!-- counts:start -->
<!-- Automatisch bijgewerkt door scripts/update-data-counts.mjs. Niet handmatig bewerken. -->
- Snapshot: 3.000 moties (van 67.170 in de bron)
- Stemmingen: 2629 moties met één direct stemmingbesluit, 371 zonder
- Fractieregels: 44.693 (17 fracties per besluit, 150 zetels)
- Snapshot-datum: 2 januari 2027
<!-- counts:end -->

Een geplande workflow `data-refresh` (dagelijks 04:17 UTC) ververst de
snapshot en opent een PR. De deterministische checks en de PR-review
draaien eerst, daarna auto-merge op strict data-only diffs. Lokaal
verversen: `npm --prefix apps/politiek run data:fetch` gevolgd door
`build`.

## Near-real-time pad (phase 2)

Naast de dagelijkse snapshot draait een real-time pad:

1. **Ingest** — Cloudflare Worker `duiding-politiek-ingest`
   (`apps/politiek/workers/ingest/`) pollt elke 5 min TK OData en schrijft
   idempotent naar D1. State en lag via `/status`.
2. **Build-on-change** — workflow `cf-ingest-build-deploy` leest
   `/status`, exporteert D1 bij een opgeschoven watermark en deployt.
3. **Catchup** — `cf-ingest-catchup` handmatig dispatchbare queue-driven
   backfill (één page per invocation om de Workers-subrequest-ceiling te
   respecteren).
4. **Monitor** — `cf-ingest-monitor` (elke 15 min) pollt `/status` en
   opent een `pipeline-alert` issue bij `stale=true` of onbereikbaarheid,
   sluit automatisch bij herstel.

De Worker draait sinds 25-12-2026 op production. Ontwerp in
`docs/phase2-cloudflare-ingest.md`, status in `docs/roadmap.md`.

## Workflows

Zie `.github/workflows/`:

- `agent-review` — PRs die `apps/politiek/**`, `docs/**`, `AGENTS.md` of
  `.github/workflows/**` raken: build plus `check:data`, `check:ui`,
  `check:links`, `check:a11y`, `check:web-vitals`, `check:docs`. Blokkeert
  merge bij rood.
- `site-qa` — PRs, elke push naar main en nachtelijk 03:17 UTC: static
  audit inclusief `npm audit --omit=dev`, a11y, perf en een live-smoke.
- `data-refresh` — dagelijks 04:17 UTC: nieuwe snapshot, deterministische
  checks, PR tegen main. Auto-merge wanneer de diff strikt data-only is.
- `odata-sync` — dagelijks 05:17 UTC: bootstrap en incrementele sync van
  de OData-mirror. Schrijft een artifact, geen PR.
- `docs-status` — wekelijks maandag 06:17 UTC: regenereert
  `docs/status.json` en `docs/status.md`.
- `health-weekly` — wekelijks: verzamelt rules-health en secret-expiry.
- `post-deploy-check` — na elke main-push: wacht op Cloudflare Pages,
  runt `check:deploy`, opent een `deploy-fail` issue bij regressie.
- `cf-ingest-worker-deploy` — op elke push onder
  `apps/politiek/workers/ingest/`: `wrangler deploy --env production`.
- `cf-ingest-build-deploy` — elke 5 min: vergelijkt Worker `/status` met
  `PIPELINE_WATERMARK` variable, exporteert D1 en deployt op change.
- `cf-ingest-catchup` — handmatig dispatchbaar: queue-driven backfill
  vanaf een gegeven page-token.
- `cf-ingest-monitor` — elke 15 min: pollt `/status`, opent en sluit
  `pipeline-alert` issues.

Elke `.yml` noemt zelf permissies, concurrency-group en path-filters.

## Licentie

Code: AGPL-3.0-only. Origineel schrijfwerk en site-text: CC BY 4.0. Tweede
Kamer-data en de snapshot: CC0 1.0. De scopes en attribution-voorbeelden
staan in `LICENSING.md`.

## Agents

Dit project laat LLM-agents en automation meekijken onder strakke
read-only en human-gate regels. Standaard: **één agent**, read-only, met
deterministische checks erna. Swarm alleen wanneer het werk echt parallel
is of brede kritiek nodig heeft (`docs/agent-swarm.md`). Merge, deploy,
DNS, secrets en analytics blijven mensenwerk. De enige uitzondering is
een data-only deploy na groene checks (`AGENTS.md` §Human gate and guards).

Lees `AGENTS.md` eerst, daarna de slice die bij de taak past
(`docs/agent-swarm.md`, `docs/agent-ops.md`, `docs/contributing.md`,
`docs/deploy.md`, `docs/security.md`). Die definiëren de rosters,
triggers, read-only standaard, loopguards en de menselijke gates.
`npm --prefix apps/politiek run check:docs` bewaakt de belangrijkste
invariants en schrijft gegenereerde status naar `docs/status.json` en
`docs/status.md`.
