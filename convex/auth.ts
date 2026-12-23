import Google from '@auth/core/providers/google';
import Kakao from '@auth/core/providers/kakao';
import { ConvexCredentials } from '@convex-dev/auth/providers/ConvexCredentials';
import {
  convexAuth,
  createAccount,
  getAuthUserId,
  retrieveAccount,
} from '@convex-dev/auth/server';
import { v } from 'convex/values';
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server';
import { internal } from './_generated/api';
import { compare, hash } from 'bcryptjs';
import type { Id } from './_generated/dataModel';
import { normalizeStoragePublicUrl } from './spacesConfig';

// Legacy password hashes are bcrypt (cost 10). bcrypt in pure JS takes
// well over the 1s execution limit of a Convex mutation, and the stock
// Password provider verifies/hashes inside the `auth:store` mutation,
// so every email/password sign-in timed out. This custom credentials
// provider replicates the Password signUp/signIn flows but runs the
// bcrypt work in `authorize`, which executes in an action (much higher
// time limit), keeping existing bcrypt hashes valid.
const BCRYPT_COST = 10;
const MAX_FAILED_SIGN_INS_PER_HOUR = 10;

async function hashPassword(password: string): Promise<string> {
  return await hash(password, BCRYPT_COST);
}

async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  try {
    return await compare(password, storedHash);
  } catch (e) {
    console.error('Password verification error:', e);
    return false;
  }
}

// Rate-limit bookkeeping mirroring @convex-dev/auth's built-in logic
// (identifier is the authAccounts document id), split into internal
// functions so the bcrypt check itself can stay in the action.
export const checkSignInRateLimit = internalQuery({
  args: { identifier: v.string() },
  handler: async (ctx, args) => {
    const limit = await ctx.db
      .query('authRateLimits')
      .withIndex('identifier', q => q.eq('identifier', args.identifier))
      .unique();
    if (limit === null) return false;
    const elapsed = Date.now() - limit.lastAttemptTime;
    const attemptsLeft = Math.min(
      MAX_FAILED_SIGN_INS_PER_HOUR,
      limit.attemptsLeft + elapsed * (MAX_FAILED_SIGN_INS_PER_HOUR / 3600000)
    );
    return attemptsLeft < 1;
  },
});

export const recordFailedSignIn = internalMutation({
  args: { identifier: v.string() },
  handler: async (ctx, args) => {
    const limit = await ctx.db
      .query('authRateLimits')
      .withIndex('identifier', q => q.eq('identifier', args.identifier))
      .unique();
    if (limit !== null) {
      const elapsed = Date.now() - limit.lastAttemptTime;
      const attemptsLeft = Math.min(
        MAX_FAILED_SIGN_INS_PER_HOUR,
        limit.attemptsLeft + elapsed * (MAX_FAILED_SIGN_INS_PER_HOUR / 3600000)
      );
      await ctx.db.patch(limit._id, {
        attemptsLeft: attemptsLeft - 1,
        lastAttemptTime: Date.now(),
      });
    } else {
      await ctx.db.insert('authRateLimits', {
        identifier: args.identifier,
        attemptsLeft: MAX_FAILED_SIGN_INS_PER_HOUR - 1,
        lastAttemptTime: Date.now(),
      });
    }
  },
});

export const resetSignInRateLimit = internalMutation({
  args: { identifier: v.string() },
  handler: async (ctx, args) => {
    const limit = await ctx.db
      .query('authRateLimits')
      .withIndex('identifier', q => q.eq('identifier', args.identifier))
      .unique();
    if (limit !== null) {
      await ctx.db.delete(limit._id);
    }
  },
});

