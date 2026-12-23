import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { api } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = {
  './_generated/server.ts': () => import('../convex/_generated/server'),
  './notePages.ts': () => import('../convex/notePages'),
};

describe('NotePages Module Integration Tests', () => {
  it('creates a notebook and page and lists them back', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(ctx =>
      ctx.db.insert('users', { email: 'notes@example.com', name: 'Note taker' })
    );
    const asUser = t.withIdentity({ subject: userId });

    const notebook = await asUser.mutation(api.notePages.createNotebook, {
      name: 'Study notes',
      sourceModule: 'READING_ARTICLE',
    });
    const created = await asUser.mutation(api.notePages.createPage, {
      parentPageId: notebook.id,
      title: 'First note',
      tags: ['reading'],
    });

    const detail = await asUser.query(api.notePages.getPage, { pageId: created.id });
    expect(detail).toMatchObject({ page: { id: created.id, title: 'First note' } });
    expect(await asUser.query(api.notePages.listNotebooks, {})).toMatchObject({
      notebooks: [{ id: notebook.id, noteCount: 1 }],
      totals: { notebooks: 1, notes: 1, unassigned: 0 },
    });
  });
});
