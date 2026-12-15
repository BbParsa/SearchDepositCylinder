import { describe, expect, it } from 'vitest';
import {
  buildFtsMatchQuery,
  hasActiveFilters,
  resolveSortClause,
  toSafeGlobPrefix,
} from '../src/search';

describe('search helpers', () => {
  it('sanitizes FTS5 queries safely across punctuation and Thai text', () => {
    expect(buildFtsMatchQuery('บจ.ธนโรจน์ 800122')).toBe('"บจ"* AND "ธนโรจน์"* AND "800122"*');
    expect(buildFtsMatchQuery('ขส.1 (4000-123)')).toBe('"ขส"* AND "1"* AND "4000"* AND "123"*');
    expect(buildFtsMatchQuery('***---')).toBeNull();
  });

  it('builds safe GLOB prefix patterns only for alphanumeric SAP tokens', () => {
    expect(toSafeGlobPrefix('4000014329')).toBe('4000014329*');
    expect(toSafeGlobPrefix('H140')).toBe('H140*');
    expect(toSafeGlobPrefix('บจ.ธนโรจน์')).toBeNull();
    expect(toSafeGlobPrefix('4000*')).toBeNull();
  });

  it('whitelists sort columns to prevent SQL injection', () => {
    expect(resolveSortClause('total_amount', 'asc')).toBe(
      'd.total_amount ASC, d.posting_date_iso DESC, d.id DESC'
    );
    expect(resolveSortClause('DROP TABLE deposits;--', 'desc')).toBe(
      'd.posting_date_iso DESC, d.id DESC'
    );
  });

  it('detects active filters accurately', () => {
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ openingMode: 'all' })).toBe(false);
    expect(hasActiveFilters({ q: '10002049' })).toBe(true);
    expect(hasActiveFilters({ onlyReturn: true })).toBe(true);
  });
});
