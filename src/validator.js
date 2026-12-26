import { DOMAIN_RULES } from './config.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function addError(errors, field, code, message) {
  errors.push({ field, code, message });
}

export function validateListingIdParam(id) {
  if (typeof id !== 'string' || !DOMAIN_RULES.listingIdPattern.test(id)) {
    return {
      ok: false,
      errors: [
        {
          field: 'listing_id',
          code: 'INVALID_LISTING_ID_FORMAT',
          message: 'listing_id must be text matching LISTING-XXXX (4+ digits).',
        },
      ],
    };
  }
  return { ok: true, value: id };
}

function validatePriceValue(rawPrice, errors) {
  if (rawPrice === undefined || rawPrice === null || rawPrice === '') {
    addError(errors, 'price', 'REQUIRED_FIELD_MISSING', 'price is required and cannot be empty.');
    return null;
  }
  if (typeof rawPrice !== 'number' || !Number.isFinite(rawPrice)) {
    addError(
      errors,
      'price',
      'INVALID_PRICE_TYPE',
      'price must be a finite number (strings, booleans, NaN, and Infinity are rejected).'
    );
    return null;
  }
  if (rawPrice < DOMAIN_RULES.priceMin || rawPrice > DOMAIN_RULES.priceMax) {
    addError(
      errors,
      'price',
      'PRICE_OUT_OF_RANGE',
      `price must be between ${DOMAIN_RULES.priceMin} and ${DOMAIN_RULES.priceMax}.`
    );
    return null;
  }
  return Number(rawPrice);
}

function validateEnumField(field, value, allowed, errors, required = true) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) {
      addError(errors, field, 'REQUIRED_FIELD_MISSING', `${field} is required and cannot be empty.`);
    }
    return null;
  }
  if (typeof value !== 'string') {
    addError(errors, field, 'INVALID_FIELD_TYPE', `${field} must be a string.`);
    return null;
  }
  const trimmed = value.trim();
  if (!allowed.includes(trimmed)) {
    addError(
      errors,
      field,
      `INVALID_${field.toUpperCase()}`,
      `${field} "${trimmed}" is not allowed. Allowed values: ${allowed.join(', ')}.`
    );
    return null;
  }
  return trimmed;
}

/**
 * Strictly validates a full listing payload without silently replacing missing values.
 */
export function validateListingCreate(payload, options = {}) {
  const errors = [];
  const existingIds = options.existingIds instanceof Set ? options.existingIds : new Set();

  if (!isPlainObject(payload)) {
    addError(errors, 'body', 'INVALID_PAYLOAD_TYPE', 'Request body must be a JSON object.');
    return { ok: false, errors };
  }

  // Reject unexpected fields to prevent mass assignment (e.g., isAdmin: true).
  const allowedSet = new Set(DOMAIN_RULES.requiredFields);
  for (const key of Object.keys(payload)) {
    if (!allowedSet.has(key)) {
      addError(
        errors,
        key,
        'UNKNOWN_FIELD_NOT_ALLOWED',
        `Unexpected field "${key}" is not permitted.`
      );
    }
  }

  // listing_id: required synthetic text identifier
  let listingId = null;
  const rawId = payload.listing_id;
  if (rawId === undefined || rawId === null || (typeof rawId === 'string' && rawId.trim() === '')) {
    addError(errors, 'listing_id', 'REQUIRED_FIELD_MISSING', 'listing_id is required and cannot be empty.');
  } else if (typeof rawId !== 'string') {
    addError(errors, 'listing_id', 'INVALID_FIELD_TYPE', 'listing_id must be preserved as a text string.');
  } else {
    const trimmedId = rawId.trim();
    if (!DOMAIN_RULES.listingIdPattern.test(trimmedId)) {
      addError(
        errors,
        'listing_id',
        'INVALID_LISTING_ID_FORMAT',
        'listing_id must match format LISTING-XXXX (e.g., LISTING-0025).'
      );
    } else if (existingIds.has(trimmedId)) {
      addError(
        errors,
        'listing_id',
        'DUPLICATE_LISTING_ID',
        `listing_id "${trimmedId}" already exists.`
      );
    } else {
      listingId = trimmedId;
    }
  }

  const provider = validateEnumField('provider', payload.provider, DOMAIN_RULES.allowedProviders, errors);
  const category = validateEnumField('category', payload.category, DOMAIN_RULES.allowedCategories, errors);
  const price = validatePriceValue(payload.price, errors);
  const status = validateEnumField('status', payload.status, DOMAIN_RULES.allowedStatuses, errors);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      listing_id: listingId,
      provider,
      category,
      price,
      status,
    },
  };
}

