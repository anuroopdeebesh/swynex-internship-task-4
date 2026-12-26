import crypto from 'node:crypto';
import { DOMAIN_RULES } from './config.js';

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function sign(data, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Issues a synthetic, expiring HMAC-SHA256 demo token for local/sandbox QA.
 * Uses no passwords or static API keys.
 */
export function issueDemoToken({ role, providerScope }, config) {
  const errors = [];
  if (typeof role !== 'string' || !DOMAIN_RULES.allowedRoles.includes(role)) {
    errors.push({
      field: 'role',
      code: 'INVALID_ROLE',
      message: `role must be one of: ${DOMAIN_RULES.allowedRoles.join(', ')}.`,
    });
  }

  let normalizedScope = null;
  if (role === 'provider') {
    if (typeof providerScope !== 'string' || !DOMAIN_RULES.allowedProviders.includes(providerScope)) {
      errors.push({
        field: 'providerScope',
        code: 'INVALID_PROVIDER_SCOPE',
        message: `provider role requires providerScope in: ${DOMAIN_RULES.allowedProviders.join(', ')}.`,
      });
    } else {
      normalizedScope = providerScope;
    }
  } else if (providerScope !== undefined && providerScope !== null && providerScope !== '') {
    errors.push({
      field: 'providerScope',
      code: 'UNEXPECTED_PROVIDER_SCOPE',
      message: 'providerScope is only accepted for the provider role.',
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'SYNTH-DEMO' }));
  const payload = {
    sub: role === 'provider' ? `synthetic-${normalizedScope.toLowerCase().replace(/\s+/g, '-')}` : `synthetic-${role}`,
    role,
    providerScope: normalizedScope,
    iat: nowSec,
    exp: nowSec + config.tokenTtlSeconds,
    synthetic: true,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = sign(`${header}.${encodedPayload}`, config.tokenSecret);

  return {
    ok: true,
    token: `${header}.${encodedPayload}.${signature}`,
    session: payload,
  };
}

export function verifyDemoToken(authHeader, config) {
  if (!authHeader || typeof authHeader !== 'string') {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_HEADER_MISSING',
      message: 'Authorization: Bearer <synthetic-token> header is required.',
    };
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_HEADER_MALFORMED',
      message: 'Authorization header must use the Bearer scheme.',
    };
  }

  const parts = match[1].trim().split('.');
  if (parts.length !== 3) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_MALFORMED',
      message: 'Synthetic bearer token format is invalid.',
    };
  }

  const [headerB64, payloadB64, providedSig] = parts;
  const expectedSig = sign(`${headerB64}.${payloadB64}`, config.tokenSecret);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_SIGNATURE_INVALID',
      message: 'Token signature verification failed.',
    };
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_PAYLOAD_INVALID',
      message: 'Token payload could not be decoded.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || nowSec >= payload.exp) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_EXPIRED',
      message: 'Synthetic bearer token has expired.',
    };
  }

  if (!DOMAIN_RULES.allowedRoles.includes(payload.role)) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_ROLE_INVALID',
      message: 'Token contains an unrecognized role.',
    };
  }

  return { ok: true, session: payload };
}

/**
 * Authorization policy for listing mutations and admin endpoints.
 */
export function authorizeAction(session, action, targetProvider = null) {
  if (!session) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Authentication is required for this action.',
    };
  }

  if (action === 'admin:diagnostics' || action === 'demo:reset') {
    if (session.role === 'admin') return { ok: true };
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_ADMIN_ONLY',
      message: `Role "${session.role}" is not authorized for ${action}. Admin role required.`,
    };
  }

  if (action === 'listing:create' || action === 'listing:update' || action === 'listing:delete') {
    if (session.role === 'admin') return { ok: true };
    if (session.role === 'viewer') {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_READ_ONLY_ROLE',
        message: 'Role "viewer" has read-only access and cannot modify listings.',
      };
    }
    if (session.role === 'provider') {
      if (targetProvider !== null && session.providerScope !== targetProvider) {
        return {
          ok: false,
          status: 403,
          code: 'FORBIDDEN_PROVIDER_MISMATCH',
          message: `Provider token scoped to "${session.providerScope}" cannot modify listings owned by "${targetProvider}".`,
        };
      }
      return { ok: true };
    }
  }

  return {
    ok: false,
    status: 403,
    code: 'FORBIDDEN',
    message: 'You are not authorized to perform this action.',
  };
}
