import { mutation, query, internalMutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { paginationOptsValidator, makeFunctionReference } from 'convex/server';
import type { FunctionReference } from 'convex/server';
import { getAuthUserId, getOptionalAuthUserId, requireAdmin } from './utils';
import type { Doc, Id } from './_generated/dataModel';
import { normalizeAnswerMap } from './validation';
import { topikLogger } from './logger';
import {
  evaluateTopikExamAccess,
  resolveEntitlementPlan,
  resolveExamAccessLevel,
} from './entitlements';
import { normalizeStoragePublicUrl } from './spacesConfig';

type AutoSubmitArgs = { sessionId: Id<'exam_sessions'> };
const DEFAULT_TOPIK_EXAMS_LIMIT = 200;

const autoSubmitMutation = makeFunctionReference<'mutation', AutoSubmitArgs, void>(
  'topik:autoSubmit'
) as unknown as FunctionReference<'mutation', 'internal', AutoSubmitArgs, void>;

type StorageResolverContext = {
  storage: {
    getUrl: (storageId: string) => Promise<string | null>;
  };
};

// Helper to resolve storage URL (handles ID or stale URL)
export async function resolveUrl(ctx: StorageResolverContext, urlOrId?: string) {
  if (!urlOrId) return undefined;

  // If it's effectively a URL
  if (urlOrId.startsWith('http')) {
    // Check if it's a convex storage URL (format: .../api/storage/<ID>)
    const match = urlOrId.match(/\/api\/storage\/([^/]+)$/);
    if (match && match[1]) {
      // Refresh the signed URL using the ID
      return (await ctx.storage.getUrl(match[1])) || urlOrId;
    }
    return normalizeStoragePublicUrl(urlOrId) || urlOrId;
  }

  // Assume it's a Storage ID
  return (await ctx.storage.getUrl(urlOrId)) || undefined;
}

// ============================================
// TOPIK DTOs
// ============================================

export type TopikQuestionDto = {
  id: number;
  number: number;
  passage: string;
  question: string;
  contextBox?: string;
  options: string[];
  correctAnswer: number;
  image?: string;
  optionImages?: string[];
  explanation?: string;
  score: number;
  instruction?: string;
  layout?: TopikQuestionLayout;
  groupCount?: number;
};

export type TopikQuestionLayout = 'DEFAULT' | 'IMAGE' | 'NEWS_HEADLINE' | 'INSERT_BOX';
export type TopikExamType = 'READING' | 'LISTENING' | 'WRITING';
export type TopikPaperType = 'A' | 'B';
export type TopikExamLevel = 1 | 2;

export type TopikExamDto = {
  id: string; // Legacy ID
  _id: string;
  title: string;
  round: number;
  level: TopikExamLevel;
  type: TopikExamType;
  paperType?: TopikPaperType;
  timeLimit: number;
  audioUrl?: string;
  description?: string;
  isPaid?: boolean;
  accessLevel?: 'FREE_SAMPLE' | 'PRO';
  scheduledAt?: number;
  createdAt: number;
  questions: TopikQuestionDto[];
};

type TopikExamDoc = Doc<'topik_exams'>;

const normalizeTopikExamType = (type: string): TopikExamType => {
  if (type === 'READING' || type === 'LISTENING' || type === 'WRITING') return type;
  return 'READING';
};

const normalizeTopikPaperType = (paperType?: string): TopikPaperType | undefined => {
  if (paperType === 'A' || paperType === 'B') return paperType;
  return undefined;
};

const inferTopikExamLevelFromTitle = (title: string): TopikExamLevel => {
  return title.includes('TOPIK I') && !title.includes('TOPIK II') ? 1 : 2;
};

const normalizeTopikExamLevel = (level: number | undefined, title: string): TopikExamLevel => {
  if (level === 1 || level === 2) return level;
  return inferTopikExamLevelFromTitle(title);
};

const normalizeTopikQuestionLayout = (layout?: string): TopikQuestionLayout | undefined => {
  if (
    layout === 'DEFAULT' ||
    layout === 'IMAGE' ||
    layout === 'NEWS_HEADLINE' ||
    layout === 'INSERT_BOX'
  ) {
    return layout;
  }
  return undefined;
};

const toTopikExamDto = async (
  ctx: StorageResolverContext,
  exam: TopikExamDoc
): Promise<TopikExamDto> => ({
  id: exam.legacyId?.trim() || String(exam._id),
  _id: String(exam._id),
  title: exam.title,
  round: exam.round,
  level: normalizeTopikExamLevel(exam.level, exam.title),
  type: normalizeTopikExamType(exam.type),
  paperType: normalizeTopikPaperType(exam.paperType),
  timeLimit: exam.timeLimit,
  audioUrl: await resolveUrl(ctx, exam.audioUrl),
  description: exam.description,
  isPaid: exam.isPaid,
  accessLevel: resolveExamAccessLevel(exam),
  scheduledAt: exam.scheduledAt,
  createdAt: exam.createdAt ?? exam._creationTime,
  // Metadata query keeps payload small while satisfying frontend TopikExam shape.
  questions: [],
});

// ============================================
// TOPIK Exam CRUD Functions
// ============================================

// Get all exams (metadata only, no questions) - supports pagination
export const getExams = query({
  args: {
    paginationOpts: v.optional(paginationOptsValidator),
    type: v.optional(v.union(v.literal('READING'), v.literal('LISTENING'), v.literal('WRITING'))),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(args.limit ?? DEFAULT_TOPIK_EXAMS_LIMIT, 500));
    const examType = args.type;
    const examsQuery = examType
      ? ctx.db
          .query('topik_exams')
          .withIndex('by_type', q => q.eq('type', examType))
          .order('desc')
      : ctx.db.query('topik_exams').order('desc');

    if (args.paginationOpts) {
      const results = await examsQuery.paginate(args.paginationOpts);
      const pageWithUrls = await Promise.all(results.page.map(exam => toTopikExamDto(ctx, exam)));

      return {
        ...results,
        page: pageWithUrls,
      };
    }

    const exams = await examsQuery.take(limit);
    return Promise.all(exams.map(exam => toTopikExamDto(ctx, exam)));
  },
});

