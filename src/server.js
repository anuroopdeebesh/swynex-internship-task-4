import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { authorizeAction, issueDemoToken, verifyDemoToken } from './auth.js';
import { createConfig, DOMAIN_RULES, PATHS } from './config.js';
import { ListingStore } from './store.js';
import {
  validateListingCreate,
  validateListingIdParam,
  validateListingUpdate,
  validateQueryFilters,
} from './validator.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

function sendError(res, statusCode, code, message, errors = []) {
  sendJson(res, statusCode, {
    ok: false,
    error: {
      code,
      message,
      ...(errors.length > 0 ? { details: errors } : {}),
    },
  });
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      reject({
        status: 415,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
      return;
    }

    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        req.destroy();
        reject({
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: `Request body exceeds maximum size of ${maxBytes} bytes.`,
        });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') {
        reject({
          status: 400,
          code: 'EMPTY_JSON_BODY',
          message: 'Request body cannot be empty.',
        });
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject({
          status: 400,
          code: 'MALFORMED_JSON',
          message: 'Request body contains invalid JSON syntax.',
        });
      }
    });

    req.on('error', () => {
      reject({
        status: 400,
        code: 'REQUEST_READ_ERROR',
        message: 'Failed to read request body.',
      });
    });
  });
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PATHS.publicDir, `.${safePath}`);
  if (!resolved.startsWith(PATHS.publicDir + path.sep) && resolved !== PATHS.publicDir) {
    sendError(res, 403, 'FORBIDDEN_PATH', 'Path traversal is not allowed.');
    return;
  }

  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    sendError(res, 404, 'ROUTE_NOT_FOUND', `Resource "${pathname}" was not found.`);
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const content = fs.readFileSync(resolved);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': content.length,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'none'",
  });
  res.end(content);
}

