import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DOMAIN_RULES, PATHS } from './config.js';
import { parseCsv } from './csv.js';
import { computeSummary } from './store.js';
import { validateListingCreate } from './validator.js';

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function buildBaseline() {
  const csvRaw = fs.readFileSync(PATHS.inputCsv, 'utf8');
  const jsonRaw = fs.readFileSync(PATHS.inputJson, 'utf8');
  const { headers, records: csvRecords } = parseCsv(csvRaw);
  const jsonRecords = JSON.parse(jsonRaw);

  const expectedHeaders = DOMAIN_RULES.requiredFields;
  if (JSON.stringify(headers) !== JSON.stringify(expectedHeaders)) {
    throw new Error(
      `Header mismatch in practice-data.csv. Expected ${expectedHeaders.join(',')}, got ${headers.join(',')}`
    );
  }

  const seenIds = new Set();
  const validRecords = [];
  const rejectedRecords = [];

  for (let i = 0; i < csvRecords.length; i += 1) {
    const raw = csvRecords[i];
    // Preserve missing/empty values strictly: only convert non-empty valid numeric strings.
    const priceRaw = raw.price;
    const parsedPrice =
      priceRaw === '' || priceRaw === null || priceRaw === undefined
        ? ''
        : Number.isFinite(Number(priceRaw))
          ? Number(priceRaw)
          : priceRaw;

    const candidate = {
      listing_id: raw.listing_id, // preserved as text
      provider: raw.provider,
      category: raw.category,
      price: parsedPrice,
      status: raw.status,
    };

    const result = validateListingCreate(candidate, { existingIds: seenIds });
    if (result.ok) {
      seenIds.add(result.value.listing_id);
      validRecords.push(result.value);
    } else {
      rejectedRecords.push({ row: i + 2, raw, errors: result.errors });
    }
  }

  const parityMatch = JSON.stringify(validRecords) === JSON.stringify(jsonRecords);
  if (!parityMatch) {
    throw new Error('Parity check failed between practice-data.csv and practice-data.json');
  }

  const workingDir = path.dirname(PATHS.baselineJson);
  fs.mkdirSync(workingDir, { recursive: true });

  const baselinePayload = {
    _meta: {
      label: 'SYNTHETIC WORKING BASELINE — Reconstructed from data/input/practice-data.csv',
      generatedAt: new Date().toISOString(),
      sourceFile: 'data/input/practice-data.csv',
      sourceSha256: sha256File(PATHS.inputCsv),
      fields: expectedHeaders,
      notes: 'All listing_id values preserved as text. Zero silent replacement of missing values.',
    },
    records: validRecords,
  };

  const summaryPayload = {
    _meta: baselinePayload._meta,
    inputCsvRecords: csvRecords.length,
    inputJsonRecords: jsonRecords.length,
    csvJsonParity: parityMatch,
    validBaselineRecords: validRecords.length,
    rejectedRecordsCount: rejectedRecords.length,
    rejectedRecords,
    missingValuesCount: 0,
    stats: computeSummary(validRecords),
  };

  fs.writeFileSync(PATHS.baselineJson, `${JSON.stringify(baselinePayload, null, 2)}\n`, 'utf8');
  fs.writeFileSync(PATHS.baselineSummary, `${JSON.stringify(summaryPayload, null, 2)}\n`, 'utf8');

  console.log(
    `Baseline built successfully: ${validRecords.length} valid records, ${rejectedRecords.length} rejected, CSV/JSON parity=${parityMatch}`
  );
}

buildBaseline();
