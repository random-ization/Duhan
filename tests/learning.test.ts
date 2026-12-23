import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = {
  './_generated/server.ts': () => import('../convex/_generated/server'),
  './progress.ts': () => import('../convex/progress'),
};

describe('Learning Progress Integration Tests', () => {
  it('tracks completed units and reports course progress', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async ctx => {
      await ctx.db.insert('institutes', {
        id: 'course-1',
        name: 'Course One',
        levels: [1],
        totalUnits: 4,
      });
      return ctx.db.insert('users', { email: 'learn@example.com', name: 'Learner' });
    });
    const asUser = t.withIdentity({ subject: userId });

    expect(
      await asUser.mutation(api.progress.completeUnit, { courseId: 'course-1', unitIndex: 2 })
    ).toMatchObject({ success: true, completedUnits: [2] });
    // Completing the same unit twice is idempotent.
    expect(
      await asUser.mutation(api.progress.completeUnit, { courseId: 'course-1', unitIndex: 2 })
    ).toMatchObject({ success: true, completedUnits: [2] });

    expect(await asUser.query(api.progress.getCourseProgress, { courseId: 'course-1' })).toMatchObject({
      courseId: 'course-1',
      completedUnits: [2],
      completedCount: 1,
      totalUnits: 4,
      progressPercent: 25,
    });
  });
});
