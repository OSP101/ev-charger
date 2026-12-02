# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Existing Next.js 16.4.6, React 19.3, TypeScript and Tailwind CSS project.
Read the relevant bundled Next.js documentation before implementation, as AGENTS.md requires.

## Users

A private user travelling by NETA V Gen 1 from Nong Bua Lam Phu via Khon Kaen University to the Ramkhamhaeng area near Rajamangala National Stadium.
Mobile is the primary device.

## Product Purpose

Help plan charging along the actual drivable route, record battery use, and keep reachable alternative chargers when the preferred station is occupied or unavailable.

## Operating Context

The user said departure is on the 2nd. Working assumption: 2 December 2026, based on the chat date; month/year were not separately specified.
Prefer M6 wherever it is open for the departure time and travel direction.
Use browser geolocation with permission and manual position selection as a fallback.

## Capabilities and Constraints

- Show the five nearest compatible charging stations and distinguish nearby stations from stations ahead on the route.
- Let the user inspect stations a configurable distance ahead, including 100 km.
- Record check-ins, battery percentage before and after charging, and charging history.
- Estimate consumption and recommend stops with reachable backups.
- Show sourced charging rates and links to operator apps; station-specific deep links require verification.
- No database. Store JSON on one private persistent server and support JSON backup on the phone.
- The current repository contains a starter page, with no established EV product interface.
- The user has now authorized implementation, with a location-first homepage, five nearest stations, battery-based itinerary planning, and a separate pre-motorway tab.
- The user explicitly requires low data use and smooth operation on unreliable mobile connections. Download the trip directory ahead of travel, allow offline check-ins, and synchronize JSON records when connectivity returns.

## Evidence on Hand

- Department of Highways M6 opening update: https://www.doh.go.th/content/1987
- Department of Highways planned full-line trial: https://www.doh.go.th/content/1982
- Department of Highways Sunday reversible-lane update: https://www.doh.go.th/index.php/content/1947
- EGAT station directory: https://egatev.egat.co.th/our-services/elex-by-egat/
- PEA charging information: https://www.pea.co.th/en/knowledge/ev-charging
- Public PEA charger descriptions/status, EGAT station/head information and the EVAT multi-network directory were downloaded on 2 December 2026. See data/research/manifest.json for counts, retrieval times, source URLs and limitations. Counts mix charger records and station records and must not be advertised as unique locations.
- The PEA tariff announcement effective 1 May 2026 was visually inspected; use data/research/tariffs.json instead of the older HTML tariff table.
- Some PEA public connector records include SOC and current power. They lack per-event timestamps and can retain stale values even when marked available. Never treat SOC alone as proof of an active session or a reliable release time.
- A user-supplied receipt matches PEA VOLTA เมืองหนองบัวลำภู #1 by charger ID. The private imported record is not assigned to a trip or used as the current battery/position automatically.
- Verified drivable route geometry, road-side access, current per-station offers and a running live-status integration remain outstanding. The downloaded corridor is a broad geographic screening set, not a navigation route.

## Product Principles

- Judge reachability using road distance, detours and reserve energy.
- Distinguish estimates, user reports and operator live data.
- Explain recommendations and uncertainty in plain Thai.
- Preserve trip records with durable JSON writes and recoverable phone backups.

## Open Decisions

- Exact start position, departure time and destination pin.
- Initial battery percentage, odometer and confirmed vehicle battery specification.
- Hosting machine and persistent storage path.
- Live road routing and a confirmed private hosting endpoint remain outside the locally implemented version; road distances are explicitly entered and confirmed by the user.

## Confirmed navigation correction

The homepage must request geolocation automatically and show five nearby compatible stations. The three primary tabs are nearest five, battery-based next charging stops, and pre-motorway preparation. M6 must not dominate the homepage. Each charging visit is a two-step check-in/finish session. Updating battery, checking in, finishing charging or moving the GPS position recomputes recommendations. An unfinished charging visit survives reload and intermediate battery updates.

The implemented itinerary uses the downloaded approximate corridor with adjustable road-distance allowance, not verified driving geometry. Display these estimates and gaps plainly; missing safe backups must never be presented as guaranteed reachability.

Nearest-station discovery now queries the nationwide server-side JSON directory and returns five entries rather than restricting discovery to the trip corridor. The phone retains a small recent-nearby cache and the trip pack for offline fallback, explicitly labeled as offline coverage. It does not download the full national directory.
