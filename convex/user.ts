import { mutation, query, type MutationCtx } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import type { Id } from './_generated/dataModel';

import { getAuthUserId } from './utils';
import { getViewerEntitlementSnapshot } from './entitlements';
import { asId } from './id';
import { normalizeAnswerMap, normalizeFiniteNumberMap } from './validation';
import {
  buildExamScoreInfo,
  countCorrectAnswers,
  normalizeExamAttemptAnswers,
} from './examAttemptMetrics';
import {
  appendActivitySummary,
  normalizeLastModuleValue,
  normalizeLearningModule,
} from './analytics';

const updateUserCounter = async (
  ctx: MutationCtx,
  userId: Id<'users'>,
  field: 'savedWordsCount' | 'mistakesCount',
  delta: number
) => {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

  await ctx.db.patch(userId, {
    [field]: Math.max(0, (user[field] || 0) + delta),
  });
};

// Save a word to user's personal list
export const saveSavedWord = mutation({
  args: {
    korean: v.string(),
    english: v.string(),
    exampleSentence: v.optional(v.string()),
    exampleTranslation: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

    const { korean, english, exampleSentence, exampleTranslation } = args;

    await ctx.db.insert('saved_words', {
      userId,
      korean,
      english,
      exampleSentence,
      exampleTranslation,
      createdAt: Date.now(),
    });
    await updateUserCounter(ctx, userId, 'savedWordsCount', 1);
    return { success: true };
  },
});

export const getSavedWords = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const snapshot = await getViewerEntitlementSnapshot(ctx, userId);
    const requestedLimit = args.limit ?? 200;
    const limit = snapshot.flags.historyAnalytics ? requestedLimit : Math.min(requestedLimit, 1);

    const rows = await ctx.db
      .query('saved_words')
      .withIndex('by_user', q => q.eq('userId', userId))
      .take(limit);

    return rows
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(r => ({
        id: r._id,
        korean: r.korean,
        english: r.english,
        exampleSentence: r.exampleSentence,
        exampleTranslation: r.exampleTranslation,
        createdAt: r.createdAt,
      }));
  },
});

export const getSavedWordsCount = query({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

    if (typeof user.savedWordsCount === 'number') {
      return { count: user.savedWordsCount };
    }

    const rows = await ctx.db
      .query('saved_words')
      .withIndex('by_user', q => q.eq('userId', userId))
      .collect();
    return { count: rows.length };
  },
});

export const getMistakes = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const limit = args.limit ?? 200;

    const rows = await ctx.db
      .query('mistakes')
      .withIndex('by_user', q => q.eq('userId', userId))
      .take(limit);

    return rows
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(r => ({
        id: r._id,
        korean: r.korean,
        english: r.english,
        context: r.context,
        createdAt: r.createdAt,
      }));
  },
});

export const getMistakesCount = query({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

    if (typeof user.mistakesCount === 'number') {
      return { count: user.mistakesCount };
    }

    const rows = await ctx.db
      .query('mistakes')
      .withIndex('by_user', q => q.eq('userId', userId))
      .collect();
    return { count: rows.length };
  },
});