const passwordProvider = ConvexCredentials({
  id: 'password',
  // Secrets are pre-hashed in `authorize` (action) before being passed
  // to createAccount, so the store mutation must store them as-is.
  crypto: {
    async hashSecret(secret: string): Promise<string> {
      return secret;
    },
    async verifySecret(secret: string, storedHash: string): Promise<boolean> {
      return await verifyPassword(secret, storedHash);
    },
  },
  authorize: async (params, ctx) => {
    const flow = params.flow as string;
    const email = ((params.email as string) || '').trim().toLowerCase();
    const password = params.password as string | undefined;

    if (flow === 'signUp') {
      if (!password || password.length < 8) {
        throw new Error('Invalid password');
      }
      const secret = await hashPassword(password);
      const { user } = await createAccount(ctx, {
        provider: 'password',
        account: { id: email, secret },
        profile: { email },
        shouldLinkViaEmail: false,
        shouldLinkViaPhone: false,
      });
      return { userId: user._id };
    }

    if (flow === 'signIn') {
      if (password === undefined) {
        throw new Error('Missing `password` param for `signIn` flow');
      }
      // No secret: retrieve only, verify bcrypt here in the action.
      const { account, user } = await retrieveAccount(ctx, {
        provider: 'password',
        account: { id: email },
      });
      const identifier = account._id as string;
      const rateLimited = await ctx.runQuery(
        internal.auth.checkSignInRateLimit,
        { identifier }
      );
      if (rateLimited) {
        throw new Error('TooManyFailedAttempts');
      }
      const storedSecret =
        typeof account.secret === 'string' ? account.secret : undefined;
      const isValid =
        storedSecret !== undefined &&
        (await verifyPassword(password, storedSecret));
      if (!isValid) {
        await ctx.runMutation(internal.auth.recordFailedSignIn, {
          identifier,
        });
        throw new Error('InvalidSecret');
      }
      await ctx.runMutation(internal.auth.resetSignInRateLimit, {
        identifier,
      });
      return { userId: user._id };
    }

    throw new Error(
      'Missing `flow` param, it must be one of "signUp" or "signIn"!'
    );
  },
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Google,
    (options: Record<string, unknown>) =>
      Kakao({
        ...options,
        authorization: {
          params: {
            scope: 'account_email profile_nickname profile_image',
          },
        },
        profile(profile) {
          const email = profile?.kakao_account?.email;
          if (!email || typeof email !== 'string') {
            throw new Error('KAKAO_EMAIL_REQUIRED');
          }
          return {
            id: String(profile.id),
            email: email.trim().toLowerCase(),
          };
        },
      }),
    passwordProvider,
  ],
  callbacks: {
    async redirect({ redirectTo }) {
      // Get allowed origins from environment variable
      const envOrigins = process.env.AUTH_ALLOWED_ORIGINS;
      const allowedOrigins = [
        ...(envOrigins
          ? envOrigins.split(',').map(origin => origin.trim())
          : [
              'https://koreanstudy.me',
              'https://www.koreanstudy.me',
              'http://localhost:5173',
              'http://localhost:3000',
            ]),
        // Vercel default domain stays reachable even when the custom domain lapses.
        'https://duhan.vercel.app',
      ];

      try {
        const url = new URL(redirectTo);
        if (allowedOrigins.includes(url.origin)) {
          return redirectTo;
        }
      } catch {
        // Invalid URL or relative path
      }

      // Fallback to SITE_URL (backend)
      return process.env.SITE_URL || 'https://duhan.vercel.app';
    },
    async createOrUpdateUser(ctx, args) {
      const email =
        typeof args.profile.email === 'string'
          ? args.profile.email.trim().toLowerCase()
          : undefined;

      if (!email) {
        throw new Error('EMAIL_REQUIRED');
      }

      let userId = args.existingUserId;
      let isLinking = false;
      try {
        const currentUserId = await getAuthUserId(ctx);
        if (currentUserId) {
          userId = currentUserId;
          isLinking = true;
        }
      } catch {
        isLinking = false;
      }

      const emailVerified = args.profile.emailVerified === true;

      // 1. Update existing user if we have an ID
      if (userId) {
        return await updateExistingUser(ctx, userId, emailVerified);
      }

      // 2. Check for existing account with same email (if not linking)
      const usersQuery = ctx.db.query('users') as {
        withIndex: (
          indexName: 'email',
          builder: (q: { eq: (field: 'email', value: string) => unknown }) => unknown
        ) => { take: (limit: number) => Promise<Array<{ _id: Id<'users'> }>> };
      };
      const existingByEmail = await usersQuery
        .withIndex('email', q => q.eq('email', email))
        .take(1);

      if (!isLinking && existingByEmail.length > 0) {
        throw new Error('ACCOUNT_EXISTS_LINK_REQUIRED');
      }

      // 3. Create new user
      return await createNewUser(ctx, email, emailVerified, args);
    },
  },
});

export const updateProfile = mutation({
  args: {
    name: v.optional(v.string()),
    avatar: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not authenticated');

    const updates: { name?: string; avatar?: string; image?: string } = {};
    if (args.name !== undefined) updates.name = args.name;
    if (args.avatar !== undefined) {
      const normalized = normalizeStoragePublicUrl(args.avatar) || args.avatar;
      updates.avatar = normalized;
      updates.image = normalized; // Sync with Auth image field
    }

    await ctx.db.patch(userId, updates);
  },
});

