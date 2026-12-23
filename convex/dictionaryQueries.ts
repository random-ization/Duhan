import { internalMutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { DictionarySearchResultValidator } from './dictionaryValidators';

export type GrammarMatch = {
  id: string;
  title: string;
  titleEn?: string;
  titleZh?: string;
  titleVi?: string;
  titleMn?: string;
  summary: string;
  summaryEn?: string;
  summaryVi?: string;
  summaryMn?: string;
  type: string;
  level: string;
};

export const getWordByLemmaQuery = internalQuery({
  args: { lemma: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('words')
      .withIndex('by_word', q => q.eq('word', args.lemma))
      .unique();
    if (!row) return null;
    return {
      word: row.word,
      meaning: row.meaning,
      meaningEn: row.meaningEn,
      meaningVi: row.meaningVi,
      meaningMn: row.meaningMn,
      partOfSpeech: row.partOfSpeech,
      pronunciation: row.pronunciation,
      hanja: row.hanja,
      audioUrl: row.audioUrl,
    };
  },
});

export const getGrammarPointsForMatchingQuery = internalQuery({
  args: {
    level: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit || 1500;
    let query;
    if (args.level) {
      const level = args.level;
      query = ctx.db.query('grammar_points').withIndex('by_level', q => q.eq('level', level));
    } else {
      query = ctx.db.query('grammar_points');
    }

    const all = await query.take(limit);

    return all
      .map(g => ({
        id: g._id,
        title: g.title,
        titleEn: g.titleEn,
        titleZh: g.titleZh,
        titleVi: g.titleVi,
        titleMn: g.titleMn,
        summary: g.summary,
        summaryEn: g.summaryEn,
        summaryVi: g.summaryVi,
        summaryMn: g.summaryMn,
        type: g.type,
        level: g.level,
        searchPatterns: Array.isArray(g.searchPatterns) ? g.searchPatterns : [],
      }))
      .filter(g => g.searchPatterns.length > 0);
  },
});

// --- KRDICT search cache -------------------------------------------------
// Dictionary data changes rarely, so positive results are cached for 30
// days. Empty results are cached too (the frontend fallback chain depends
// on them), but only for a day, in case KRDICT was briefly misbehaving or
// a word gets added. API errors are never cached (see dictionary.ts).

const DICTIONARY_CACHE_TTL_MS = 30 * 24 * 60 * 60_000;
const DICTIONARY_CACHE_EMPTY_TTL_MS = 24 * 60 * 60_000;

export const getDictionaryCache = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('dictionary_cache')
      .withIndex('by_key', q => q.eq('key', args.key))
      .first();
    if (!row) return null;
    const ttl =
      row.result.entries.length > 0 ? DICTIONARY_CACHE_TTL_MS : DICTIONARY_CACHE_EMPTY_TTL_MS;
    if (Date.now() - row.updatedAt > ttl) return null;
    return row.result;
  },
});

export const upsertDictionaryCache = internalMutation({
  args: {
    key: v.string(),
    query: v.string(),
    result: DictionarySearchResultValidator,
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query('dictionary_cache')
      .withIndex('by_key', q => q.eq('key', args.key))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        query: args.query,
        result: args.result,
        updatedAt: now,
      });
      return existing._id;
    }
    return ctx.db.insert('dictionary_cache', {
      key: args.key,
      query: args.query,
      result: args.result,
      createdAt: now,
      updatedAt: now,
    });
  },
});