export const getExamAttempts = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const limit = args.limit ?? 200;

    const attempts = await ctx.db
      .query('exam_attempts')
      .withIndex('by_user', q => q.eq('userId', userId))
      .take(limit);

    const sorted = attempts.slice().sort((a, b) => b.createdAt - a.createdAt);
    const examIds = [...new Set(sorted.map(a => a.examId))];

    const examsArray = await Promise.all(examIds.map(id => ctx.db.get(id)));
    const examsMap = new Map(examsArray.filter(Boolean).map(e => [e!._id.toString(), e!]));

    const attemptsNeedingQuestionFallback = sorted.filter(
      attempt =>
        attempt.maxScore === undefined ||
        attempt.correctCount === undefined ||
        Object.keys(attempt.answers ?? {}).length > 0
    );
    const examIdsNeedingQuestionFallback = [
      ...new Set(attemptsNeedingQuestionFallback.map(attempt => attempt.examId)),
    ];

    const scoreMap = new Map<string, ReturnType<typeof buildExamScoreInfo>>();
    await Promise.all(
      examIdsNeedingQuestionFallback.map(async examId => {
        const questions = await ctx.db
          .query('topik_questions')
          .withIndex('by_exam', q => q.eq('examId', examId))
          .collect();
        scoreMap.set(examId.toString(), buildExamScoreInfo(questions));
      })
    );

    return sorted
      .map(a => {
        const exam = examsMap.get(a.examId.toString());
        if (!exam) return null;

        const scoreInfo = scoreMap.get(a.examId.toString()) || {
          totalScore: a.maxScore || 0,
          correctAnswerMap: new Map<number, number>(),
          indexToNumber: [],
          numberToIndex: new Map<number, number>(),
          pointsByNumber: new Map<number, number>(),
        };
        const { answersByNumber, userAnswers } = normalizeExamAttemptAnswers(
          (a.answers || {}) as Record<string, number>,
          scoreInfo,
          a.score
        );
        // Recount when we have the answers: some stored counts were computed off by one.
        const correctCount =
          answersByNumber.size > 0
            ? countCorrectAnswers(answersByNumber, scoreInfo.correctAnswerMap)
            : (a.correctCount ?? 0);
        const totalScore = a.maxScore ?? scoreInfo.totalScore;

        return {
          id: a._id,
          examId: exam.legacyId,
          examTitle: exam.title,
          score: a.score,
          maxScore: totalScore,
          correctCount,
          duration: a.duration,
          sessionId: a.sessionId,
          timestamp: a.createdAt,
          userAnswers,
          totalQuestions: a.totalQuestions,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  },
});

// Log a mistake
export const saveMistake = mutation({
  args: {
    wordId: v.optional(v.id('words')), // ID if from vocab
    korean: v.string(),
    english: v.string(),
    context: v.optional(v.string()), // e.g. "ToPIK Exam"
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

    const { wordId, korean, english, context } = args;

    await ctx.db.insert('mistakes', {
      userId,
      wordId,
      korean,
      english,
      context,
      reviewCount: 0,
      createdAt: Date.now(),
    });
    await updateUserCounter(ctx, userId, 'mistakesCount', 1);

    return { success: true };
  },
});

// Save Exam Attempt (Robust version with legacy ID support)
export const saveExamAttempt = mutation({
  args: {
    examId: v.string(), // Legacy ID or Convex ID
    score: v.number(),
    totalQuestions: v.optional(v.number()),
    sectionScores: v.optional(v.record(v.string(), v.number())),
    duration: v.optional(v.number()),
    answers: v.optional(v.record(v.string(), v.number())),
    accuracy: v.optional(v.number()),
    sessionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

    const { examId, score, duration } = args;
    let sectionScores: Record<string, number> | undefined;
    let answers: Record<string, number> | undefined;
    try {
      sectionScores =
        args.sectionScores === undefined ? undefined : normalizeFiniteNumberMap(args.sectionScores);
      answers = args.answers === undefined ? undefined : normalizeAnswerMap(args.answers);
    } catch (error) {
      throw new ConvexError({
        code: 'INVALID_EXAM_ATTEMPT_PAYLOAD',
        message: (error as Error).message,
      });
    }

    // Resolve Exam ID
    let exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', examId))
      .first();

    if (!exam) {
      try {
        const doc = await ctx.db.get(asId<'topik_exams'>(examId));
        if (doc) {
          exam = doc;
        }
      } catch {
        // Ignored
      }
    }

    if (!exam)
      throw new ConvexError({ code: 'EXAM_NOT_FOUND', message: `Exam not found: ${examId}` });

    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();
    const scoreInfo = buildExamScoreInfo(questions);
    const normalizedAttemptAnswers = normalizeExamAttemptAnswers(
      (answers || {}) as Record<string, number>,
      scoreInfo,
      score
    );

    const totalQuestions = args.totalQuestions || questions.length;
    const maxScore = scoreInfo.totalScore;
    const correctCount = countCorrectAnswers(
      normalizedAttemptAnswers.answersByNumber,
      scoreInfo.correctAnswerMap
    );

    const attemptId = await ctx.db.insert('exam_attempts', {
      userId,
      examId: exam._id,
      score,
      totalQuestions,
      maxScore,
      correctCount,
      sectionScores,
      duration,
      answers,
      accuracy: args.accuracy,
      sessionId: args.sessionId,
      createdAt: Date.now(),
    });

    return { success: true, attemptId };
  },
});

