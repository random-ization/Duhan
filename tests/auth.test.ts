import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = {
  './_generated/server.ts': () => import('../convex/_generated/server'),
  './users.ts': () => import('../convex/users'),
  './progress.ts': () => import('../convex/progress'),
};

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run(ctx =>
    ctx.db.insert('users', { email: 'auth@example.com', name: 'Auth user' })
  );
  return { t, userId, asUser: t.withIdentity({ subject: userId }) };
}

describe('Auth and Permissions Integration Tests', () => {
  it('exposes the viewer record only to the authenticated user', async () => {
    const { t, asUser } = await setup();
    expect(await t.query(api.users.viewer, {})).toBeNull();
    expect(await asUser.query(api.users.viewer, {})).toMatchObject({
      email: 'auth@example.com',
      name: 'Auth user',
    });
  });

  it('rejects authenticated-only mutations without an identity', async () => {
    const { t } = await setup();
    await expect(
      t.mutation(api.progress.completeUnit, { courseId: 'course-1', unitIndex: 1 })
    ).rejects.toThrow();
  });
});
