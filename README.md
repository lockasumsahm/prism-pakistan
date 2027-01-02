# PRISM
### Pakistan Real-Time Intelligence & Situational Monitoring

**An evidence-first climate intelligence pilot for Pakistan.** PRISM brings forecasts, public reports, and map context into an interface that makes source provenance, data freshness, and missing inputs visible.

[Live pilot](https://prism-pakistan.vercel.app) · [Design decisions](docs/DECISIONS.md) · [Coverage](docs/COVERAGE.md) · [Validation record](docs/VALIDATION.md) · [Operations](docs/OPERATIONS_RUNBOOK.md)

![PRISM forecast interface](docs/screenshots/prism-forecast-release.jpg)

*Repository screenshot; the current deployment and provider availability may differ.*

## The engineering question

How can a climate dashboard remain useful when upstream sources are delayed, unavailable, or measuring different things?

PRISM treats a missing measurement as missing. It separates forecasts from observations and keeps uncertainty alongside the evidence. A successful provider response does not establish independent agreement, and a zero model value does not establish the absence of flooding.

## Technical highlights

| Area | Approach | Inspect |
| :--- | :--- | :--- |
| Provider integration | Server-side connectors with bounded requests, retries, caching, and circuit behavior | [Connectors](lib/climate/connectors/) |
| Evidence contracts | Provenance envelopes with source and missing-data context | [Envelope](lib/climate/envelope.ts) |
| Agreement logic | Comparable units and windows, with upstream-family independence | [Consensus](lib/climate/consensus.ts) |
| Briefings | Deterministic evidence summaries and explicit data boundaries | [Officer](lib/climate/officer.ts) |
| Public interfaces | Envelope APIs, OpenAPI, and a stateless MCP interface | [Implementation notes](docs/IMPLEMENTATION_NOTES.md#api) |
| Evaluation | Tests for source integrity, time semantics, weather windows, and failure behavior | [Tests](tests/) |

## Pilot capabilities

- National overview, district-centre forecasts, location comparisons, and seven-day forecast detail.
- Interactive imagery and radar context, point inspection, and explicit classification limitations.
- Weather, discharge, air-quality, seismic, fire, and public-report connectors, subject to provider availability and configuration.
- Evidence briefings, saved places, export tools, and source-health diagnostics.
- Historical daily briefing publication with original data age visible.

See the [coverage matrix](docs/COVERAGE.md) and [implementation notes](docs/IMPLEMENTATION_NOTES.md) for exact scope and remaining gaps.

## Run locally

Requires **Node.js 24 or newer**. This edition builds without installing dependencies.

```bash
git clone https://github.com/lockasumsahm/prism-pakistan.git
cd prism-pakistan
npm run dev
```

Open [localhost:4173](http://127.0.0.1:4173). To use another port:

```bash
PORT=3000 npm run dev
```

## Validate

```bash
npm run build
npm test
npm run check
```

Build before running tests. Fixtures remain in `tests/` and do not enter the deployed artifact. Historical verification is recorded in [VALIDATION.md](docs/VALIDATION.md); no fresh application test result is claimed by this README update.

## Configuration

Set credentials as server environment variables or deployment secrets:

| Variable | Purpose |
| :--- | :--- |
| `OPENAQ_KEY` | OpenAQ v3 station and measurement access |
| `RELIEFWEB_APPNAME` | Approved ReliefWeb application name |
| `PRISM_OPERATOR_TOKEN` | Optional token of at least 32 characters for instance-local operations controls |

NASA FIRMS uses public regional CSV data in this edition. The application does **not** automatically load `.env`; export local variables in the shell. Never place private credentials in browser settings or tracked files.

## Scientific boundaries

**PRISM is a pilot, not a validated warning or evacuation system.**

Point forecasts do not establish district-wide conditions. Provider discharge cells are not river gauges. Thermal anomalies are not verified fire perimeters. Missing evidence is not evidence of safety.

Calibrated hazard scores, inundation assessment, exposure analysis, and operational alert thresholds remain outside the validated scope. Consult official PMD and NDMA advisories for consequential decisions.

The [production verification matrix](docs/PRODUCTION_VERIFICATION.md) documents remaining release requirements.

## Build and deployment

The primary artifact is a standalone Cloudflare Worker with embedded browser assets. A Vercel adapter is available through `node scripts/build-vercel.mjs`. Review the [implementation notes](docs/IMPLEMENTATION_NOTES.md#deployment) and [operations runbook](docs/OPERATIONS_RUNBOOK.md) before deployment; a local build does not prove a successful release.

## Project context

**Abdullah Amir** · [GitHub](https://github.com/lockasumsahm)  
Independent project; no government affiliation is claimed.

Provider data, maps, and imagery carry their own attribution and usage terms. References and provider notes are retained in the [detailed implementation record](docs/IMPLEMENTATION_NOTES.md).

## Latest source integration

NOAA GOES solar X-ray observations are available at `/api/public/v1/solar-weather` and consulted by the Officer. The header displays synchronized UTC and PKT; the source ledger explains each provider’s timestamp semantics. PMD / FFD published river station readings and nearby airport observations are now connected. Production OpenAQ/ReliefWeb credentials remain unconfigured.

### Observed weather and official river monitoring (0.7)

The location snapshot and forecast workspace show nearby airport observations separately from future model rainfall. Rain reported today uses the Pakistan calendar day and observed METAR weather codes; TEMPO forecast groups are excluded. Airport coverage is limited to points within 100 km of configured reporting stations. Accumulated rainfall millimetres are not supplied by this feed.

`/rivers` and the six main `/river/<name>` pages now use the official public PMD / FFD station directory and station reports. Select a barrage or reservoir to inspect its published observation time, classification, flows or reservoir level, daily history, thresholds and separately labelled official outlook. The Lahore entry links to Ravi / Shahdara. No protected map endpoint is accessed.

| Endpoint | Evidence |
| --- | --- |
| `/api/public/v1/observed-weather?location=lahore` | Airport observations and today's reported rain events |
| `/api/public/v1/rivers` | Official river/station directory |
| `/api/public/v1/river-station?id=74` | Shahdara report with original observation time and units |

Upstream failures return explicit unavailable envelopes. Missing values stay null; stale station readings are flagged. River classifications apply to the named station and do not establish urban drainage conditions or route safety.

Production verification found PMD returning HTTP 403 to the Vercel host. During this block, `ok` remains false and `data` remains null. The official directory and three reports retrieved during verification (Shahdara, Sukkur, Mangla Dam) are retained under `last_success` with their actual retrieval time. The UI prominently labels these as saved reports; it does not imply that they refresh or that other stations are available. Resolving automatic PMD access requires provider-authorized hosting/API access. No proxy or access-control bypass is used.

### Forecast comparisons (0.8)

[Compare places](https://prism-pakistan.vercel.app/compare?places=lahore,karachi,islamabad) supports two to four distinct registered points, shareable selection links and six metrics. Use GET /api/public/v1/compare?places=lahore,karachi with IDs from /api/public/v1/locations. Inspect available and each row's error before consuming values. All valid rows share one UTC start. The table displays rolling windows by their PKT start date. CSV uses UTC and retains missing cells, zeroes, source identifiers and retrieval times.

NASA layer discovery now checks 180 days and can return individual layers. Imagery over 24 hours old carries an archive label. CHIRPS searches a 180-day period ending ten days before retrieval and reports the lag of its latest usable 30-day window. Both archives may lag significantly. PMD access varies by hosting instance. Check current status in /ops.

### Newsroom (0.9)

Open [Weather briefing](https://prism-pakistan.vercel.app/newsroom?location=lahore) and select a registered point. Verify publication dates, affected areas and validity against PMD and the full NDMA documents before reporting. The newsroom separates airport reports, modelled CAMS air quality, regional earthquakes and Pakistan GDACS records. Those national and regional lists do not change with the selected point.

- GET /api/public/v1/outlook?location=lahore queries ECMWF IFS, NOAA GFS and DWD ICON through Open-Meteo in one request. This is one delivery provider. The first full forecast window starts at the next UTC hour. Each of the twelve 6-hour windows and three 24-hour windows includes hourly samples at the end of each interval. A single missing reading suppresses its aggregate. Precipitation includes snow water equivalent. Individual issue times are unavailable.
- GET /api/public/v1/air-quality?location=lahore returns the CAMS estimate with its original valid time. This is separate from the OpenAQ station connector.
- The newsroom fetches each section independently. The outlook connector reuses results up to 15 minutes within a server instance, expiring at the hour. The Vercel edge can reuse successful outlook responses for up to five minutes. Request time is not the model run time. Provider and platform limits still apply.
- Commercial operation and large audiences require appropriate provider agreements, capacity planning and load testing. The free Open-Meteo endpoint is for non-commercial use. See https://open-meteo.com/en/pricing. No guaranteed availability, push alerting or independently calibrated hazard prediction is offered.

### Pakistan district precipitation windows (0.10)

Use GET /api/public/v1/district-windows?batch=0 through batch=15 for the 160 centres in registry order (10 per request). No extra city aliases. Keep the original timestamps. Check ok, point identifiers and matching window_start before merging a sweep. Never infer absence of precipitation from a failed batch. This is an on-demand, non-commercial research interface and the upstream provider counts multi-location queries against its usage limits.

Each record contains the point and provider grid coordinates, 72 hourly precipitation amounts in mm by model, 12 six-hour totals and three daily totals. Hours begin at window_start (UTC). Use Asia/Karachi for local time. For each day, zero-based maximum-period indices retain ties. INCOMPLETE indicates missing hourly support. AT_LEAST_ONE_ZERO means at least one model has no positive interval. SHARED_PEAK identifies an intersection across all model maxima. DIFFERENT_PEAKS indicates no such intersection. Peaks use pre-display totals. No timing category is a warning, probability or verification of forecast accuracy.

For scale, each instance bounds concurrent network reads per upstream origin at 12, with at most 48 waiting for up to 1.5 seconds. BUSY indicates local backpressure. Shared in-flight work clears on rejection. Only eligible public reads receive Vercel-specific edge caching. The district batch connector expires within 30 minutes or at the next hour. Edge TTL is at most 15 minutes and ends by that hour. The cache can serve an earlier retrieval within the window. No global rate quota, capacity guarantee, or shared circuit state is claimed. Monitor failures, upstream use, p95 latency and edge hits before any traffic campaign.
