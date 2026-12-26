# Swynex Technologies — Task 04: Service Marketplace Test & Deploy (QA and Demo)

**Internship Track:** MERN Stack Development Internship  
**Curriculum:** V2 / Task 04 — Project-Based Learning  
**Assignment:** Test invalid input and authorization before preview deployment  
**Deliverables:** Runnable Demo UI + Automated QA Suite + Validation Evidence + Pre-Deploy Checklist  
**Data Notice:** **Synthetic practice data only.** No real clients, student/customer records, passwords, API keys, or production credentials are used anywhere in this repository.

---

## 1. Original-to-Output Workflow

Because no preceding task output was supplied, a clean local baseline was reconstructed directly from the provided `practice-data.csv` (24 records, 5 fields), verified against `practice-data.json` for exact parity, and tested end-to-end before preview deployment.

```text
data/input/practice-data.csv (UNMODIFIED, 24 records, 5 fields)
  + data/input/data-dictionary.csv
  + data/input/practice-data.json (parity reference)
          │
          ▼  npm run build:baseline  (src/build-baseline.js)
data/working/listings-baseline.json     (validated baseline, listing_id kept as text)
data/working/baseline-summary.json      (SHA-256 provenance, counts, price stats)
          │
          ▼  src/server.js + src/validator.js + src/auth.js + public/*
Runnable Service Marketplace API & Interactive Demo UI
          │
          ├──► npm test   (12 unit & integration tests via node:test)
          ├──► npm run qa (14 cases -> qa/validation-results.csv, qa-test-log.txt, qa-summary.json)
          └──► npm run smoke (5-check pre-preview deployment gate -> GO)
```

### Key Input & Output Files

| Category | Path | Description |
| :--- | :--- | :--- |
| **Original Input** | `data/input/practice-data.csv` | Unmodified supplied dataset (24 synthetic listings, 5 fields). |
| **Original Input** | `data/input/practice-data.json` | Unmodified supplied JSON mirror used for parity verification. |
| **Original Input** | `data/input/data-dictionary.csv` | Unmodified supplied field meanings/units. |
| **Original Input** | `data/input/validation-template.csv` | Unmodified supplied QA recording template (`T01`–`T03`). |
| **Synthetic Fixtures** | `data/synthetic/synthetic-test-cases.json` | Clearly labeled fictional payloads for negative, edge, and auth tests. |
| **Working Output** | `data/working/listings-baseline.json` | Reconstructed, validated baseline with SHA-256 source provenance. |
| **Working Output** | `data/working/baseline-summary.json` | Dataset summary (counts, parity check, min/max/avg price). |
| **QA Evidence** | `qa/validation-results.csv` | Completed validation table (`T01`–`T14`) with expected, observed, status, and evidence. |
| **QA Evidence** | `qa/qa-test-log.txt` | Full readable HTTP request/response transcript backing every `PASS`. |
| **QA Evidence** | `qa/qa-summary.json` | Machine-readable QA results and preview gate decision. |
| **QA Report** | `qa/preview-deployment-checklist.md` | Pre-preview deployment gate summary and production upgrade steps. |
| **Demo UI** | `public/index.html`, `public/styles.css`, `public/app.js` | Interactive browser demo with RBAC switcher, validation presets, and live API inspector. |
| **Deploy Config** | `.env.example`, `Dockerfile` | Safe placeholder env template and optional container recipe for preview deployment. |

---

## 2. Data Dictionary & Validation Constraints

Original field names and meanings are preserved from `data/input/data-dictionary.csv`. Missing/empty values are **never silently replaced** — they are explicitly rejected with structured error codes.

| Field | Example | Source Meaning / Unit | Enforced Validation Rule |
| :--- | :--- | :--- | :--- |
| `listing_id` | `LISTING-0001` | Synthetic identifier; preserve as text | Required string matching `/^LISTING-\d{4,}$/`; unique on create; immutable on `PATCH`. |
| `provider` | `Provider C` | Provider; fictional practice value | Required enum: `Provider A`, `Provider B`, `Provider C`. |
| `category` | `Electronics` | Category; fictional practice value | Required enum: `Electronics`, `Office`, `Home`, `Accessories`. |
| `price` | `352` | Price; fictional practice value (unspecified synthetic units) | Required finite JSON number (`1` to `100000`); rejects strings, booleans, negatives, empty. |
| `status` | `open` | Status; fictional practice value | Required enum: `open`, `pending`, `closed`. |