export const getUpcoming = query({
  args: {},
  handler: async (ctx): Promise<TopikExamDto | null> => {
    const now = Date.now();
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_scheduledAt', q => q.gte('scheduledAt', now))
      .order('asc')
      .first();

    if (!exam) return null;
    return toTopikExamDto(ctx, exam);
  },
});

// Get single exam by legacy ID
export const getExamById = query({
  args: {
    examId: v.string(), // Legacy ID like "exam-123456"
  },
  handler: async (ctx, args): Promise<TopikExamDto | null> => {
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', args.examId))
      .first();

    if (!exam) return null;
    return toTopikExamDto(ctx, exam);
  },
});

// Get questions for an exam
export const getExamQuestions = query({
  args: {
    examId: v.string(), // Legacy ID
  },
  handler: async (ctx, args): Promise<TopikQuestionDto[]> => {
    const userId = await getAuthUserId(ctx);

    // Find exam by legacy ID
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', args.examId))
      .first();

    if (!exam) return [];
    const user = await ctx.db.get(userId);
    const plan = resolveEntitlementPlan(user);
    const access = evaluateTopikExamAccess(plan, exam);
    if (!access.allowed) {
      throw new ConvexError({
        code: 'SUBSCRIPTION_REQUIRED',
        reason: access.reason,
        upgradeSource: access.upgradeSource,
      });
    }

    // Get all questions for this exam
    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    // Sort by number and format for frontend
    const sortedQuestions = questions.slice().sort((a, b) => a.number - b.number);

    return Promise.all(
      sortedQuestions.map(async q => ({
        id: q.number,
        number: q.number,
        passage: q.passage || '',
        question: q.question,
        contextBox: q.contextBox,
        options: q.options,
        correctAnswer: q.correctAnswer,
        image: await resolveUrl(ctx, q.image),
        optionImages: q.optionImages
          ? ((await Promise.all(q.optionImages.map(img => resolveUrl(ctx, img)))) as string[])
          : undefined,
        explanation: q.explanation,
        score: q.score,
        instruction: q.instruction,
        layout: normalizeTopikQuestionLayout(q.layout),
        groupCount: q.groupCount,
      }))
    );
  },
});

