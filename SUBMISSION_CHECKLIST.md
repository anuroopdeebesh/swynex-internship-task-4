# Submission Checklist — Swynex Task 04 (Test and Deploy)

This checklist maps every item from the supplied Swynex Submission Checklist PDF directly to verified deliverables and observed evidence in this repository.

## Required submission

- [x] **QA and demo.**
  - Interactive Demo UI & QA Console: `public/index.html`, `public/styles.css`, `public/app.js` (served by `npm start`).
  - Automated QA Suite & Recorded Evidence: `qa/validation-results.csv`, `qa/qa-test-log.txt`, `qa/qa-summary.json`, `qa/preview-deployment-checklist.md`.
- [x] **Working files open successfully; input and output files are identifiable.**
  - Untouched original inputs: `data/input/practice-data.csv`, `data/input/practice-data.json`, `data/input/data-dictionary.csv`, `data/input/validation-template.csv`.
  - Clearly labeled synthetic test fixtures: `data/synthetic/synthetic-test-cases.json`.
  - Generated working outputs: `data/working/listings-baseline.json`, `data/working/baseline-summary.json`.
  - QA outputs: `qa/validation-results.csv`, `qa/qa-test-log.txt`, `qa/qa-summary.json`.
- [x] **README/report describes tools, steps, assumptions and limitations.**
  - Documented in `README.md`.

## Task-specific verification

- [x] **The submission demonstrates: test invalid input and authorization before preview deployment.**
  - Invalid input cases `T02`–`T09` (empty/missing fields, negative price, invalid status enum, non-numeric price, bad `listing_id` format, duplicate ID, unknown field injection, malformed JSON).
  - Authorization cases `T10`–`T14` (unauthenticated `401`, tampered token `401`, read-only `viewer` `403`, cross-provider ownership `403`, admin-only diagnostics `403` vs `200`).
  - Pre-preview smoke gate: `scripts/smoke-preview.js` (`5/5 passed — GO`) and `qa/preview-deployment-checklist.md`.
- [x] **The required output is present: QA and demo.**
  - Both QA deliverables (`qa/*`, `tests/marketplace.test.js`, `scripts/run-qa.js`) and runnable Demo UI (`public/*`, `src/server.js`) are included.
- [x] **At least three validation cases include expected result, observed result and evidence.**
  - 14 executed validation cases (`T01`–`T14`) recorded in `qa/validation-results.csv`, including template rows `T01 Normal input`, `T02 Missing or empty input`, and `T03 Constraint violation`. Every row includes expected result, observed result, programmatic `pass_fail`, and log pointer in `qa/qa-test-log.txt`.
- [x] **Inputs, assumptions, setup and limitations are documented so a reviewer can reproduce the work.**
  - Documented in `README.md` with exact reproduction commands and zero external npm dependencies.

## Submission hygiene

- [x] **No passwords, API keys, real student/customer records or confidential files.**
  - Only synthetic practice records and fictional providers (`Provider A`, `Provider B`, `Provider C`).
  - Auth uses an ephemeral CSPRNG key generated in memory at runtime (`src/config.js`); `.env.example` contains only safe placeholders.
- [x] **Repository or shared file links work and contain the relevant deliverables.**
  - All project files reside cleanly under `Task4/` with relative paths; verify your shared link/upload before submitting externally.
- [x] **Screenshots or test logs are readable; sample data is labeled synthetic.**
  - Plain-text transcript (`qa/qa-test-log.txt`), CSV (`qa/validation-results.csv`), JSON summaries, and UI banner all clearly label data as synthetic.

## Before submitting

- Every test marked `PASS` is backed by real observed HTTP output recorded by `scripts/run-qa.js` and `node --test`.