Additional API guardrails:
- Unexpected/unknown fields (e.g., `isAdmin: true`) are rejected (`422 UNKNOWN_FIELD_NOT_ALLOWED`) to prevent mass assignment.
- Malformed JSON returns `400 MALFORMED_JSON`; non-JSON `Content-Type` returns `415 UNSUPPORTED_MEDIA_TYPE`; oversized bodies (>64 KB) return `413 PAYLOAD_TOO_LARGE`.
- Invalid query filters (`status`, `provider`, `category`, negative prices, `minPrice > maxPrice`) return `400 INVALID_QUERY_FILTERS`.

### Baseline Summary (`data/working/baseline-summary.json`)

- **Records:** 24 valid / 0 rejected / 0 missing values (`CSV/JSON parity = true`)
- **By Provider:** `Provider C`: 10, `Provider B`: 10, `Provider A`: 4
- **By Category:** `Electronics`: 13, `Home`: 7, `Office`: 3, `Accessories`: 1
- **By Status:** `open`: 11, `pending`: 9, `closed`: 4
- **Price Stats:** min `42`, max `472`, average `262.58`, total `6302` (synthetic units)

---

## 3. Authorization Model (RBAC + Ownership)

To uphold submission hygiene (no stored passwords or API keys), `/api/auth/demo-session` issues **ephemeral, sandbox-only HMAC-SHA256 bearer tokens** signed with a runtime CSPRNG secret (`crypto.randomBytes(32)`).

| Role | Read Listings | Create / Update / Delete | Admin Diagnostics & Reset |
| :--- | :---: | :---: | :---: |
| Unauthenticated | Yes (`GET`) | **401 Unauthorized** | **401 Unauthorized** |
| `viewer` | Yes (`GET`) | **403 Forbidden** | **403 Forbidden** |
| `provider` (scoped) | Yes (`GET`) | **Own provider only** (`403` cross-provider) | **403 Forbidden** |
| `admin` | Yes (`GET`) | Yes (all providers) | Yes (`200 OK`) |

---

## 4. Tools & Setup (Zero External Dependencies)

- **Runtime:** Node.js `>=18` (verified on `v26.15.0` with npm `12.2.3`)
- **Dependencies:** None (uses built-in `node:http`, `node:crypto`, `node:fs`, `node:path`, `node:test`, `node:assert`, and native `fetch`)
- **Frontend:** Vanilla HTML5, CSS3, and ES JavaScript (strict CSP, zero inline scripts, zero external CDN dependencies)

### Reproduce Everything Step-by-Step

```powershell
# 1. Reconstruct working baseline from data/input/practice-data.csv
npm run build:baseline

# 2. Run automated unit & integration tests (12 tests)
npm test

# 3. Run full QA suite (14 cases) and regenerate qa/ evidence files
npm run qa

# 4. Run pre-preview deployment smoke gate (5 checks)
npm run smoke

# 5. Start the interactive Demo & QA Console locally
npm start
# Open http://127.0.0.1:3000 in your browser
```

To probe a deployed preview environment with the smoke gate:

```powershell
$env:PREVIEW_URL="https://your-preview-host.example"
npm run smoke
```

---

## 5. QA Validation Summary (14/14 Passed)

Recorded in [qa/validation-results.csv](qa/validation-results.csv) with full HTTP logs in [qa/qa-test-log.txt](qa/qa-test-log.txt).

