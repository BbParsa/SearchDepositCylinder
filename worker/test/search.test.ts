import { describe, expect, it } from 'vitest';
import {
  buildFtsMatchQuery,
  hasActiveFilters,
  isBroadStopwordQuery,
  resolveSortClause,
  toPrefixRange,
  toSafeGlobPrefix,
  tryFastSummaryLookup,
} from '../src/search';

describe('search helpers', () => {
  it('sanitizes FTS5 queries and blocks standalone stopwords', () => {
    expect(buildFtsMatchQuery('บจ.ธนโรจน์ 800122')).toBe('"บจ"* AND "ธนโรจน์"* AND "800122"*');
    expect(buildFtsMatchQuery('ขส.1 (4000-123)')).toBe('"ขส"* AND "1"* AND "4000"* AND "123"*');
    expect(buildFtsMatchQuery('จิทจี วาล์วมือหมุน')).toBe('"จิทจี"*');
    expect(buildFtsMatchQuery('บจ.')).toBeNull();
    expect(buildFtsMatchQuery('วาล์วมือหมุน')).toBeNull();
    expect(buildFtsMatchQuery('ค่ามัดจำถังก๊าซ 15 กก')).toBeNull();
    expect(buildFtsMatchQuery('***---')).toBeNull();
  });

  it('detects pure broad stopword queries', () => {
    expect(isBroadStopwordQuery('วาล์วมือหมุน')).toBe(true);
    expect(isBroadStopwordQuery('ค่ามัดจำถังก๊าซ 4กก')).toBe(true);
    expect(isBroadStopwordQuery('15')).toBe(true);
    expect(isBroadStopwordQuery('จิทจี วาล์วมือหมุน')).toBe(false);
    expect(isBroadStopwordQuery('4000014329')).toBe(false);
    expect(isBroadStopwordQuery('')).toBe(false);
  });

  it('queries filter_cube for multi-filter combinations', async () => {
    let executedSql = '';
    let boundArgs: unknown[] = [];
    const mockDb = {
      prepare(sql: string) {
        executedSql = sql;
        return {
          bind(...args: unknown[]) {
            boundArgs = args;
            return {
              async first<T>() {
                return {
                  count: 57562,
                  total_qty: 1200000,
                  total_amount: -95000000,
                  opening_count: 0,
                } as T;
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const res = await tryFastSummaryLookup(mockDb, {
      salesDivision: 'ขภ.',
      year: '2024',
      onlyReturn: true,
    });
    expect(executedSql).toContain('FROM filter_cube');
    expect(executedSql).toContain('has_return = 1');
    expect(boundArgs).toEqual(['ขภ.', '2024']);
    expect(res).toEqual({
      count: 57562,
      total_qty: 1200000,
      total_amount: -95000000,
      opening_count: 0,
    });
  });

  it('builds safe GLOB prefix patterns only for >= 6-char alphanumeric SAP tokens', () => {
    expect(toSafeGlobPrefix('4000014329')).toBe('4000014329*');
    expect(toSafeGlobPrefix('850101')).toBe('850101*');
    expect(toSafeGlobPrefix('400')).toBeNull();
    expect(toSafeGlobPrefix('H140')).toBeNull();
    expect(toSafeGlobPrefix('บจ.ธนโรจน์')).toBeNull();
    expect(toSafeGlobPrefix('400001*')).toBeNull();
  });

  it('builds safe half-open ASCII range bounds and forces WHERE-first sorting when requested', () => {
    expect(toPrefixRange('4000014329')).toEqual({ gte: '4000014329', lt: '400001432:' });
    expect(toPrefixRange('850101')).toEqual({ gte: '850101', lt: '850102' });
    expect(toPrefixRange('400')).toBeNull();
    expect(toPrefixRange('ร้าน')).toBeNull();
    expect(resolveSortClause('total_amount', 'asc')).toBe(
      'd.total_amount ASC, d.posting_date_iso ASC, d.id ASC'
    );
    expect(resolveSortClause('posting_date_iso', 'desc', true)).toBe(
      '+d.posting_date_iso DESC, d.id DESC'
    );
    expect(resolveSortClause('total_amount', 'asc', true)).toBe(
      '+d.total_amount ASC, d.posting_date_iso ASC, d.id ASC'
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
