import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = {
  './_generated/server.ts': () => import('../convex/_generated/server'),
  './vocab.ts': () => import('../convex/vocab'),
};

describe('Vocabulary Module Integration Tests', () => {
  it('returns seeded words to an administrator', async () => {
    const t = convexTest(schema, modules);
    const { adminId, wordId } = await t.run(async ctx => {
      const adminId = await ctx.db.insert('users', {
        email: 'vocab-admin@example.com',
        name: 'Vocab admin',
        role: 'ADMIN',
      });
      const wordId = await ctx.db.insert('words', {
        word: '사과',
        meaning: '苹果',
        meaningEn: 'apple',
        partOfSpeech: 'noun',
        createdAt: Date.now(),
      });
      await ctx.db.insert('vocabulary_appearances', {
        wordId,
        courseId: 'course-1',
        unitId: 2,
        meaning: '苹果',
        createdAt: Date.now(),
      });
      return { adminId, wordId };
    });

    const page = await t
      .withIdentity({ subject: adminId })
      .query(api.vocab.getAllPaginated, {
        paginationOpts: { numItems: 10, cursor: null },
        courseId: 'course-1',
      });
    expect(page.page).toMatchObject([{ _id: wordId, word: '사과', unitId: 2, courseId: 'course-1' }]);
  });
});
