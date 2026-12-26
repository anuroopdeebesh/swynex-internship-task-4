import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

export const PATHS = {
  root: ROOT_DIR,
  inputCsv: path.join(ROOT_DIR, 'data', 'input', 'practice-data.csv'),
  inputJson: path.join(ROOT_DIR, 'data', 'input', 'practice-data.json'),
  dataDictionary: path.join(ROOT_DIR, 'data', 'input', 'data-dictionary.csv'),
  validationTemplate: path.join(ROOT_DIR, 'data', 'input', 'validation-template.csv'),
  syntheticFixtures: path.join(ROOT_DIR, 'data', 'synthetic', 'synthetic-test-cases.json'),
  baselineJson: path.join(ROOT_DIR, 'data', 'working', 'listings-baseline.json'),
  baselineSummary: path.join(ROOT_DIR, 'data', 'working', 'baseline-summary.json'),
  publicDir: path.join(ROOT_DIR, 'public'),
  qaDir: path.join(ROOT_DIR, 'qa'),
};

export const DOMAIN_RULES = {
  requiredFields: ['listing_id', 'provider', 'category', 'price', 'status'],
  updatableFields: ['provider', 'category', 'price', 'status'],
  allowedProviders: ['Provider A', 'Provider B', 'Provider C'],
  allowedCategories: ['Electronics', 'Office', 'Home', 'Accessories'],
  allowedStatuses: ['open', 'pending', 'closed'],
  allowedRoles: ['viewer', 'provider', 'admin'],
  priceMin: 1,
  priceMax: 100000,
  listingIdPattern: /^LISTING-\d{4,}$/,
  currencyUnit: 'synthetic_units (unspecified fictional numeric unit in data-dictionary.csv)',
};

export function createConfig(overrides = {}) {
  const port = Number.isInteger(overrides.port)
    ? overrides.port
    : Number.parseInt(process.env.PORT ?? '3000', 10);

  return {
    nodeEnv: overrides.nodeEnv ?? process.env.NODE_ENV ?? 'local-sandbox',
    host: overrides.host ?? process.env.HOST ?? '127.0.0.1',
    port: Number.isNaN(port) ? 3000 : port,
    maxBodyBytes: Number.parseInt(process.env.MAX_BODY_BYTES ?? '65536', 10),
    tokenTtlSeconds: Number.parseInt(process.env.TOKEN_TTL_SECONDS ?? '3600', 10),
    // Never hardcode secrets: generate an ephemeral CSPRNG key at runtime if env var is absent.
    tokenSecret:
      overrides.tokenSecret ??
      (process.env.DEMO_TOKEN_SECRET && process.env.DEMO_TOKEN_SECRET.trim().length >= 16
        ? process.env.DEMO_TOKEN_SECRET.trim()
        : crypto.randomBytes(32).toString('hex')),
  };
}