export function createApp(options = {}) {
  const config = createConfig(options.config);
  const store = options.store ?? ListingStore.fromBaselineFile();
  const startedAt = new Date().toISOString();

  function requireAuth(req, res) {
    const verification = verifyDemoToken(req.headers.authorization, config);
    if (!verification.ok) {
      sendError(res, verification.status, verification.code, verification.message);
      return null;
    }
    return verification.session;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = url.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    try {
      // --- Health & preview readiness ---
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          status: 'ready',
          service: 'swynex-task04-marketplace-qa',
          environment: config.nodeEnv,
          syntheticDataOnly: true,
          baselineCount: store.baseline.length,
          currentCount: store.records.length,
          startedAt,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // --- Synthetic demo session issuer (sandbox only; no passwords/API keys) ---
      if (pathname === '/api/auth/demo-session' && method === 'POST') {
        let body;
        try {
          body = await readJsonBody(req, config.maxBodyBytes);
        } catch (err) {
          sendError(res, err.status, err.code, err.message);
          return;
        }
        const issued = issueDemoToken(body ?? {}, config);
        if (!issued.ok) {
          sendError(res, 422, 'INVALID_SESSION_REQUEST', 'Invalid demo session request.', issued.errors);
          return;
        }
        sendJson(res, 200, {
          ok: true,
          warning: 'SYNTHETIC DEMO TOKEN ONLY — replace with real IdP/auth before production.',
          tokenType: 'Bearer',
          accessToken: issued.token,
          session: issued.session,
        });
        return;
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const session = requireAuth(req, res);
        if (!session) return;
        sendJson(res, 200, { ok: true, session });
        return;
      }

      // --- Public read routes (validated filters) ---
      if (pathname === '/api/summary' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          syntheticDataOnly: true,
          currencyUnit: DOMAIN_RULES.currencyUnit,
          ...store.summary(),
        });
        return;
      }

      if (pathname === '/api/listings' && method === 'GET') {
        const filterCheck = validateQueryFilters(url.searchParams);
        if (!filterCheck.ok) {
          sendError(res, 400, 'INVALID_QUERY_FILTERS', 'One or more query filters are invalid.', filterCheck.errors);
          return;
        }
        const items = store.list(filterCheck.filters);
        sendJson(res, 200, {
          ok: true,
          syntheticDataOnly: true,
          count: items.length,
          total: store.records.length,
          filters: filterCheck.filters,
          items,
        });
        return;
      }

      // --- Protected create route ---
      if (pathname === '/api/listings' && method === 'POST') {
        const session = requireAuth(req, res);
        if (!session) return;

        const roleCheck = authorizeAction(session, 'listing:create');
        if (!roleCheck.ok) {
          sendError(res, roleCheck.status, roleCheck.code, roleCheck.message);
          return;
        }

        let body;
        try {
          body = await readJsonBody(req, config.maxBodyBytes);
        } catch (err) {
          sendError(res, err.status, err.code, err.message);
          return;
        }

        const validation = validateListingCreate(body, { existingIds: store.getAllIds() });
        if (!validation.ok) {
          const isDuplicate = validation.errors.some((e) => e.code === 'DUPLICATE_LISTING_ID');
          sendError(
            res,
            isDuplicate ? 409 : 422,
            isDuplicate ? 'DUPLICATE_LISTING_ID' : 'VALIDATION_FAILED',
            isDuplicate ? 'A listing with that listing_id already exists.' : 'Listing payload failed validation.',
            validation.errors
          );
          return;
        }

        const ownerCheck = authorizeAction(session, 'listing:create', validation.value.provider);
        if (!ownerCheck.ok) {
          sendError(res, ownerCheck.status, ownerCheck.code, ownerCheck.message);
          return;
        }

        const created = store.create(validation.value);
        sendJson(res, 201, { ok: true, syntheticDataOnly: true, item: created });
        return;
      }

      // --- Single listing routes ---
      const listingMatch = pathname.match(/^\/api\/listings\/([^/]+)$/);
      if (listingMatch) {
        const rawId = decodeURIComponent(listingMatch[1]);
        const idCheck = validateListingIdParam(rawId);

        if (method === 'GET') {
          if (!idCheck.ok) {
            sendError(res, 400, 'INVALID_LISTING_ID_FORMAT', 'Invalid listing_id format.', idCheck.errors);
            return;
          }
          const found = store.getById(idCheck.value);
          if (!found) {
            sendError(res, 404, 'LISTING_NOT_FOUND', `Listing "${idCheck.value}" was not found.`);
            return;
          }
          sendJson(res, 200, { ok: true, syntheticDataOnly: true, item: found });
          return;
        }

        if (method === 'PATCH') {
          const session = requireAuth(req, res);
          if (!session) return;

          const roleCheck = authorizeAction(session, 'listing:update');
          if (!roleCheck.ok) {
            sendError(res, roleCheck.status, roleCheck.code, roleCheck.message);
            return;
          }

          if (!idCheck.ok) {
            sendError(res, 400, 'INVALID_LISTING_ID_FORMAT', 'Invalid listing_id format.', idCheck.errors);
            return;
          }
          const existing = store.getById(idCheck.value);
          if (!existing) {
            sendError(res, 404, 'LISTING_NOT_FOUND', `Listing "${idCheck.value}" was not found.`);
            return;
          }

          const ownerCheck = authorizeAction(session, 'listing:update', existing.provider);
          if (!ownerCheck.ok) {
            sendError(res, ownerCheck.status, ownerCheck.code, ownerCheck.message);
            return;
          }

          let body;
          try {
            body = await readJsonBody(req, config.maxBodyBytes);
          } catch (err) {
            sendError(res, err.status, err.code, err.message);
            return;
          }

          const validation = validateListingUpdate(body);
          if (!validation.ok) {
            sendError(res, 422, 'VALIDATION_FAILED', 'Update payload failed validation.', validation.errors);
            return;
          }

          if (validation.value.provider && validation.value.provider !== existing.provider) {
            const targetCheck = authorizeAction(session, 'listing:update', validation.value.provider);
            if (!targetCheck.ok) {
              sendError(res, targetCheck.status, targetCheck.code, targetCheck.message);
              return;
            }
          }

          const updated = store.update(idCheck.value, validation.value);
          sendJson(res, 200, { ok: true, syntheticDataOnly: true, item: updated });
          return;
        }

        if (method === 'DELETE') {
          const session = requireAuth(req, res);
          if (!session) return;

          const roleCheck = authorizeAction(session, 'listing:delete');
          if (!roleCheck.ok) {
            sendError(res, roleCheck.status, roleCheck.code, roleCheck.message);
            return;
          }

          if (!idCheck.ok) {
            sendError(res, 400, 'INVALID_LISTING_ID_FORMAT', 'Invalid listing_id format.', idCheck.errors);
            return;
          }
          const existing = store.getById(idCheck.value);
          if (!existing) {
            sendError(res, 404, 'LISTING_NOT_FOUND', `Listing "${idCheck.value}" was not found.`);
            return;
          }

          const ownerCheck = authorizeAction(session, 'listing:delete', existing.provider);
          if (!ownerCheck.ok) {
            sendError(res, ownerCheck.status, ownerCheck.code, ownerCheck.message);
            return;
          }

          const deleted = store.delete(idCheck.value);
          sendJson(res, 200, { ok: true, syntheticDataOnly: true, deleted });
          return;
        }

        sendError(res, 405, 'METHOD_NOT_ALLOWED', `Method ${method} is not allowed for ${pathname}.`);
        return;
      }

      // --- Admin-only demo reset & QA diagnostics ---
      if (pathname === '/api/demo/reset' && method === 'POST') {
        const session = requireAuth(req, res);
        if (!session) return;
        const authCheck = authorizeAction(session, 'demo:reset');
        if (!authCheck.ok) {
          sendError(res, authCheck.status, authCheck.code, authCheck.message);
          return;
        }
        const count = store.resetToBaseline();
        sendJson(res, 200, { ok: true, message: 'Store reset to 24-record synthetic baseline.', count });
        return;
      }

      if (pathname === '/api/qa/diagnostics' && method === 'GET') {
        const session = requireAuth(req, res);
        if (!session) return;
        const authCheck = authorizeAction(session, 'admin:diagnostics');
        if (!authCheck.ok) {
          sendError(res, authCheck.status, authCheck.code, authCheck.message);
          return;
        }
        sendJson(res, 200, {
          ok: true,
          environment: config.nodeEnv,
          syntheticDataOnly: true,
          rules: {
            requiredFields: DOMAIN_RULES.requiredFields,
            allowedProviders: DOMAIN_RULES.allowedProviders,
            allowedCategories: DOMAIN_RULES.allowedCategories,
            allowedStatuses: DOMAIN_RULES.allowedStatuses,
            priceMin: DOMAIN_RULES.priceMin,
            priceMax: DOMAIN_RULES.priceMax,
            listingIdPattern: DOMAIN_RULES.listingIdPattern.source,
          },
          store: {
            baselineCount: store.baseline.length,
            currentCount: store.records.length,
          },
        });
        return;
      }

      // Unknown API endpoint
      if (pathname.startsWith('/api/')) {
        sendError(res, 404, 'API_ROUTE_NOT_FOUND', `API endpoint "${method} ${pathname}" was not found.`);
        return;
      }

      // Static Demo UI
      if (method === 'GET' || method === 'HEAD') {
        serveStatic(req, res, pathname);
        return;
      }

      sendError(res, 405, 'METHOD_NOT_ALLOWED', `Method ${method} is not allowed.`);
    } catch (err) {
      console.error('Unhandled server error:', err);
      sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.');
    }
  });

  return { server, config, store };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const { server, config } = createApp();
  server.listen(config.port, config.host, () => {
    console.log(
      `[SYNTHETIC SANDBOX] Service Marketplace Demo & QA API listening at http://${config.host}:${config.port}`
    );
  });
}
