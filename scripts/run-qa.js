import fs from 'node:fs';
import path from 'node:path';
import { PATHS } from '../src/config.js';
import { toCsv } from '../src/csv.js';
import { createApp } from '../src/server.js';

const fixtures = JSON.parse(fs.readFileSync(PATHS.syntheticFixtures, 'utf8'));

async function send(baseUrl, method, urlPath, { token, body, rawBody, contentType } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (rawBody !== undefined || body !== undefined) {
    headers['Content-Type'] = contentType ?? 'application/json';
  }
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, json, text };
}

function summarizeBody(res) {
  if (res.json?.error) {
    const codes = (res.json.error.details ?? []).map((d) => `${d.field}:${d.code}`);
    return codes.length > 0
      ? `error=${res.json.error.code} [${codes.join('; ')}]`
      : `error=${res.json.error.code} (${res.json.error.message})`;
  }
  if (res.json?.item) {
    return `item=${JSON.stringify(res.json.item)}`;
  }
  if (res.json?.status) {
    return `status=${res.json.status}, baseline=${res.json.baselineCount}, current=${res.json.currentCount}`;
  }
  if (res.json?.store) {
    return `ok=true, baseline=${res.json.store.baselineCount}, current=${res.json.store.currentCount}`;
  }
  return `bytes=${res.text.length}`;
}

