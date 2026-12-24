// TEMPORARY storage audit/cleanup helpers (2026-12-24). Token-guarded.
// Remove this file after the free-tier cleanup is done.
import { mutation, query } from './_generated/server';
import { v } from 'convex/values';

const HASH_A = 0x24fbe3a4043ae7d0n;
const HASH_B = 0x1ad6601aba6d6b31n;

function fnv(s: string, seed: bigint): bigint {
  let h = seed;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i) & 0xff);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h;
}

function checkToken(token: string) {
  if (
    fnv(token, 0xcbf29ce484222325n) !== HASH_A ||
    fnv(token, 0x84222325cbf29ce4n) !== HASH_B
  ) {
    throw new Error('unauthorized');
  }
}

// Tables that may be bulk-deleted through this helper. Core learning/user
// data is deliberately absent.
const DELETABLE = new Set([
  'news_articles',
  'news_fetch_logs',
  'news_source_health',
  'reading_user_feeds',
  'notifications',
  'ai_usage_logs',
  'activity_logs',
  'learning_events',
  'tts_cache',
  'kiwi_tokenize_cache',
  'ai_response_cache',
  'dictionary_cache',
  'auth_email_tokens',
  'paywall_impressions',
  'recommendation_log',
  'ai_cost_attributions',
  'entitlement_usage',
  'content_embeddings',
  'xp_logs',
  'community_activity_likes',
  'community_post_likes',
  'qa_votes',
  'video_watch_progress',
  'listening_history',
  'vocab_learning_sessions',
  'typing_records',
  'ability_snapshots',
  'weekly_reports',
  'ai_word_enrichment_drafts',
  'ai_grammar_explanation_drafts',
  'ai_sentence_explanation_drafts',
]);

export const auditPage = query({
  args: {
    token: v.string(),
    table: v.string(),
    cursor: v.union(v.string(), v.null()),
    numItems: v.number(),
  },
  handler: async (ctx, args) => {
    checkToken(args.token);
    const numItems = Math.min(Math.max(args.numItems, 1), 1000);
    if (args.table === '_storage') {
      const page = await ctx.db.system
        .query('_storage')
        .paginate({ cursor: args.cursor, numItems });
      let totalSize = 0;
      const byType: Record<string, { count: number; size: number }> = {};
      const largest: Array<{
        id: string;
        size: number;
        contentType: string;
        creationTime: number;
      }> = [];
      for (const f of page.page) {
        totalSize += f.size;
        const ct = f.contentType ?? 'unknown';
        byType[ct] = byType[ct] ?? { count: 0, size: 0 };
        byType[ct].count += 1;
        byType[ct].size += f.size;
        largest.push({
          id: f._id,
          size: f.size,
          contentType: ct,
          creationTime: f._creationTime,
        });
      }
      largest.sort((a, b) => b.size - a.size);
      return {
        count: page.page.length,
        bytes: totalSize,
        byType,
        largest: largest.slice(0, 20),
        continueCursor: page.continueCursor,
        isDone: page.isDone,
      };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await (ctx.db.query(args.table as any) as any).paginate({
      cursor: args.cursor,
      numItems,
    });
    let bytes = 0;
    let oldest = Infinity;
    let newest = 0;
    for (const doc of page.page) {
      bytes += JSON.stringify(doc).length;
      if (doc._creationTime < oldest) oldest = doc._creationTime;
      if (doc._creationTime > newest) newest = doc._creationTime;
    }
    return {
      count: page.page.length,
      bytes,
      oldest: page.page.length ? oldest : null,
      newest: page.page.length ? newest : null,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const deletePage = mutation({
  args: {
    token: v.string(),
    table: v.string(),
    maxDocs: v.number(),
    olderThan: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    checkToken(args.token);
    if (!DELETABLE.has(args.table)) throw new Error('table not deletable');
    const maxDocs = Math.min(Math.max(args.maxDocs, 1), 500);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = ctx.db.query(args.table as any);
    if (args.olderThan !== undefined) {
      const cutoff = args.olderThan;
      q = q.filter((f: any) => f.lt(f.field('_creationTime'), cutoff));
    }
    const docs = await q.take(maxDocs);
    let bytes = 0;
    for (const doc of docs) {
      bytes += JSON.stringify(doc).length;
      await ctx.db.delete(doc._id);
    }
    return { deleted: docs.length, bytes };
  },
});

export const deleteStorageFiles = mutation({
  args: {
    token: v.string(),
    ids: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    checkToken(args.token);
    let deleted = 0;
    for (const id of args.ids.slice(0, 200)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await ctx.storage.delete(id as any);
      deleted += 1;
    }
    return { deleted };
  },
});

// TEMPORARY (2026-12-24): seed picture-book zh translations into
// ai_response_cache so the reader hits cache without a user API key.
export const seedTranslationCache = mutation({
  args: {
    token: v.string(),
    entries: v.array(
      v.object({
        key: v.string(),
        contentHash: v.string(),
        translations: v.array(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    checkToken(args.token);
    const now = Date.now();
    let inserted = 0;
    let updated = 0;
    for (const e of args.entries.slice(0, 200)) {
      const existing = await ctx.db
        .query('ai_response_cache')
        .withIndex('by_key', q => q.eq('key', e.key))
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, {
          kind: 'reading_translation',
          language: 'zh',
          contentHash: e.contentHash,
          payload: { translations: e.translations },
          updatedAt: now,
        });
        updated++;
      } else {
        await ctx.db.insert('ai_response_cache', {
          key: e.key,
          kind: 'reading_translation',
          language: 'zh',
          contentHash: e.contentHash,
          payload: { translations: e.translations },
          createdAt: now,
          updatedAt: now,
        });
        inserted++;
      }
    }
    return { inserted, updated };
  },
});

export const countTranslationCache = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    checkToken(args.token);
    const rows = await ctx.db
      .query('ai_response_cache')
      .withIndex('by_kind_language_hash', q =>
        q.eq('kind', 'reading_translation').eq('language', 'zh')
      )
      .collect();
    return { count: rows.length };
  },
});
