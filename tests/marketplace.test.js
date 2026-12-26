import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { PATHS } from '../src/config.js';
import { createApp } from '../src/server.js';
import { validateListingCreate, validateListingUpdate } from '../src/validator.js';

const fixtures = JSON.parse(fs.readFileSync(PATHS.syntheticFixtures, 'utf8'));

describe('Unit: Validator strictness (no silent defaults)', () => {
  it('accepts a valid listing and keeps listing_id as string', () => {
    const res = validateListingCreate(fixtures.valid_create_payload, {
      existingIds: new Set(['LISTING-0001']),
    });
    assert.equal(res.ok, true);
    assert.equal(typeof res.value.listing_id, 'string');
    assert.equal(res.value.listing_id, 'LISTING-0025');
  });

  it('rejects empty/missing values across all 5 required fields', () => {
    const res = validateListingCreate(fixtures.missing_empty_payload);
    assert.equal(res.ok, false);
    assert.equal(res.errors.length, 5);
    assert.ok(res.errors.every((e) => e.code === 'REQUIRED_FIELD_MISSING'));
  });

  it('rejects negative and above-max prices', () => {
    assert.equal(validateListingCreate(fixtures.negative_price_payload).ok, false);
    assert.equal(validateListingCreate(fixtures.price_upper_bound_payload).ok, false);
  });

  it('rejects unknown status, unknown category, and unknown extra fields', () => {
    assert.ok(
      validateListingCreate(fixtures.invalid_status_payload).errors.some((e) => e.code === 'INVALID_STATUS')
    );
    assert.ok(
      validateListingCreate(fixtures.invalid_category_payload).errors.some((e) => e.code === 'INVALID_CATEGORY')
    );
    assert.ok(
      validateListingCreate(fixtures.unknown_field_injection_payload).errors.some(
        (e) => e.code === 'UNKNOWN_FIELD_NOT_ALLOWED'
      )
    );
  });

  it('rejects immutable listing_id edits in PATCH updates', () => {
    const res = validateListingUpdate({ listing_id: 'LISTING-9999', price: 200 });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.code === 'IMMUTABLE_FIELD'));
  });
});

describe('Integration: API invalid input, RBAC, and ownership checks', () => {
  let server;
  let baseUrl;
  let tokens = {};

  async function req(method, path, { token, body, rawBody, contentType } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (rawBody !== undefined) {
      headers['Content-Type'] = contentType ?? 'application/json';
    } else if (body !== undefined) {
      headers['Content-Type'] = contentType ?? 'application/json';
    }
    const response = await fetch(`${baseUrl}${path}`, {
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

  before(async () => {
    const app = createApp({ config: { port: 0, host: '127.0.0.1' } });
    server = app.server;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    tokens.viewer = (await req('POST', '/api/auth/demo-session', { body: { role: 'viewer' } })).json.accessToken;
    tokens.providerA = (
      await req('POST', '/api/auth/demo-session', {
        body: { role: 'provider', providerScope: 'Provider A' },
      })
    ).json.accessToken;
    tokens.providerC = (
      await req('POST', '/api/auth/demo-session', {
        body: { role: 'provider', providerScope: 'Provider C' },
      })
    ).json.accessToken;
    tokens.admin = (await req('POST', '/api/auth/demo-session', { body: { role: 'admin' } })).json.accessToken;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves health check and 24-record baseline', async () => {
    const health = await req('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.baselineCount, 24);
    assert.equal(health.json.syntheticDataOnly, true);

    const list = await req('GET', '/api/listings');
    assert.equal(list.status, 200);
    assert.equal(list.json.count, 24);
  });

  it('rejects unauthenticated and tampered-token write attempts with 401', async () => {
    const unauth = await req('POST', '/api/listings', { body: fixtures.valid_create_payload });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.json.error.code, 'AUTH_HEADER_MISSING');

    const badSig = await req('DELETE', '/api/listings/LISTING-0001', {
      token: `${tokens.admin.slice(0, -4)}xxxx`,
    });
    assert.equal(badSig.status, 401);
    assert.equal(badSig.json.error.code, 'TOKEN_SIGNATURE_INVALID');
  });

  it('rejects viewer write and admin diagnostics requests with 403', async () => {
    const write = await req('POST', '/api/listings', {
      token: tokens.viewer,
      body: fixtures.valid_create_payload,
    });
    assert.equal(write.status, 403);
    assert.equal(write.json.error.code, 'FORBIDDEN_READ_ONLY_ROLE');

    const diag = await req('GET', '/api/qa/diagnostics', { token: tokens.viewer });
    assert.equal(diag.status, 403);
    assert.equal(diag.json.error.code, 'FORBIDDEN_ADMIN_ONLY');
  });

  it('enforces provider ownership on create, update, and delete', async () => {
    const crossCreate = await req('POST', '/api/listings', {
      token: tokens.providerA,
      body: fixtures.cross_provider_create_payload,
    });
    assert.equal(crossCreate.status, 403);
    assert.equal(crossCreate.json.error.code, 'FORBIDDEN_PROVIDER_MISMATCH');

    const crossPatch = await req('PATCH', '/api/listings/LISTING-0001', {
      token: tokens.providerA,
      body: { price: 300 },
    });
    assert.equal(crossPatch.status, 403);

    const crossDelete = await req('DELETE', '/api/listings/LISTING-0001', {
      token: tokens.providerA,
    });
    assert.equal(crossDelete.status, 403);
  });

  it('rejects malformed JSON, unsupported content type, and invalid query filters', async () => {
    const badJson = await req('POST', '/api/listings', {
      token: tokens.admin,
      rawBody: '{"listing_id": "LISTING-9000", bad}',
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.error.code, 'MALFORMED_JSON');

    const badType = await req('POST', '/api/listings', {
      token: tokens.admin,
      rawBody: 'plain text',
      contentType: 'text/plain',
    });
    assert.equal(badType.status, 415);

    const badQuery = await req('GET', '/api/listings?status=notreal&minPrice=500&maxPrice=100');
    assert.equal(badQuery.status, 400);
  });

  it('allows valid admin CRUD and duplicate-ID rejection, then resets cleanly', async () => {
    const created = await req('POST', '/api/listings', {
      token: tokens.admin,
      body: fixtures.valid_create_payload,
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.item.listing_id, 'LISTING-0025');

    const dup = await req('POST', '/api/listings', {
      token: tokens.admin,
      body: fixtures.duplicate_id_payload,
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'DUPLICATE_LISTING_ID');

    const updated = await req('PATCH', '/api/listings/LISTING-0025', {
      token: tokens.providerA,
      body: fixtures.valid_price_update_payload,
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.item.price, 275);
    assert.equal(updated.json.item.status, 'pending');

    const reset = await req('POST', '/api/demo/reset', { token: tokens.admin });
    assert.equal(reset.status, 200);
    assert.equal(reset.json.count, 24);
  });

  it('serves static demo UI with security headers and blocks path traversal', async () => {
    const home = await req('GET', '/');
    assert.equal(home.status, 200);
    assert.ok(home.text.includes('Service Marketplace'));
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.ok(home.headers.get('content-security-policy'));

    const traversal = await req('GET', '/..%2fpackage.json');
    assert.ok(traversal.status === 403 || traversal.status === 404);
  });
});