// ============================================
// Exam Session Management (Server-Side Timer)
// ============================================

// Start an exam session - creates session with fixed endTime
export const startExam = mutation({
  args: {
    examId: v.string(), // Legacy ID
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);

    // Find the exam by legacy ID
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', args.examId))
      .first();

    if (!exam) {
      throw new ConvexError({ code: 'EXAM_NOT_FOUND' });
    }
    const user = await ctx.db.get(userId);
    const plan = resolveEntitlementPlan(user);
    const access = evaluateTopikExamAccess(plan, exam);
    if (!access.allowed) {
      throw new ConvexError({
        code: 'SUBSCRIPTION_REQUIRED',
        reason: access.reason,
        upgradeSource: access.upgradeSource,
      });
    }

    // Check if an active session already exists for this user+exam
    const existingSession = await ctx.db
      .query('exam_sessions')
      .withIndex('by_user_exam', q => q.eq('userId', userId).eq('examId', exam._id))
      .order('desc')
      .filter(q => q.eq(q.field('status'), 'IN_PROGRESS'))
      .first();

    if (existingSession?.status === 'IN_PROGRESS') {
      // Return existing active session
      return {
        sessionId: existingSession._id,
        startTime: existingSession.startTime,
        endTime: existingSession.endTime,
        answers: existingSession.answers || {},
        status: existingSession.status,
        resuming: true,
      };
    }

    // Calculate times
    const now = Date.now();
    const durationMs = (exam.timeLimit || 70) * 60 * 1000; // Convert minutes to ms
    const endTime = now + durationMs;

    // Create new session
    const sessionId = await ctx.db.insert('exam_sessions', {
      userId: userId,
      examId: exam._id,
      status: 'IN_PROGRESS',
      startTime: now,
      endTime,
      answers: {},
      createdAt: now,
    });

    // Schedule auto-submit job at endTime
    const scheduledJobId = await ctx.scheduler.runAt(endTime, autoSubmitMutation, { sessionId });

    // Update session with scheduled job ID
    await ctx.db.patch(sessionId, { scheduledJobId });

    return {
      sessionId,
      startTime: now,
      endTime,
      answers: {},
      status: 'IN_PROGRESS',
      resuming: false,
    };
  },
});

// Get current session for an exam
export const getSession = query({
  args: {
    examId: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);

    // Find exam
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', args.examId))
      .first();
    if (!exam) return null;
    const user = await ctx.db.get(userId);
    const plan = resolveEntitlementPlan(user);
    const access = evaluateTopikExamAccess(plan, exam);
    if (!access.allowed) {
      throw new ConvexError({
        code: 'SUBSCRIPTION_REQUIRED',
        reason: access.reason,
        upgradeSource: access.upgradeSource,
      });
    }

    // Find session
    const session = await ctx.db
      .query('exam_sessions')
      .withIndex('by_user_exam', q => q.eq('userId', userId).eq('examId', exam._id))
      .order('desc')
      .first();

    if (!session) return null;

    return {
      sessionId: session._id,
      status: session.status,
      startTime: session.startTime,
      endTime: session.endTime,
      answers: session.answers || {},
      score: session.score,
      completedAt: session.completedAt,
    };
  },
});

