# Preview Deployment Readiness Checklist

**Project:** Swynex Technologies — MERN Stack Development Internship · Task 04 (*Test and Deploy*)  
**Decision:** **GO FOR SANDBOX PREVIEW** (not for production without real database & IdP)  
**Environment Verified:** Local ephemeral sandbox (`Node.js v26.15.0`, `127.0.0.1`)  
**Data Classification:** Synthetic practice data only (24 baseline records from `data/input/practice-data.csv`)

## 1. Automated Gate Results

| Gate | Command | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| Baseline Reconstruction & Parity | `npm run build:baseline` | 24 valid records, 0 rejected, CSV/JSON parity=`true` | PASS |
| Browser JS Syntax | `node --check public/app.js` | Exit code 0, zero syntax errors | PASS |
| Unit & Integration Test Suite | `npm test` | 12/12 tests passed (2 suites, 0 failed) | PASS |
| Invalid Input & Auth QA Suite | `npm run qa` | 14/14 cases passed (`qa/validation-results.csv`) | PASS |
| Pre-Preview Smoke Gate | `npm run smoke` | 5/5 checks passed (`GO`) | PASS |

## 2. Security & Validation Controls Verified Before Preview

- **Strict Input Validation (`src/validator.js`):** Missing/empty values, invalid `listing_id` format, out-of-range/non-numeric prices, unknown enum values (`provider`, `category`, `status`), duplicate IDs (`409`), malformed JSON (`400`), unsupported `Content-Type` (`415`), invalid query filters (`400`), and unexpected mass-assignment fields (`isAdmin`) are all rejected without silent replacement.
- **Authentication (`src/auth.js`):** Missing bearer headers (`401`), malformed headers (`401`), expired tokens (`401`), and tampered HMAC-SHA256 signatures (`401`, verified with `crypto.timingSafeEqual`).
- **Authorization (RBAC & Ownership):**
  - `viewer` blocked from `POST`/`PATCH`/`DELETE` (`403 FORBIDDEN_READ_ONLY_ROLE`) and `/api/qa/diagnostics` (`403 FORBIDDEN_ADMIN_ONLY`).
  - `provider` blocked from creating/updating/deleting another provider's listings (`403 FORBIDDEN_PROVIDER_MISMATCH`).
  - `admin` permitted full sandbox CRUD, diagnostics, and baseline reset.
- **HTTP Hardening (`src/server.js`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy`, `Cache-Control: no-store` on API responses, request body size cap (`65536` bytes), and static path-traversal blocking.
- **Hygiene:** Zero hardcoded passwords, API keys, database URIs, or real user records.

## 3. Running the Smoke Gate Against a Preview URL

Once deployed to a staging/preview host (e.g., via the included `Dockerfile`), run the exact same smoke gate against that URL:

```powershell
$env:PREVIEW_URL="https://your-preview-host.example"
npm run smoke
```

## 4. Required Changes Before Any Real / Production Deployment

1. Replace `/api/auth/demo-session` with a real authentication provider (OAuth2/OIDC or securely hashed credentials + MFA + token revocation).
2. Replace the in-memory/baseline store (`src/store.js`) with a persistent MongoDB/Mongoose database with schema indexes and unique constraint on `listing_id`.
3. Terminate TLS/HTTPS at a reverse proxy or managed preview platform, configure rate limiting, and restrict CORS origins explicitly.
4. Set a strong secret managed via the host's secret manager rather than ephemeral runtime generation.
5. Add structured request logging, centralized error monitoring, and backup/rollback procedures.
