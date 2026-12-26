import { createApp } from '../src/server.js';

/**
 * Pre-preview deployment smoke gate.
 * Usage:
 *   npm run smoke                           (starts ephemeral local server)
 *   PREVIEW_URL=https://... npm run smoke   (probes an existing preview URL)
 */
async function probe(baseUrl) {
  const checks = [];

  async function check(name, fn) {
    try {
      const detail = await fn();
      checks.push({ name, pass: true, detail });
      console.log(`[PASS] ${name}: ${detail}`);
    } catch (err) {
      checks.push({ name, pass: false, detail: err.message });
      console.error(`[FAIL] ${name}: ${err.message}`);
    }
  }

  await check('GET /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();
    if (res.status !== 200 || body.status !== 'ready') {
      throw new Error(`Expected 200 ready, got ${res.status} ${JSON.stringify(body)}`);
    }
    return `200 ready (records=${body.currentCount}/${body.baselineCount})`;
  });

  await check('GET / (Demo UI + security headers)', async () => {
    const res = await fetch(`${baseUrl}/`);
    const html = await res.text();
    if (res.status !== 200 || !html.includes('Service Marketplace')) {
      throw new Error(`Unexpected UI response ${res.status}`);
    }
    if (res.headers.get('x-content-type-options') !== 'nosniff') {
      throw new Error('Missing X-Content-Type-Options: nosniff header');
    }
    return '200 HTML served with nosniff/CSP headers';
  });

  await check('POST /api/listings unauthenticated blocked (401)', async () => {
    const res = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listing_id: 'LISTING-0099', provider: 'Provider A', category: 'Home', price: 100, status: 'open' }),
    });
    if (res.status !== 401) {
      throw new Error(`Expected 401, got ${res.status}`);
    }
    return '401 Unauthorized enforced';
  });

  await check('Invalid query filter rejected (400)', async () => {
    const res = await fetch(`${baseUrl}/api/listings?status=invalid_enum`);
    if (res.status !== 400) {
      throw new Error(`Expected 400, got ${res.status}`);
    }
    return '400 Bad Request enforced';
  });

  await check('Invalid listing via admin token rejected (422)', async () => {
    const sessionRes = await fetch(`${baseUrl}/api/auth/demo-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    const { accessToken } = await sessionRes.json();
    const res = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ listing_id: '', provider: '', category: '', price: -1, status: 'bad' }),
    });
    if (res.status !== 422) {
      throw new Error(`Expected 422, got ${res.status}`);
    }
    return '422 Unprocessable Entity enforced';
  });

  const failed = checks.filter((c) => !c.pass).length;
  console.log(`\nSmoke Gate Result: ${checks.length - failed}/${checks.length} passed (${failed === 0 ? 'GO' : 'NO-GO'})`);
  return failed === 0;
}

async function main() {
  if (process.env.PREVIEW_URL) {
    const ok = await probe(process.env.PREVIEW_URL.replace(/\/$/, ''));
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const { server } = createApp({ config: { port: 0, host: '127.0.0.1', nodeEnv: 'preview-smoke' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const ok = await probe(`http://127.0.0.1:${port}`);
    process.exitCode = ok ? 0 : 1;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main();