export const removeSavedWord = mutation({
  args: { savedWordId: v.id('saved_words') },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const row = await ctx.db.get(args.savedWordId);
    if (!row) return { success: false, error: 'Not found' };
    if (row.userId !== userId) throw new ConvexError({ code: 'FORBIDDEN' });
    await ctx.db.delete(args.savedWordId);
    await updateUserCounter(ctx, userId, 'savedWordsCount', -1);
    return { success: true };
  },
});

export const clearMistakes = mutation({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    const rows = await ctx.db
      .query('mistakes')
      .withIndex('by_user', q => q.eq('userId', userId))
      .collect();
    await Promise.all(rows.map(r => ctx.db.delete(r._id)));
    const user = await ctx.db.get(userId);
    if (user) {
      await ctx.db.patch(userId, { mistakesCount: 0 });
    }
    return { success: true, deleted: rows.length };
  },
});

export const removeMistake = mutation({
  args: { mistakeId: v.id('mistakes') },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const row = await ctx.db.get(args.mistakeId);
    if (!row) return { success: false, error: 'Not found' };
    if (row.userId !== userId) throw new ConvexError({ code: 'FORBIDDEN' });
    await ctx.db.delete(args.mistakeId);
    await updateUserCounter(ctx, userId, 'mistakesCount', -1);
    return { success: true };
  },
});

// Log User Activity
export const logActivity = mutation({
  args: {
    activityType: v.string(), // VOCAB, READING, LISTENING, EXAM
    duration: v.optional(v.number()),
    itemsStudied: v.optional(v.number()),
    sessionId: v.optional(v.string()),
    surface: v.optional(v.string()),
    courseId: v.optional(v.string()),
    unitId: v.optional(v.number()),
    contentId: v.optional(v.string()),
    score: v.optional(v.number()),
    accuracy: v.optional(v.number()),
    result: v.optional(v.string()),
    source: v.optional(v.string()),
    metadata: v.optional(v.record(v.string(), v.union(v.string(), v.number(), v.boolean()))),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const module = normalizeLearningModule(args.activityType);
    await appendActivitySummary(ctx, userId, {
      sessionId: args.sessionId || `legacy-${module.toLowerCase()}-${Date.now()}`,
      module,
      surface: args.surface,
      courseId: args.courseId,
      unitId: args.unitId,
      contentId: args.contentId,
      durationSec: Math.max(0, (args.duration || 0) * 60),
      itemCount: args.itemsStudied,
      score: args.score,
      accuracy: args.accuracy,
      result: args.result,
      source: args.source || 'legacy_activity',
      metadata: args.metadata,
      eventAt: Date.now(),
    });

    return { success: true };
  },
});

// Update Learning Progress (Last Accessed)
export const updateLearningProgress = mutation({
  args: {
    lastInstitute: v.optional(v.string()),
    lastLevel: v.optional(v.number()),
    lastUnit: v.optional(v.number()),
    lastModule: v.optional(v.string()),
    lastGrammarId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError({ code: 'USER_NOT_FOUND' });

    const { lastInstitute, lastLevel, lastUnit, lastModule, lastGrammarId } = args;

    const updates: {
      lastInstitute?: string;
      lastLevel?: number;
      lastUnit?: number;
      lastModule?: string;
      lastGrammarId?: string;
    } = {};
    if (lastInstitute !== undefined) updates.lastInstitute = lastInstitute;
    if (lastLevel !== undefined) updates.lastLevel = lastLevel;
    if (lastUnit !== undefined) updates.lastUnit = lastUnit;
    if (lastGrammarId !== undefined) updates.lastGrammarId = lastGrammarId;
    if (lastModule !== undefined) {
      updates.lastModule =
        normalizeLastModuleValue(lastModule) || normalizeLearningModule(lastModule);
    }

    await ctx.db.patch(user._id, updates);

    return { success: true };
  },
});

// Delete Exam Attempt
// Delete Exam Attempt
export const deleteExamAttempt = mutation({
  args: {
    attemptId: v.id('exam_attempts'),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);

    // 2. Fetch Attempt
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt) {
      return { success: false, error: 'Attempt not found' };
    }

    // 3. Verify Ownership
    if (attempt.userId !== userId) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'You can only delete your own attempts',
      });
    }

    // 4. Delete
    await ctx.db.delete(args.attemptId);
    return { success: true };
  },
});