| ID | Test Case | Expected | Observed | Result |
| :--- | :--- | :--- | :--- | :---: |
| `T01` | Normal input | `201` created, `listing_id` string | `201`, `LISTING-0025` (`string`), price `199` | PASS |
| `T02` | Missing or empty input | `422`, 5 missing-field errors | `422`, all 5 `REQUIRED_FIELD_MISSING` | PASS |
| `T03` | Constraint violation | `422`, negative price `-50` | `422`, `PRICE_OUT_OF_RANGE` | PASS |
| `T04` | Invalid status enum | `422`, `INVALID_STATUS` | `422`, `status:INVALID_STATUS` | PASS |
| `T05` | Non-numeric price type | `422`, `INVALID_PRICE_TYPE` | `422`, `price:INVALID_PRICE_TYPE` | PASS |
| `T06` | Invalid `listing_id` format | `422`, `INVALID_LISTING_ID_FORMAT` | `422`, `listing_id:INVALID_LISTING_ID_FORMAT` | PASS |
| `T07` | Duplicate `listing_id` conflict | `409`, `DUPLICATE_LISTING_ID` | `409`, `DUPLICATE_LISTING_ID` | PASS |
| `T08` | Mass-assignment unknown field | `422`, `UNKNOWN_FIELD_NOT_ALLOWED` | `422`, `isAdmin:UNKNOWN_FIELD_NOT_ALLOWED` | PASS |
| `T09` | Malformed JSON body | `400`, `MALFORMED_JSON` | `400`, `MALFORMED_JSON` | PASS |
| `T10` | Unauthenticated write blocked | `401`, `AUTH_HEADER_MISSING` | `401`, `AUTH_HEADER_MISSING` | PASS |
| `T11` | Tampered bearer token rejected | `401`, `TOKEN_SIGNATURE_INVALID` | `401`, `TOKEN_SIGNATURE_INVALID` | PASS |
| `T12` | Read-only viewer write blocked | `403`, `FORBIDDEN_READ_ONLY_ROLE` | `403`, `FORBIDDEN_READ_ONLY_ROLE` | PASS |
| `T13` | Cross-provider ownership enforced | `403`, `FORBIDDEN_PROVIDER_MISMATCH` | `403`, `FORBIDDEN_PROVIDER_MISMATCH` | PASS |
| `T14` | Admin diagnostics RBAC & health | viewer `403`, admin `200`, health `200`, UI+CSP | viewer `403`, admin `200`, health `200 ready`, UI `200`, CSP `true` | PASS |

**Latest Verified Run:**
- `npm run build:baseline` → `24 valid records, 0 rejected, CSV/JSON parity=true`
- `node --check public/app.js` → exit `0`
- `npm test` → `12/12 pass`
- `npm run qa` → `14/14 PASSED` (`GO_FOR_SANDBOX_PREVIEW`)
- `npm run smoke` → `5/5 passed (GO)`

---

## 6. Assumptions & Limitations

### Assumptions
1. Because the task brief mandates a local/sandbox environment with synthetic data and no external accounts or live cloud/DB credentials, the backend implements a **MERN-compatible REST architecture** in zero-dependency Node.js with an in-memory store seeded from `data/working/listings-baseline.json`.
2. `price` units are not specified in `data-dictionary.csv` and are therefore documented as unspecified synthetic numeric units.
3. Allowed enum values (`Provider A/B/C`, `Electronics/Office/Home/Accessories`, `open/pending/closed`) and price bounds (`1`–`100000`) are derived from the supplied 24-record dataset plus documented fictional marketplace constraints.
4. Changes made through the live Demo UI stay in memory and can be restored anytime via **Reset to Baseline (Admin)** or restarting `npm start`. Original files in `data/input/` are never mutated.

### Limitations
1. **No live MongoDB/Mongoose persistence:** Restarting the server resets state to the 24-record baseline.
2. **Sandbox-only authentication:** `/api/auth/demo-session` issues passwordless synthetic tokens strictly for local QA. It MUST be replaced with real identity/auth before any non-sandbox deployment.
3. **No live external preview URL deployed:** Per sandbox working conditions, no external cloud account or production service was accessed. A `Dockerfile` and `PREVIEW_URL` smoke script are provided for optional preview deployment.
4. **No browser screenshot image bundled:** Automated UI/HTTP assertions verify status `200`, HTML content, JS syntax, and CSP/security headers. Launch `npm start` locally to inspect the live interactive UI.