// Get recent completed exam sessions for current user
export const getMyHistory = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const limit = Math.max(1, Math.min(args.limit ?? 10, 50));

    const sessions = await ctx.db
      .query('exam_sessions')
      .withIndex('by_user', q => q.eq('userId', userId))
      .collect();

    const completedSessions = sessions
      .filter(
        session =>
          (session.status === 'COMPLETED' || session.status === 'AUTO_SUBMITTED') &&
          typeof session.score === 'number'
      )
      .sort((a, b) => {
        const bTime = b.completedAt ?? b.createdAt;
        const aTime = a.completedAt ?? a.createdAt;
        return bTime - aTime;
      })
      .slice(0, limit);

    if (completedSessions.length === 0) {
      return [];
    }

    const uniqueExamIds = [...new Set(completedSessions.map(session => String(session.examId)))];
    const examPairs = await Promise.all(
      uniqueExamIds.map(async examId => {
        const examDoc = await ctx.db.get(examId as Id<'topik_exams'>);
        return [examId, examDoc] as const;
      })
    );
    const examMap = new Map(examPairs);

    return completedSessions.map(session => {
      const exam = examMap.get(String(session.examId));
      return {
        id: String(session._id),
        examId: exam?.legacyId?.trim() || String(session.examId),
        examTitle: exam?.title || 'TOPIK 模拟题',
        score: session.score ?? 0,
        submittedAt: session.completedAt ?? session.createdAt,
        status: session.status,
      };
    });
  },
});

export const getLobbyStats = query({
  args: {},
  handler: async ctx => {
    const userId = await getOptionalAuthUserId(ctx);
    const now = Date.now();

    // 1. Get upcoming exam
    const upcoming = await ctx.db
      .query('topik_exams')
      .withIndex('by_scheduledAt', q => q.gte('scheduledAt', now))
      .order('asc')
      .first();

    // 2. Get past performance for weak points
    let weakAreas: Array<{ type: string; score: number; label: string; subLabel: string }> = [];

    if (userId) {
      const objectiveSessions = await ctx.db
        .query('exam_sessions')
        .withIndex('by_user', q => q.eq('userId', userId))
        .filter(q => q.neq(q.field('status'), 'IN_PROGRESS'))
        .collect();

      const writingSessions = await ctx.db
        .query('topik_writing_sessions')
        .withIndex('by_user', q => q.eq('userId', userId))
        .filter(q => q.neq(q.field('status'), 'IN_PROGRESS'))
        .collect();

      // Aggregate by type
      const statsByType: Record<string, { totalScore: number; count: number; maxScore: number }> =
        {};

      for (const s of objectiveSessions) {
        const exam = await ctx.db.get(s.examId);
        if (!exam) continue;
        const type = exam.type; // READING or LISTENING
        if (!statsByType[type]) statsByType[type] = { totalScore: 0, count: 0, maxScore: 0 };
        statsByType[type].totalScore += s.score ?? 0;
        statsByType[type].count += 1;
        statsByType[type].maxScore += 100; // Assuming 100 for now
      }

      for (const s of writingSessions) {
        if (!statsByType['WRITING'])
          statsByType['WRITING'] = { totalScore: 0, count: 0, maxScore: 0 };
        statsByType['WRITING'].totalScore += s.totalScore ?? 0;
        statsByType['WRITING'].count += 1;
        statsByType['WRITING'].maxScore += 100;
      }

      weakAreas = Object.entries(statsByType)
        .map(([type, stats]) => ({
          type,
          score: Math.round((stats.totalScore / stats.maxScore) * 100),
          label: type === 'READING' ? '읽기' : type === 'LISTENING' ? '듣기' : '쓰기',
          subLabel: type === 'READING' ? '长文章' : type === 'LISTENING' ? '高级听力' : '论说文', // Simplified fallback
        }))
        .sort((a, b) => a.score - b.score)
        .slice(0, 3);
    }

    return {
      upcomingExam: upcoming
        ? {
            round: upcoming.round,
            date: upcoming.scheduledAt,
            title: upcoming.title,
          }
        : null,
      weakAreas,
    };
  },
});

