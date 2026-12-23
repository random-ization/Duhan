import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { describe, expect, it } from 'vitest';
import schema from './schema';

const modules = {
  './_generated/server.ts': () => import('./_generated/server'),
  './dictionaryQueries.ts': () => import('./dictionaryQueries'),
};

type SearchResult = {
  total: number;
  start: number;
  num: number;
  entries: Array<{
    targetCode: string;
    word: string;
    senses: Array<{ order: number; definition: string }>;
  }>;
};

const getDictionaryCache = makeFunctionReference<'query', { key: string }, SearchResult | null>(
  'dictionaryQueries:getDictionaryCache'
);
const upsertDictionaryCache = makeFunctionReference<
  'mutation',
  { key: string; query: string; result: SearchResult },
  unknown
>('dictionaryQueries:upsertDictionaryCache');

const DAY_MS = 24 * 60 * 60_000;

const hitResult: SearchResult = {
  total: 1,
  start: 1,
  num: 10,
  entries: [{ targetCode: '123', word: '학교', senses: [{ order: 1, definition: 'school' }] }],
};
const emptyResult: SearchResult = { total: 0, start: 1, num: 10, entries: [] };

describe('dictionary_cache', () => {
  it('returns null on a miss and the stored result after upsert', async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(getDictionaryCache, { key: 'k1' })).toBeNull();

    await t.mutation(upsertDictionaryCache, { key: 'k1', query: '학교', result: hitResult });
    expect(await t.query(getDictionaryCache, { key: 'k1' })).toEqual(hitResult);
  });

  it('upsert overwrites the existing row instead of duplicating it', async () => {
    const t = convexTest(schema, modules);
    await t.mutation(upsertDictionaryCache, { key: 'k1', query: '학교', result: emptyResult });
    await t.mutation(upsertDictionaryCache, { key: 'k1', query: '학교', result: hitResult });

    expect(await t.query(getDictionaryCache, { key: 'k1' })).toEqual(hitResult);
    const rows = await t.run(ctx => ctx.db.query('dictionary_cache').collect());
    expect(rows).toHaveLength(1);
  });

  it('expires positive results after 30 days and empty results after 1 day', async () => {
    const t = convexTest(schema, modules);
    await t.mutation(upsertDictionaryCache, { key: 'hit', query: '학교', result: hitResult });
    await t.mutation(upsertDictionaryCache, { key: 'empty', query: '없는말', result: emptyResult });

    const ageRows = (ageMs: number) =>
      t.run(async ctx => {
        const rows = await ctx.db.query('dictionary_cache').collect();
        for (const row of rows) {
          await ctx.db.patch(row._id, { updatedAt: Date.now() - ageMs });
        }
      });

    // 2 days old: empty result expired, positive result still fresh.
    await ageRows(2 * DAY_MS);
    expect(await t.query(getDictionaryCache, { key: 'empty' })).toBeNull();
    expect(await t.query(getDictionaryCache, { key: 'hit' })).toEqual(hitResult);

    // 31 days old: both expired.
    await ageRows(31 * DAY_MS);
    expect(await t.query(getDictionaryCache, { key: 'hit' })).toBeNull();
  });
});
