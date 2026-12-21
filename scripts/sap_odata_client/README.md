# SAP OData Fast API Client (`prd-sap.sms.britishcouncil.org`)

Reverse-engineered via `reverse-api-engineer` (HAR run `84883d0ed688`) to replace slow stateful SAP Web Dynpro / WebGUI calls with direct SAP Gateway OData JSON APIs.

## Discovered & Verified Endpoints

| Purpose | Method & Endpoint | Typical Latency | Replaces |
|---|---|---|---|
| **All Classes per Teaching Centre** | `GET /sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/PersonsEventsSet?$filter=OObjid eq '<KEY>' and AcademicYear eq '2026'&$format=json` | **350–430 ms** | `ZHER_WA_REGISTRATION` popup + pagination (10–25s + `EZ_COURSE_REG` lock) |
| **Class Session Dates & Times** | `GET /sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/PersonsEventsSet('<EOtjid>')/Events?$format=json` | **~300 ms** | Web Dynpro schedule detail lookup |
| **Single Student Key Lookup** | `GET /sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/StudentSet(AcademicYear='0000',AcademicPeriod='000',StudentNumber='<10-digit>')?$format=json` | **~285 ms** | `z_her_wa_student` multi-step search |
| **Full Student Directory (Cacheable)** | `GET /sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/StudentSet?$filter=AcademicYear eq '2026'&$format=json` | **~3.4 s** (~28k students) | Enables 0ms instant autocomplete in UI |
| **FPL9 / Financial Account Items** | `GET /sap/opu/odata/sap/ZCM_C_CADOCUMENTBPITEMKPI2_CDS/ZCM_C_CADOCUMENTBPITEMKPI2(P_DateFunction='TODAY')/Results?$filter=BusinessPartner eq '<BP>'&$select=...&$format=json` | **~1.8 s** | Slow WebGUI ITS `FPL9` scraping (6–12s) |
| **Academic Sessions / Periods** | `GET /sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/SessionOfOfferingSet?$format=json` | **~380 ms** | Hardcoded period lookups |

## Teaching Centre Keys (`OObjid`)

- `05001351` — Agouza (`AGU`)
- `05001353` — CityStars (`CTS`)
- `05001355` — 6th of October (`OCT`)
- `05001352` — Heliopolis (`HEL`)
- `05001677` — Aspire School New Cairo (`AIS`)
- `05001354` — Alexandria (`ALX`)

## Authentication

Pass fresh SAP cookies via `SAP_COOKIE` environment variable, or sign in via `SAP-Hub` (which updates `server/runtime/active_cookie.txt`). Never commit cookies to git.

## Run Verification

```bash
node scripts/sap_odata_client/example_usage.js
```
