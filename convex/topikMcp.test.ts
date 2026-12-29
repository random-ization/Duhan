/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { hashToken } from './aiConnections';
import schema from './schema';

const modules = import.meta.glob('./**/*.*s');
const TOKEN = 'a'.repeat(64);
const OTHER_TOKEN = 'b'.repeat(64);

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const userId = await ctx.db.insert('users', { email: 'me@example.test' });
    const otherId = await ctx.db.insert('users', { email: 'other@example.test' });
    for (const [id, token] of [
      [userId, TOKEN],
      [otherId, OTHER_TOKEN],
    ] as const) {
      await ctx.db.insert('ai_connections', {
        userId: id,
        tokenHash: await hashToken(token),
        createdAt: 1,
      });
    }
    const exam = {
      legacyId: 'exam-1',
      title: 'TOPIK II 1',
      round: 1,
      type: 'READING',
      timeLimit: 70,
      isPaid: false,
      createdAt: 1,
    };
    const examId = await ctx.db.insert('topik_exams', exam);
    const paidId = await ctx.db.insert('topik_exams', { ...exam, legacyId: 'p', isPaid: true });
    for (const [number, questionType, score] of [
      [51, 'FILL_BLANK', 10],
      [53, 'GRAPH_ESSAY', 30],
    ] as const) {
      await ctx.db.insert('topik_writing_questions', {
        examId,
        number,
        questionType,
        score,
        modelAnswer: 'MODEL',
      });
    }
    const session = {
      userId,
      examId,
      status: 'EVALUATING',
      answers: { '51': '답안' },
      startTime: 1,
      endTime: 2,
    };
    const sessionId = await ctx.db.insert('topik_writing_sessions', session);
    const openId = await ctx.db.insert('topik_writing_sessions', {
      ...session,
      status: 'IN_PROGRESS',
    });
    for (const number of [1, 2]) {
      await ctx.db.insert('topik_questions', {
        examId,
        number,
        question: `Q${number}`,
        options: ['a', 'b', 'c', 'd'],
        correctAnswer: 2,
        score: 2,
      });
    }
    const attempt = {
      userId,
      examId,
      score: 2,
      totalQuestions: 2,
      // keyed by question index, as the web exam saves them
      answers: { '0': 2, '1': 0 },
      createdAt: 3,
    };
    const attemptId = await ctx.db.insert('exam_attempts', attempt);
    const paidAttemptId = await ctx.db.insert('exam_attempts', { ...attempt, examId: paidId });
    return { sessionId, openId, attemptId, paidAttemptId };
  });

  const rpc = async (method: string, params: unknown, token = TOKEN) => {
    const response = await t.fetch(`/mcp/${token}`, {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return { status: response.status, body: await response.json() };
  };
  const call = async (name: string, args: object = {}, token = TOKEN) => {
    const { body } = await rpc('tools/call', { name, arguments: args }, token);
    const text = body.result.content[0].text as string;
    return { isError: Boolean(body.result.isError), text };
  };
  return { t, ids, rpc, call };
}

const grade = (question_number: number, points: number) => ({
  question_number,
  task_points: points,
  structure_points: points,
  language_points: points,
  feedback: '反馈',
  corrected_text: '수정',
});

describe('TOPIK MCP endpoint', () => {
  it('rejects unknown links and lists the four tools', async () => {
    const { rpc } = await setup();
    expect((await rpc('tools/list', {}, 'c'.repeat(64))).status).toBe(404);
    expect((await rpc('tools/list', {})).body.result.tools).toHaveLength(4);
    const init = await rpc('initialize', { protocolVersion: '2025-06-18' });
    expect(init.body.result.protocolVersion).toBe('2025-06-18');
  });

  it('grades a submitted writing exam and clamps points to the rubric', async () => {
    const { t, ids, call } = await setup();
    const read = await call('get_writing_submission', { session_id: ids.sessionId });
    expect(JSON.parse(read.text).questions[0].learner_answer).toBe('답안');

    const saved = await call('save_writing_evaluation', {
      session_id: ids.sessionId,
      evaluations: [grade(51, 99), grade(53, 99)],
    });
    // Q51 is capped at 10; Q53 was left blank, so it scores 0 whatever the model says.
    expect(JSON.parse(saved.text).total_score).toBe(10);
    const session = await t.run(ctx => ctx.db.get(ids.sessionId));
    expect(session).toMatchObject({ status: 'EVALUATED', totalScore: 10 });
  });

  it('refuses partial grades, unsubmitted exams and other users', async () => {
    const { ids, call } = await setup();
    const partial = await call('save_writing_evaluation', {
      session_id: ids.sessionId,
      evaluations: [grade(51, 3)],
    });
    expect(partial.isError).toBe(true);

    const open = await call('get_writing_submission', { session_id: ids.openId });
    expect(open.isError).toBe(true);
    expect(open.text).not.toContain('MODEL');

    const stranger = await call(
      'get_writing_submission',
      { session_id: ids.sessionId },
      OTHER_TOKEN
    );
    expect(stranger.isError).toBe(true);
    const review = await call('get_exam_review', { attempt_id: ids.attemptId }, OTHER_TOKEN);
    expect(review.isError).toBe(true);
  });

  it('returns only the wrong reading questions and keeps paid exams locked', async () => {
    const { ids, call } = await setup();
    const review = JSON.parse((await call('get_exam_review', { attempt_id: ids.attemptId })).text);
    expect(review.wrong_question_numbers).toEqual([2]);
    expect(review.questions[0]).toMatchObject({ correct_choice: 3, learner_choice: 1 });

    const paid = await call('get_exam_review', { attempt_id: ids.paidAttemptId });
    expect(paid.isError).toBe(true);
    expect(paid.text).toContain('Pro');
  });
});