/**
 * Strictly validates a partial update (PATCH) payload.
 */
export function validateListingUpdate(payload) {
  const errors = [];

  if (!isPlainObject(payload)) {
    addError(errors, 'body', 'INVALID_PAYLOAD_TYPE', 'Request body must be a JSON object.');
    return { ok: false, errors };
  }

  const keys = Object.keys(payload);
  if (keys.length === 0) {
    addError(errors, 'body', 'EMPTY_UPDATE_PAYLOAD', 'At least one updatable field is required.');
    return { ok: false, errors };
  }

  const allowedSet = new Set(DOMAIN_RULES.updatableFields);
  for (const key of keys) {
    if (key === 'listing_id') {
      addError(errors, 'listing_id', 'IMMUTABLE_FIELD', 'listing_id cannot be modified after creation.');
    } else if (!allowedSet.has(key)) {
      addError(errors, key, 'UNKNOWN_FIELD_NOT_ALLOWED', `Unexpected field "${key}" is not permitted.`);
    }
  }

  const value = {};
  if ('provider' in payload) {
    const provider = validateEnumField('provider', payload.provider, DOMAIN_RULES.allowedProviders, errors);
    if (provider !== null) value.provider = provider;
  }
  if ('category' in payload) {
    const category = validateEnumField('category', payload.category, DOMAIN_RULES.allowedCategories, errors);
    if (category !== null) value.category = category;
  }
  if ('price' in payload) {
    const price = validatePriceValue(payload.price, errors);
    if (price !== null) value.price = price;
  }
  if ('status' in payload) {
    const status = validateEnumField('status', payload.status, DOMAIN_RULES.allowedStatuses, errors);
    if (status !== null) value.status = status;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value };
}

/**
 * Validates GET /api/listings query filters.
 */
export function validateQueryFilters(searchParams) {
  const errors = [];
  const filters = {};

  const provider = searchParams.get('provider');
  if (provider !== null && provider !== '') {
    if (!DOMAIN_RULES.allowedProviders.includes(provider)) {
      addError(errors, 'provider', 'INVALID_FILTER_PROVIDER', `Unknown provider filter "${provider}".`);
    } else {
      filters.provider = provider;
    }
  }

  const category = searchParams.get('category');
  if (category !== null && category !== '') {
    if (!DOMAIN_RULES.allowedCategories.includes(category)) {
      addError(errors, 'category', 'INVALID_FILTER_CATEGORY', `Unknown category filter "${category}".`);
    } else {
      filters.category = category;
    }
  }

  const status = searchParams.get('status');
  if (status !== null && status !== '') {
    if (!DOMAIN_RULES.allowedStatuses.includes(status)) {
      addError(errors, 'status', 'INVALID_FILTER_STATUS', `Unknown status filter "${status}".`);
    } else {
      filters.status = status;
    }
  }

  const minPriceRaw = searchParams.get('minPrice');
  if (minPriceRaw !== null && minPriceRaw !== '') {
    const minPrice = Number(minPriceRaw);
    if (!Number.isFinite(minPrice) || minPrice < 0) {
      addError(errors, 'minPrice', 'INVALID_FILTER_PRICE', 'minPrice must be a non-negative number.');
    } else {
      filters.minPrice = minPrice;
    }
  }

  const maxPriceRaw = searchParams.get('maxPrice');
  if (maxPriceRaw !== null && maxPriceRaw !== '') {
    const maxPrice = Number(maxPriceRaw);
    if (!Number.isFinite(maxPrice) || maxPrice < 0) {
      addError(errors, 'maxPrice', 'INVALID_FILTER_PRICE', 'maxPrice must be a non-negative number.');
    } else {
      filters.maxPrice = maxPrice;
    }
  }

  if (
    typeof filters.minPrice === 'number' &&
    typeof filters.maxPrice === 'number' &&
    filters.minPrice > filters.maxPrice
  ) {
    addError(errors, 'priceRange', 'INVALID_PRICE_RANGE', 'minPrice cannot exceed maxPrice.');
  }

  const search = searchParams.get('search');
  if (search !== null && search.trim() !== '') {
    if (search.trim().length > 64) {
      addError(errors, 'search', 'SEARCH_TOO_LONG', 'search filter cannot exceed 64 characters.');
    } else {
      filters.search = search.trim();
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, filters };
}
