import { describe, expect, it } from 'vitest';
import {
  buildFtsMatchQuery,
  hasActiveFilters,
  resolveSortClause,
  toSafeGlobPrefix,
} from '../src/search';

describe('search helpers', () => {
  it('sanitizes FTS5 queries and blocks standalone stopwords', () => {
    expect(buildFtsMatchQuery('บจ.ธนโรจน์ 800122')).toBe('"บจ"* AND "ธนโรจน์"* AND "800122"*');
    expect(buildFtsMatchQuery('ขส.1 (4000-123)')).toBe('"ขส"* AND "1"* AND "4000"* AND "123"*');
    expect(buildFtsMatchQuery('บจ.')).toBeNull();
    expect(buildFtsMatchQuery('***---')).toBeNull();
  });

  it('builds safe GLOB prefix patterns only for >= 6-char alphanumeric SAP tokens', () => {
    expect(toSafeGlobPrefix('4000014329')).toBe('4000014329*');
    expect(toSafeGlobPrefix('850101')).toBe('850101*');
    expect(toSafeGlobPrefix('400')).toBeNull();
    expect(toSafeGlobPrefix('H140')).toBeNull();
    expect(toSafeGlobPrefix('บจ.ธนโรจน์')).toBeNull();
    expect(toSafeGlobPrefix('400001*')).toBeNull();
  });

  it('whitelists sort columns to prevent SQL injection', () => {
    expect(resolveSortClause('total_amount', 'asc')).toBe(
      'd.total_amount ASC, d.posting_date_iso ASC, d.id ASC'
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