export const syncProfileFromIdentity = mutation({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not authenticated');

    const user = await ctx.db.get(userId);
    if (!user) throw new Error('User not found');

    if (user.name && user.avatar) return { updated: false };

    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { updated: false };

    const picture =
      (identity as { pictureUrl?: string; picture?: string }).pictureUrl ??
      (identity as { picture?: string }).picture;

    const updates: { name?: string; avatar?: string } = {};
    if (!user.name && identity.name) updates.name = identity.name;
    if (!user.avatar && picture) updates.avatar = picture;

    if (Object.keys(updates).length === 0) return { updated: false };

    await ctx.db.patch(userId, updates);
    return { updated: true };
  },
});

export const linkedAuthAccounts = query({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not authenticated');

    const accounts = await ctx.db
      .query('authAccounts')
      .withIndex('userIdAndProvider', q => q.eq('userId', userId))
      .collect();

    return accounts.map(account => ({
      id: account._id,
      provider: account.provider,
    }));
  },
});

export const unlinkAuthProvider = mutation({
  args: {
    provider: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not authenticated');

    const accounts = await ctx.db
      .query('authAccounts')
      .withIndex('userIdAndProvider', q => q.eq('userId', userId))
      .collect();

    const target = accounts.find(account => account.provider === args.provider);
    if (!target) {
      throw new Error('ACCOUNT_NOT_FOUND');
    }
    if (accounts.length <= 1) {
      throw new Error('LAST_AUTH_METHOD');
    }

    await ctx.db.delete(target._id);
    return { success: true };
  },
});

export const getPasswordAccountForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    const account = await ctx.db
      .query('authAccounts')
      .withIndex('userIdAndProvider', q =>
        q.eq('userId', args.userId).eq('provider', 'password')
      )
      .unique();
    if (!account) return null;
    return { accountId: account._id, secret: account.secret };
  },
});

export const updatePasswordSecret = internalMutation({
  args: { accountId: v.id('authAccounts'), secret: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.accountId, { secret: args.secret });
  },
});

// Action (not mutation): bcrypt verify + hash exceed the 1s mutation limit.
export const changePassword = action({
  args: {
    currentPassword: v.string(),
    newPassword: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not authenticated');

    const account = await ctx.runQuery(
      internal.auth.getPasswordAccountForUser,
      { userId }
    );
    if (!account) {
      throw new Error(
        'No password account found. You might have signed in with Google.'
      );
    }
    if (!account.secret) {
      throw new Error('Account has no password set.');
    }

    const isValid = await verifyPassword(args.currentPassword, account.secret);
    if (!isValid) {
      throw new Error('INCORRECT_PASSWORD');
    }

    const newSecret = await hashPassword(args.newPassword);
    await ctx.runMutation(internal.auth.updatePasswordSecret, {
      accountId: account.accountId,
      secret: newSecret,
    });
  },
});

// --- Helper Functions ---

type AuthUserDoc = {
  emailVerificationTime?: number;
};

type AuthCallbackContext = {
  db: {
    get: (id: Id<'users'>) => Promise<AuthUserDoc | null>;
    patch: (id: Id<'users'>, value: Record<string, unknown>) => Promise<void>;
    insert: (table: 'users', value: Record<string, unknown>) => Promise<Id<'users'>>;
  };
};

type AuthCreateOrUpdateArgs = {
  provider?: {
    id?: string;
  };
  profile: Record<string, unknown> & {
    name?: unknown;
  };
};

// Refactored to reduce complexity
async function updateExistingUser(
  ctx: AuthCallbackContext,
  userId: Id<'users'>,
  emailVerified: boolean
): Promise<Id<'users'>> {
  const user = await ctx.db.get(userId);
  if (!user) {
    throw new Error('USER_NOT_FOUND');
  }

  const updates: Record<string, unknown> = {};
  if (emailVerified && !user.emailVerificationTime) {
    updates.emailVerificationTime = Date.now();
  }
  updates.lastLoginAt = Date.now();

  if (Object.keys(updates).length > 0) {
    await ctx.db.patch(userId, updates);
  }
  return userId;
}

async function createNewUser(
  ctx: AuthCallbackContext,
  email: string,
  emailVerified: boolean,
  args: AuthCreateOrUpdateArgs
): Promise<Id<'users'>> {
  const providerId = args.provider?.id;
  const isPasswordProvider = providerId === 'password';

  const insertData: Record<string, unknown> = {
    email,
    ...(emailVerified ? { emailVerificationTime: Date.now() } : null),
    createdAt: Date.now(),
    accountStatus: 'ACTIVE',
    lastLoginAt: Date.now(),
    tier: 'FREE',
    savedWordsCount: 0,
    mistakesCount: 0,
  };

  if (isPasswordProvider && typeof args.profile.name === 'string') {
    const name = args.profile.name.trim();
    if (name) {
      insertData.name = name;
    }
  }

  return await ctx.db.insert('users', insertData);
}
