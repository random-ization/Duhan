import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = {
  './_generated/server.ts': () => import('../convex/_generated/server'),
  './users.ts': () => import('../convex/users'),
};

describe('Convex Basic Integration Tests', () => {
  it('loads the schema and round-trips a user document', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(ctx =>
      ctx.db.insert('users', { email: 'basic@example.com', name: 'Basic user' })
    );
    const stored = await t.run(ctx => ctx.db.get(userId));
    expect(stored).toMatchObject({ email: 'basic@example.com', name: 'Basic user' });
  });

  it('returns null from viewer when unauthenticated', async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.users.viewer, {})).toBeNull();
  });
});