// Update answers during exam (saves progress)
export const updateAnswers = mutation({
  args: {
    sessionId: v.id('exam_sessions'),
    answers: v.record(v.string(), v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    let normalizedAnswers: Record<string, number>;
    try {
      normalizedAnswers = normalizeAnswerMap(args.answers);
    } catch (error) {
      throw new ConvexError({
        code: 'INVALID_ANSWERS_PAYLOAD',
        message: (error as Error).message,
      });
    }

    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new ConvexError({ code: 'SESSION_NOT_FOUND' });
    }
    if (session.userId !== userId) {
      throw new ConvexError({ code: 'FORBIDDEN' });
    }

    // Verify session is still in progress
    if (session.status !== 'IN_PROGRESS') {
      throw new ConvexError({ code: 'SESSION_ALREADY_COMPLETED' });
    }

    // Verify time hasn't expired
    if (Date.now() > session.endTime) {
      throw new ConvexError({ code: 'SESSION_EXPIRED' });
    }

    // Update answers
    await ctx.db.patch(args.sessionId, { answers: normalizedAnswers });

    return { success: true };
  },
});

// Submit exam manually (before timer expires)
export const submitExam = mutation({
  args: {
    sessionId: v.id('exam_sessions'),
    answers: v.record(v.string(), v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    let answers: Record<string, number>;
    try {
      answers = normalizeAnswerMap(args.answers);
    } catch (error) {
      throw new ConvexError({
        code: 'INVALID_ANSWERS_PAYLOAD',
        message: (error as Error).message,
      });
    }

    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      throw new ConvexError({ code: 'SESSION_NOT_FOUND' });
    }
    if (session.userId !== userId) {
      throw new ConvexError({ code: 'FORBIDDEN' });
    }

    if (session.status !== 'IN_PROGRESS') {
      throw new ConvexError({ code: 'SESSION_ALREADY_COMPLETED' });
    }

    // Get exam and questions to calculate score
    const exam = await ctx.db.get(session.examId);
    if (!exam) {
      throw new ConvexError({ code: 'EXAM_NOT_FOUND' });
    }

    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    // Calculate score
    let score = 0;
    for (const q of questions) {
      if (answers[q.number] === q.correctAnswer) {
        score += q.score;
      }
    }

    // Mark session as completed
    const now = Date.now();
    await ctx.db.patch(args.sessionId, {
      status: 'COMPLETED',
      answers,
      score,
      completedAt: now,
    });

    // Cancel the scheduled auto-submit if it exists
    if (session.scheduledJobId) {
      try {
        await ctx.scheduler.cancel(session.scheduledJobId);
      } catch (e) {
        // Job may have already run or been cancelled
        topikLogger.warn('Could not cancel scheduled job', {
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }

    return {
      success: true,
      score,
      totalQuestions: questions.length,
      completedAt: now,
    };
  },
});

// Internal mutation for auto-submit (called by scheduler)
export const autoSubmit = internalMutation({
  args: {
    sessionId: v.id('exam_sessions'),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) {
      topikLogger.info('autoSubmit: Session not found: ' + args.sessionId);
      return;
    }

    // Only auto-submit if still in progress
    if (session.status !== 'IN_PROGRESS') {
      topikLogger.info('autoSubmit: Session already completed: ' + session.status);
      return;
    }

    // Get exam and questions
    const exam = await ctx.db.get(session.examId);
    if (!exam) {
      topikLogger.info('autoSubmit: Exam not found');
      return;
    }

    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    // Calculate score from saved answers
    let score = 0;
    const answers = session.answers || {};
    for (const q of questions) {
      if (answers[q.number] === q.correctAnswer) {
        score += q.score;
      }
    }

    // Mark as auto-submitted
    await ctx.db.patch(args.sessionId, {
      status: 'AUTO_SUBMITTED',
      score,
      completedAt: Date.now(),
    });

    topikLogger.info(`autoSubmit: Session auto-submitted: ${args.sessionId} Score: ${score}`);
  },
});

// ============================================
// Admin Functions (CRUD)
// ============================================

// Save exam (create or update) with questions
export const saveExam = mutation({
  args: {
    id: v.string(), // Legacy ID
    title: v.string(),
    round: v.number(),
    level: v.optional(v.union(v.literal(1), v.literal(2))),
    type: v.string(),
    paperType: v.optional(v.string()),
    timeLimit: v.number(),
    audioUrl: v.optional(v.string()),
    description: v.optional(v.string()),
    isPaid: v.optional(v.boolean()),
    accessLevel: v.optional(v.string()),
    scheduledAt: v.optional(v.number()),
    questions: v.array(
      v.object({
        id: v.number(),
        number: v.optional(v.number()),
        passage: v.optional(v.string()),
        question: v.string(),
        contextBox: v.optional(v.string()),
        options: v.array(v.string()),
        correctAnswer: v.number(),
        image: v.optional(v.string()),
        optionImages: v.optional(v.array(v.string())),
        explanation: v.optional(v.string()),
        score: v.number(),
        instruction: v.optional(v.string()),
        layout: v.optional(v.string()),
        groupCount: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const { id, questions, ...examData } = args;
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', id))
      .first();
    const accessLevel = (examData.accessLevel || '').trim().toUpperCase();
    const normalizedAccessLevel =
      accessLevel === 'FREE_SAMPLE' || accessLevel === 'PRO'
        ? accessLevel
        : examData.isPaid
          ? 'PRO'
          : 'FREE_SAMPLE';
    const normalizedScheduledAt =
      typeof examData.scheduledAt === 'number' && Number.isFinite(examData.scheduledAt)
        ? examData.scheduledAt
        : exam?.scheduledAt;
    const normalizedExamData = {
      ...examData,
      level: normalizeTopikExamLevel(examData.level ?? exam?.level, examData.title),
      type: normalizeTopikExamType(examData.type),
      paperType: normalizeTopikPaperType(examData.paperType),
      isPaid: normalizedAccessLevel === 'PRO',
      accessLevel: normalizedAccessLevel,
      scheduledAt: normalizedScheduledAt,
    };

    let examConvexId: Id<'topik_exams'>;

    if (exam) {
      // Update existing exam
      await ctx.db.patch(exam._id, {
        ...normalizedExamData,
      });
      examConvexId = exam._id;

      // Delete existing questions for this exam
      const existingQuestions = await ctx.db
        .query('topik_questions')
        .withIndex('by_exam', q => q.eq('examId', exam._id))
        .collect();

      await Promise.all(existingQuestions.map(q => ctx.db.delete(q._id)));
    } else {
      // Create new exam
      examConvexId = await ctx.db.insert('topik_exams', {
        legacyId: id,
        ...normalizedExamData,
        createdAt: Date.now(),
      });
    }

    // Insert all questions
    await Promise.all(
      questions.map(q =>
        ctx.db.insert('topik_questions', {
          examId: examConvexId,
          number: q.number ?? q.id,
          passage: q.passage,
          question: q.question,
          contextBox: q.contextBox,
          options: q.options,
          correctAnswer: q.correctAnswer,
          image: q.image,
          optionImages: q.optionImages,
          explanation: q.explanation,
          score: q.score,
          instruction: q.instruction,
          layout: normalizeTopikQuestionLayout(q.layout),
          groupCount: q.groupCount,
        })
      )
    );

    return { success: true, examId: id };
  },
});

// Delete exam and all its questions
export const deleteExam = mutation({
  args: {
    examId: v.string(), // Legacy ID
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    // Find exam
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_legacy_id', q => q.eq('legacyId', args.examId))
      .first();

    if (!exam) {
      return { success: false, error: 'Exam not found' };
    }

    // Delete all questions first
    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    await Promise.all(questions.map(q => ctx.db.delete(q._id)));

    // Delete exam
    await ctx.db.delete(exam._id);

    return { success: true };
  },
});

// Migration: Update Q46 question text for all exams
export const updateQ46QuestionText = mutation({
  args: {},
  handler: async ctx => {
    await requireAdmin(ctx);
    const newQuestionText = '위 글에서 <보기>의 글이 들어가기에 가장 알맞은 곳을 고르십시오.';

    // Get all Q46 questions across all exams
    const allQuestions = await ctx.db.query('topik_questions').collect();
    const q46Questions = allQuestions.filter(q => q.number === 46);

    topikLogger.info(`Found ${q46Questions.length} Q46 questions to update`);

    let updatedCount = 0;
    for (const q of q46Questions) {
      await ctx.db.patch(q._id, { question: newQuestionText });
      updatedCount++;
    }

    return {
      success: true,
      message: `Updated ${updatedCount} Q46 questions to: "${newQuestionText}"`,
    };
  },
});

// Diagnostic: Check for duplicate questions in an exam
export const checkExamQuestions = mutation({
  args: {
    round: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    // Find exam by round
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_round', q => q.eq('round', args.round))
      .first();

    if (!exam) {
      return { success: false, error: `Exam with round ${args.round} not found` };
    }

    // Get all questions for this exam
    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    // Check for duplicates by question number
    const numberCounts: Record<number, number> = {};
    const duplicates: number[] = [];

    for (const q of questions) {
      numberCounts[q.number] = (numberCounts[q.number] || 0) + 1;
      if (numberCounts[q.number] > 1) {
        duplicates.push(q.number);
      }
    }

    return {
      success: true,
      examId: exam.legacyId,
      examTitle: exam.title,
      totalQuestions: questions.length,
      questionNumbers: questions.map(q => q.number).sort((a, b) => a - b),
      duplicateNumbers: [...new Set(duplicates)],
      hasDuplicates: duplicates.length > 0,
    };
  },
});

// Fix: Remove duplicate questions from an exam
export const removeDuplicateQuestions = mutation({
  args: {
    round: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    // Find exam by round
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_round', q => q.eq('round', args.round))
      .first();

    if (!exam) {
      return { success: false, error: `Exam with round ${args.round} not found` };
    }

    // Get all questions for this exam
    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    // Find and remove duplicates (keep the first one for each number)
    const seen: Record<number, boolean> = {};
    let removedCount = 0;

    for (const q of questions) {
      if (seen[q.number]) {
        // This is a duplicate, remove it
        await ctx.db.delete(q._id);
        removedCount++;
      } else {
        seen[q.number] = true;
      }
    }

    return {
      success: true,
      message: `Removed ${removedCount} duplicate questions from exam round ${args.round}`,
      removedCount,
    };
  },
});

// Migration: Update Q39-41 for specific exam rounds (91, 96) - new format without 보기
export const updateQ39to41ForNewFormat = mutation({
  args: {
    round: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const newInstruction =
      '※ [39～41] 주어진 문장이 들어갈 곳으로 가장 알맞은 것을 고르십시오. (각 2점)';

    // Find exam by round
    const exam = await ctx.db
      .query('topik_exams')
      .withIndex('by_round', q => q.eq('round', args.round))
      .first();

    if (!exam) {
      return { success: false, error: `Exam with round ${args.round} not found` };
    }

    // Get Q39-41 for this exam
    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();

    const q39to41 = questions.filter(q => q.number >= 39 && q.number <= 41);

    let updatedCount = 0;
    for (const q of q39to41) {
      // Only update instruction - keep contextBox as is
      await ctx.db.patch(q._id, {
        instruction: newInstruction,
      });
      updatedCount++;
    }

    return {
      success: true,
      message: `Updated instruction for ${updatedCount} questions (Q39-41) for exam round ${args.round}`,
      examTitle: exam.title,
    };
  },
});