async function runQa() {
  const { server } = createApp({ config: { port: 0, host: '127.0.0.1', nodeEnv: 'qa-sandbox' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const logLines = [];
  const results = [];

  const runAt = new Date().toISOString();
  logLines.push('====================================================================');
  logLines.push('SWYNEX TASK 04 — AUTOMATED QA & PRE-DEPLOY VALIDATION TRANSCRIPT');
  logLines.push(`Timestamp (UTC): ${runAt}`);
  logLines.push(`Runtime: Node.js ${process.version} | Environment: qa-sandbox (ephemeral localhost)`);
  logLines.push('Data notice: SYNTHETIC PRACTICE DATA ONLY — zero real records/secrets.');
  logLines.push('====================================================================\n');

  async function recordCase({ test_id, test_case, actor, method, urlPath, expected, run, check }) {
    const res = await run();
    const { pass, observed } = check(res);
    const statusLabel = pass ? 'PASS' : 'FAIL';
    const evidence = `${method} ${urlPath} (${actor}) -> HTTP ${res.status}; ${summarizeBody(res)}; see qa/qa-test-log.txt#${test_id}`;

    results.push({
      test_id,
      test_case,
      expected,
      observed,
      pass_fail: statusLabel,
      evidence,
    });

    logLines.push(`[${test_id}] ${test_case} => ${statusLabel}`);
    logLines.push(`  Actor   : ${actor}`);
    logLines.push(`  Request : ${method} ${urlPath}`);
    logLines.push(`  Expected: ${expected}`);
    logLines.push(`  Observed: ${observed}`);
    logLines.push(`  HTTP    : ${res.status}`);
    if (res.json) {
      logLines.push(`  Body    : ${JSON.stringify(res.json)}`);
    } else {
      logLines.push(`  Headers : content-type=${res.headers.get('content-type')}, x-content-type-options=${res.headers.get('x-content-type-options')}, csp=${res.headers.get('content-security-policy') ? 'present' : 'missing'}`);
    }
    logLines.push('');
  }

  try {
    const viewerToken = (await send(baseUrl, 'POST', '/api/auth/demo-session', { body: { role: 'viewer' } })).json.accessToken;
    const providerAToken = (
      await send(baseUrl, 'POST', '/api/auth/demo-session', {
        body: { role: 'provider', providerScope: 'Provider A' },
      })
    ).json.accessToken;
    const adminToken = (await send(baseUrl, 'POST', '/api/auth/demo-session', { body: { role: 'admin' } })).json.accessToken;

    await recordCase({
      test_id: 'T01',
      test_case: 'Normal input',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 201 Created; listing LISTING-0025 stored with listing_id preserved as text',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.valid_create_payload }),
      check: (res) => ({
        pass: res.status === 201 && res.json?.item?.listing_id === 'LISTING-0025' && typeof res.json.item.listing_id === 'string',
        observed: `HTTP ${res.status}; created listing_id="${res.json?.item?.listing_id}" (type=${typeof res.json?.item?.listing_id}), price=${res.json?.item?.price}`,
      }),
    });

    await recordCase({
      test_id: 'T02',
      test_case: 'Missing or empty input',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 422; all 5 required fields flagged REQUIRED_FIELD_MISSING with no silent replacement',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.missing_empty_payload }),
      check: (res) => {
        const details = res.json?.error?.details ?? [];
        const allMissing = details.length === 5 && details.every((d) => d.code === 'REQUIRED_FIELD_MISSING');
        return {
          pass: res.status === 422 && allMissing,
          observed: `HTTP ${res.status}; ${details.length} field errors (${details.map((d) => `${d.field}=${d.code}`).join(', ')})`,
        };
      },
    });

    await recordCase({
      test_id: 'T03',
      test_case: 'Constraint violation',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 422; negative price (-50) rejected with PRICE_OUT_OF_RANGE',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.negative_price_payload }),
      check: (res) => {
        const hit = (res.json?.error?.details ?? []).some((d) => d.field === 'price' && d.code === 'PRICE_OUT_OF_RANGE');
        return {
          pass: res.status === 422 && hit,
          observed: `HTTP ${res.status}; code=${res.json?.error?.code}, details=${(res.json?.error?.details ?? []).map((d) => d.code).join(',')}`,
        };
      },
    });

    await recordCase({
      test_id: 'T04',
      test_case: 'Invalid status enum',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 422; status "archived_unknown" rejected with INVALID_STATUS',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.invalid_status_payload }),
      check: (res) => {
        const hit = (res.json?.error?.details ?? []).some((d) => d.field === 'status' && d.code === 'INVALID_STATUS');
        return {
          pass: res.status === 422 && hit,
          observed: `HTTP ${res.status}; ${(res.json?.error?.details ?? []).map((d) => `${d.field}:${d.code}`).join(',')}`,
        };
      },
    });

    await recordCase({
      test_id: 'T05',
      test_case: 'Non-numeric price type',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 422; string price "not-a-number" rejected with INVALID_PRICE_TYPE',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.non_numeric_price_payload }),
      check: (res) => {
        const hit = (res.json?.error?.details ?? []).some((d) => d.field === 'price' && d.code === 'INVALID_PRICE_TYPE');
        return {
          pass: res.status === 422 && hit,
          observed: `HTTP ${res.status}; ${(res.json?.error?.details ?? []).map((d) => `${d.field}:${d.code}`).join(',')}`,
        };
      },
    });

    await recordCase({
      test_id: 'T06',
      test_case: 'Invalid listing_id format',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 422; "BAD ID 99!" rejected with INVALID_LISTING_ID_FORMAT',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.invalid_id_format_payload }),
      check: (res) => {
        const hit = (res.json?.error?.details ?? []).some((d) => d.code === 'INVALID_LISTING_ID_FORMAT');
        return {
          pass: res.status === 422 && hit,
          observed: `HTTP ${res.status}; ${(res.json?.error?.details ?? []).map((d) => `${d.field}:${d.code}`).join(',')}`,
        };
      },
    });

    await recordCase({
      test_id: 'T07',
      test_case: 'Duplicate listing_id conflict',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 409 Conflict; existing LISTING-0001 rejected with DUPLICATE_LISTING_ID',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.duplicate_id_payload }),
      check: (res) => ({
        pass: res.status === 409 && res.json?.error?.code === 'DUPLICATE_LISTING_ID',
        observed: `HTTP ${res.status}; code=${res.json?.error?.code}`,
      }),
    });

    await recordCase({
      test_id: 'T08',
      test_case: 'Mass-assignment unknown field',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 422; unexpected field "isAdmin" rejected with UNKNOWN_FIELD_NOT_ALLOWED',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, body: fixtures.unknown_field_injection_payload }),
      check: (res) => {
        const hit = (res.json?.error?.details ?? []).some((d) => d.field === 'isAdmin' && d.code === 'UNKNOWN_FIELD_NOT_ALLOWED');
        return {
          pass: res.status === 422 && hit,
          observed: `HTTP ${res.status}; ${(res.json?.error?.details ?? []).map((d) => `${d.field}:${d.code}`).join(',')}`,
        };
      },
    });

    await recordCase({
      test_id: 'T09',
      test_case: 'Malformed JSON body',
      actor: 'admin',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 400 Bad Request; invalid JSON syntax rejected with MALFORMED_JSON',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: adminToken, rawBody: '{invalid-json' }),
      check: (res) => ({
        pass: res.status === 400 && res.json?.error?.code === 'MALFORMED_JSON',
        observed: `HTTP ${res.status}; code=${res.json?.error?.code}`,
      }),
    });

    await recordCase({
      test_id: 'T10',
      test_case: 'Unauthenticated write blocked',
      actor: 'unauthenticated',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 401 Unauthorized; missing Authorization header returns AUTH_HEADER_MISSING',
      run: () => send(baseUrl, 'POST', '/api/listings', { body: fixtures.valid_create_payload }),
      check: (res) => ({
        pass: res.status === 401 && res.json?.error?.code === 'AUTH_HEADER_MISSING',
        observed: `HTTP ${res.status}; code=${res.json?.error?.code}`,
      }),
    });

    await recordCase({
      test_id: 'T11',
      test_case: 'Tampered bearer token rejected',
      actor: 'tampered-token',
      method: 'DELETE',
      urlPath: '/api/listings/LISTING-0001',
      expected: 'HTTP 401 Unauthorized; modified signature returns TOKEN_SIGNATURE_INVALID',
      run: () => send(baseUrl, 'DELETE', '/api/listings/LISTING-0001', { token: `${adminToken.slice(0, -4)}0000` }),
      check: (res) => ({
        pass: res.status === 401 && res.json?.error?.code === 'TOKEN_SIGNATURE_INVALID',
        observed: `HTTP ${res.status}; code=${res.json?.error?.code}`,
      }),
    });

    await recordCase({
      test_id: 'T12',
      test_case: 'Read-only viewer write blocked',
      actor: 'viewer',
      method: 'POST',
      urlPath: '/api/listings',
      expected: 'HTTP 403 Forbidden; viewer role returns FORBIDDEN_READ_ONLY_ROLE',
      run: () => send(baseUrl, 'POST', '/api/listings', { token: viewerToken, body: fixtures.valid_create_payload }),
      check: (res) => ({
        pass: res.status === 403 && res.json?.error?.code === 'FORBIDDEN_READ_ONLY_ROLE',
        observed: `HTTP ${res.status}; code=${res.json?.error?.code}`,
      }),
    });

    await recordCase({
      test_id: 'T13',
      test_case: 'Cross-provider ownership enforced',
      actor: 'provider (Provider A)',
      method: 'DELETE',
      urlPath: '/api/listings/LISTING-0001 (Provider C)',
      expected: 'HTTP 403 Forbidden; Provider A blocked from deleting Provider C listing',
      run: () => send(baseUrl, 'DELETE', '/api/listings/LISTING-0001', { token: providerAToken }),
      check: (res) => ({
        pass: res.status === 403 && res.json?.error?.code === 'FORBIDDEN_PROVIDER_MISMATCH',
        observed: `HTTP ${res.status}; code=${res.json?.error?.code}`,
      }),
    });

    await recordCase({
      test_id: 'T14',
      test_case: 'Admin diagnostics RBAC & preview health',
      actor: 'viewer vs admin + public',
      method: 'GET',
      urlPath: '/api/qa/diagnostics & /api/health',
      expected: 'viewer receives 403; admin receives 200; /api/health returns 200 ready',
      run: async () => {
        const viewerRes = await send(baseUrl, 'GET', '/api/qa/diagnostics', { token: viewerToken });
        const adminRes = await send(baseUrl, 'GET', '/api/qa/diagnostics', { token: adminToken });
        const healthRes = await send(baseUrl, 'GET', '/api/health');
        const uiRes = await send(baseUrl, 'GET', '/');
        return {
          status: adminRes.status,
          headers: uiRes.headers,
          text: uiRes.text,
          json: {
            viewerStatus: viewerRes.status,
            viewerCode: viewerRes.json?.error?.code,
            adminStatus: adminRes.status,
            healthStatus: healthRes.status,
            healthState: healthRes.json?.status,
            uiStatus: uiRes.status,
            cspPresent: Boolean(uiRes.headers.get('content-security-policy')),
            store: adminRes.json?.store,
          },
        };
      },
      check: (res) => {
        const j = res.json;
        const pass =
          j.viewerStatus === 403 &&
          j.adminStatus === 200 &&
          j.healthStatus === 200 &&
          j.healthState === 'ready' &&
          j.uiStatus === 200 &&
          j.cspPresent;
        return {
          pass,
          observed: `viewer=${j.viewerStatus} (${j.viewerCode}), admin=${j.adminStatus}, health=${j.healthStatus} (${j.healthState}), ui=${j.uiStatus}, csp=${j.cspPresent}`,
        };
      },
    });

    // Reset sandbox cleanly
    await send(baseUrl, 'POST', '/api/demo/reset', { token: adminToken });

    fs.mkdirSync(PATHS.qaDir, { recursive: true });

    const headers = ['test_id', 'test_case', 'expected', 'observed', 'pass_fail', 'evidence'];
    const csvOut = toCsv(headers, results);
    fs.writeFileSync(path.join(PATHS.qaDir, 'validation-results.csv'), csvOut, 'utf8');

    const passed = results.filter((r) => r.pass_fail === 'PASS').length;
    const failed = results.length - passed;

    logLines.push('--------------------------------------------------------------------');
    logLines.push(`SUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED`);
    logLines.push('--------------------------------------------------------------------');
    fs.writeFileSync(path.join(PATHS.qaDir, 'qa-test-log.txt'), `${logLines.join('\n')}\n`, 'utf8');

    const summary = {
      generatedAt: runAt,
      nodeVersion: process.version,
      syntheticDataOnly: true,
      totalCases: results.length,
      passed,
      failed,
      previewGateDecision: failed === 0 ? 'GO_FOR_SANDBOX_PREVIEW' : 'HOLD_FIX_FAILURES',
      results,
    };
    fs.writeFileSync(
      path.join(PATHS.qaDir, 'qa-summary.json'),
      `${JSON.stringify(summary, null, 2)}\n`,
      'utf8'
    );

    console.log(`QA run complete: ${passed}/${results.length} PASSED, ${failed} FAILED -> qa/validation-results.csv`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runQa();
