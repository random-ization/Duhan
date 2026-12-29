/**
 * Personal AI connection links.
 *
 * A link is `<site>/mcp/<token>`. The user pastes it into their own AI app as a
 * custom connector; the token in the path is the only credential, so it is
 * random, stored hashed, replaceable and revocable, and it reaches nothing but
 * the TOPIK tools in topikMcp.ts.
 */
import { getAuthUserId as getActionAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { makeFunctionReference, type FunctionReference } from 'convex/server';
import { action, internalMutation, mutation, query, type MutationCtx } from './_generated/server';
import { getAuthUserId, getOptionalAuthUserId } from './utils';
import type { Id } from './_generated/dataModel';

const storeRef = makeFunctionReference<
  'mutation',
  { userId: Id<'users'>; tokenHash: string },
  null
>('aiConnections:store') as unknown as FunctionReference<
  'mutation',
  'internal',
  { userId: Id<'users'>; tokenHash: string },
  null
>;

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** An action, not a mutation: mutations only get seeded (predictable) randomness. */
export const create = action({
  args: {},
  handler: async (ctx): Promise<{ token: string }> => {
    const userId = (await getActionAuthUserId(ctx)) as Id<'users'> | null;
    if (!userId) throw new ConvexError({ code: 'UNAUTHORIZED' });
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    await ctx.runMutation(storeRef, { userId, tokenHash: await hashToken(token) });
    return { token };
  },
});

async function removeAll(ctx: MutationCtx, userId: Id<'users'>) {
  const rows = await ctx.db
    .query('ai_connections')
    .withIndex('by_user', q => q.eq('userId', userId))
    .collect();
  for (const row of rows) await ctx.db.delete(row._id);
}

/** One live link per user: a new one replaces the old. */
export const store = internalMutation({
  args: { userId: v.id('users'), tokenHash: v.string() },
  handler: async (ctx, { userId, tokenHash }) => {
    await removeAll(ctx, userId);
    await ctx.db.insert('ai_connections', { userId, tokenHash, createdAt: Date.now() });
    return null;
  },
});

export const revoke = mutation({
  args: {},
  handler: async ctx => {
    await removeAll(ctx, await getAuthUserId(ctx));
    return null;
  },
});

export const status = query({
  args: {},
  handler: async ctx => {
    const userId = await getOptionalAuthUserId(ctx);
    if (!userId) return null;
    const row = await ctx.db
      .query('ai_connections')
      .withIndex('by_user', q => q.eq('userId', userId))
      .first();
    return row
      ? { connected: true, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt ?? null }
      : { connected: false, createdAt: null, lastUsedAt: null };
  },
});

/** Resolve a link token to its user and record the use. */
export const authenticate = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }): Promise<Id<'users'> | null> => {
    const row = await ctx.db
      .query('ai_connections')
      .withIndex('by_token_hash', q => q.eq('tokenHash', tokenHash))
      .first();
    if (!row) return null;
    const user = await ctx.db.get(row.userId);
    if (!user || user.accountStatus === 'DISABLED') return null;
    await ctx.db.patch(row._id, { lastUsedAt: Date.now() });
    return row.userId;
  },
});
