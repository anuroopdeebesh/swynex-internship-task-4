import fs from 'node:fs';
import { PATHS } from './config.js';

export function computeSummary(listings) {
  const byProvider = {};
  const byCategory = {};
  const byStatus = {};
  let sumPrice = 0;
  let minPrice = listings.length > 0 ? listings[0].price : 0;
  let maxPrice = listings.length > 0 ? listings[0].price : 0;

  for (const item of listings) {
    byProvider[item.provider] = (byProvider[item.provider] ?? 0) + 1;
    byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
    byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
    sumPrice += item.price;
    if (item.price < minPrice) minPrice = item.price;
    if (item.price > maxPrice) maxPrice = item.price;
  }

  return {
    totalListings: listings.length,
    byProvider,
    byCategory,
    byStatus,
    priceStats: {
      min: listings.length > 0 ? minPrice : null,
      max: listings.length > 0 ? maxPrice : null,
      average: listings.length > 0 ? Number((sumPrice / listings.length).toFixed(2)) : null,
      total: sumPrice,
    },
  };
}

export class ListingStore {
  constructor(initialRecords) {
    this.baseline = initialRecords.map((item) => ({ ...item }));
    this.records = initialRecords.map((item) => ({ ...item }));
  }

  static fromBaselineFile(filePath = PATHS.baselineJson) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed.records;
    if (!Array.isArray(items)) {
      throw new Error(`Invalid baseline JSON structure in ${filePath}`);
    }
    return new ListingStore(items);
  }

  getAllIds() {
    return new Set(this.records.map((r) => r.listing_id));
  }

  list(filters = {}) {
    return this.records
      .filter((item) => {
        if (filters.provider && item.provider !== filters.provider) return false;
        if (filters.category && item.category !== filters.category) return false;
        if (filters.status && item.status !== filters.status) return false;
        if (typeof filters.minPrice === 'number' && item.price < filters.minPrice) return false;
        if (typeof filters.maxPrice === 'number' && item.price > filters.maxPrice) return false;
        if (filters.search) {
          const q = filters.search.toLowerCase();
          const hit =
            item.listing_id.toLowerCase().includes(q) ||
            item.provider.toLowerCase().includes(q) ||
            item.category.toLowerCase().includes(q) ||
            item.status.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .map((item) => ({ ...item }));
  }

  getById(listingId) {
    const found = this.records.find((r) => r.listing_id === listingId);
    return found ? { ...found } : null;
  }

  create(item) {
    const record = { ...item };
    this.records.push(record);
    return { ...record };
  }

  update(listingId, patch) {
    const index = this.records.findIndex((r) => r.listing_id === listingId);
    if (index === -1) return null;
    const updated = { ...this.records[index], ...patch };
    this.records[index] = updated;
    return { ...updated };
  }

  delete(listingId) {
    const index = this.records.findIndex((r) => r.listing_id === listingId);
    if (index === -1) return null;
    const [removed] = this.records.splice(index, 1);
    return { ...removed };
  }

  resetToBaseline() {
    this.records = this.baseline.map((item) => ({ ...item }));
    return this.records.length;
  }

  summary() {
    return {
      ...computeSummary(this.records),
      baselineCount: this.baseline.length,
    };
  }
}
