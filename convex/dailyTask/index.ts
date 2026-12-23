import { ConvexError, v } from 'convex/values';
import { api } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { getAuthUserId } from '../utils';
import type { GoalProfileDto } from '../onboarding/index';
import {
  buildDailyTaskPlan,
  DAILY_TASK_VERSION,
  resolveDailyTaskPath,
  type DailyTaskBuildSignals,
  type DailyTaskItemDto,
  type DailyTaskKind,
  type DailyTaskPlanDto,
} from './shared';

type DailyTaskReadCtx = QueryCtx & Pick<ActionCtx, 'runQuery'>;
type DailyTaskWriteCtx = MutationCtx & Pick<ActionCtx, 'runQuery'>;
type DailyTaskCtx = DailyTaskReadCtx | DailyTaskWriteCtx;

function normalizePersistedTaskLinkPath(
  task: Doc<'daily_task_plan'>['tasks'][number]
): string | undefined {
  const kind = task.kind as DailyTaskKind;
  if (kind === 'vocab_20' && task.linkPath === '/review') {
    return resolveDailyTaskPath(kind);
  }
  return task.linkPath;
}

function toPlanDto(doc: Doc<'daily_task_plan'>): DailyTaskPlanDto {
  return {
    id: String(doc._id),
    date: doc.date,
    status: doc.status === 'completed' ? 'completed' : 'ready',
    goalProfileId: doc.goalProfileId ? String(doc.goalProfileId) : undefined,
    taskVersion: doc.taskVersion,
    source: doc.source,
    rationale: doc.rationale,
    tasks: doc.tasks.map(task => ({
      taskId: task.taskId,
      kind: task.kind as DailyTaskKind,
      title: task.title,
      description: task.description,
      targetCount: task.targetCount,
      currentCount: task.currentCount,
      completed: task.completed,
      linkPath: normalizePersistedTaskLinkPath(task),
      assetType: task.assetType,
      assetRefId: task.assetRefId,
      metadata: task.metadata,
    })),
    reviewSummary: doc.reviewSummary,
    generatedAt: doc.generatedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    completedAt: doc.completedAt,
  };
}

async function getPersistedPlanByDate(
  ctx: QueryCtx | MutationCtx,
  userId: Id<'users'>,
  date: string
): Promise<Doc<'daily_task_plan'> | null> {
  return ctx.db
    .query('daily_task_plan')
    .withIndex('by_user_date', q => q.eq('userId', userId).eq('date', date))
    .first();
}

async function getOnboardingProfile(ctx: DailyTaskCtx): Promise<GoalProfileDto | null> {
  const onboardingState = await ctx.runQuery(api.onboarding.getState, {});
  return onboardingState.profile;
}

export type DailyTaskDateArgs = {
  language?: string;
  localDate?: string;
  timezoneOffsetMinutes?: number;
};

/**
 * Resolve the client's local calendar date. Convex servers run in UTC, so
 * deriving "today" server-side showed yesterday's plan to UTC+9 users until
 * 09:00 local. The client sends its local YYYY-MM-DD plus
 * Date.getTimezoneOffset(); accept it only if it is within a day of the UTC
 * date (any real timezone) so a bogus value cannot create far-off plans.
 */
function resolveClientLocalDate(
  args: DailyTaskDateArgs | undefined,
  now: number
): { dateKey: string; todayStartTs: number } | null {
  const localDate = args?.localDate;
  const offset = args?.timezoneOffsetMinutes;
  if (!localDate || typeof offset !== 'number' || !Number.isFinite(offset)) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || Math.abs(offset) > 14 * 60) return null;
  // Local midnight as a UTC timestamp: UTC midnight + (UTC - local) offset.
  const todayStartTs = Date.UTC(y, m - 1, d) + offset * 60_000;
  if (Math.abs(now - todayStartTs) > 36 * 60 * 60 * 1000) return null;
  return { dateKey: localDate, todayStartTs };
}

async function getSignals(
  ctx: DailyTaskCtx,
  language?: string,
  localTodayStartTs?: number
): Promise<DailyTaskBuildSignals> {
  const reviewSummary = await ctx.runQuery(api.vocab.getReviewSummary, {});
  const weakGrammarPatterns = await ctx.runQuery(api.weakPoints.getWeakGrammarPatterns, {
    limit: 2,
    language,
  });
  const weakVocabCategories = await ctx.runQuery(api.weakPoints.getWeakVocabCategories, {
    limit: 2,
    language,
  });
  const writingWeaknesses = await ctx.runQuery(api.weakPoints.getWritingErrorsByKagas, {
    limit: 2,
    daysBack: 45,
  });
  const importedStudyStates = await ctx.runQuery(api.importedContent.listStudyStates, {
    limit: 1,
  });
  const userId = await getAuthUserId(ctx);
  const queuedNotes = await ctx.db
    .query('note_review_queue')
    .withIndex('by_user_status', q => q.eq('userId', userId).eq('status', 'queued'))
    .collect();
  const doneNotes = await ctx.db
    .query('note_review_queue')
    .withIndex('by_user_status', q => q.eq('userId', userId).eq('status', 'done'))
    .collect();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayStartTs = localTodayStartTs ?? todayStart.getTime();
  const now = Date.now();
  const dueSentences = await ctx.db
    .query('user_saved_sentences')
    .withIndex('by_user_due', q => q.eq('userId', userId).lte('fsrsDue', now))
    .collect();
  const dueGrammar = await ctx.db
    .query('user_grammar_saved')
    .withIndex('by_user_due', q => q.eq('userId', userId).lte('fsrsDue', now))
    .collect();
  const latestImported = importedStudyStates[0];
  const importedContinuation =
    latestImported?.nextSentenceId && latestImported.nextSentenceText
      ? {
          contentTitle: latestImported.title,
          sentenceId: String(latestImported.nextSentenceId),
          sentenceText: latestImported.nextSentenceText,
          progressPercent: latestImported.progressPercent,
        }
      : undefined;

  return {
    language: language?.startsWith('zh')
      ? 'zh'
      : language?.startsWith('vi')
        ? 'vi'
        : language?.startsWith('mn')
          ? 'mn'
          : 'en',
    reviewSummary,
    dueNoteCount: queuedNotes.length,
    dueSentenceCount: dueSentences.length,
    dueGrammarCount: dueGrammar.length,
    importedContinuation,
    writingWeaknesses,
    weakGrammarPatterns,
    weakVocabCategories,
    noteReviewDoneToday: doneNotes.filter(
      (item: Doc<'note_review_queue'>) => (item.reviewedAt ?? 0) >= todayStartTs
    ).length,
  };
}

async function buildPlan(
  ctx: DailyTaskCtx,
  dateArgs?: DailyTaskDateArgs
): Promise<DailyTaskPlanDto> {
  const userId = await getAuthUserId(ctx);
  const now = Date.now();
  const language = dateArgs?.language;
  const clientLocal = resolveClientLocalDate(dateArgs, now);
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  const dateKey =
    clientLocal?.dateKey ??
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate()
    ).padStart(2, '0')}`;

  const persisted = await getPersistedPlanByDate(ctx, userId, dateKey);
  const profile = await getOnboardingProfile(ctx);
  const signals = await getSignals(
    ctx,
    language ?? profile?.preferredLanguage,
    clientLocal?.todayStartTs
  );

  return buildDailyTaskPlan({
    ctx,
    userId,
    now,
    language,
    profile,
    persistedPlan: persisted ? toPlanDto(persisted) : null,
    signals,
    localDate: clientLocal?.dateKey,
    localTodayStart: clientLocal?.todayStartTs,
  });
}

async function upsertTodayPlan(
  ctx: DailyTaskWriteCtx,
  dateArgs?: DailyTaskDateArgs
): Promise<DailyTaskPlanDto> {
  const userId = await getAuthUserId(ctx);
  const plan = await buildPlan(ctx, dateArgs);
  const existing = await getPersistedPlanByDate(ctx, userId, plan.date);

  const tasks = plan.tasks.map(task => ({
    taskId: task.taskId,
    kind: task.kind,
    title: task.title,
    description: task.description,
    targetCount: task.targetCount,
    currentCount: task.currentCount,
    completed: task.completed,
    linkPath: task.linkPath,
    assetType: task.assetType,
    assetRefId: task.assetRefId,
    metadata: task.metadata,
  }));

  if (existing) {
    await ctx.db.patch(existing._id, {
      status: plan.status,
      goalProfileId: plan.goalProfileId as Id<'user_goal_profile'> | undefined,
      taskVersion: plan.taskVersion ?? DAILY_TASK_VERSION,
      source: plan.source,
      rationale: plan.rationale,
      tasks,
      reviewSummary: plan.reviewSummary,
      generatedAt: plan.generatedAt,
      updatedAt: plan.updatedAt ?? Date.now(),
      completedAt: plan.completedAt,
    });
    const updated = await ctx.db.get(existing._id);
    if (!updated) throw new ConvexError({ code: 'DAILY_TASK_PLAN_NOT_FOUND' });
    return toPlanDto(updated);
  }

  const insertedId = await ctx.db.insert('daily_task_plan', {
    userId,
    date: plan.date,
    status: plan.status,
    goalProfileId: plan.goalProfileId as Id<'user_goal_profile'> | undefined,
    taskVersion: plan.taskVersion ?? DAILY_TASK_VERSION,
    source: plan.source,
    rationale: plan.rationale,
    tasks,
    reviewSummary: plan.reviewSummary,
    generatedAt: plan.generatedAt,
    createdAt: plan.createdAt ?? Date.now(),
    updatedAt: plan.updatedAt ?? Date.now(),
    completedAt: plan.completedAt,
  });
  const inserted = await ctx.db.get(insertedId);
  if (!inserted) throw new ConvexError({ code: 'DAILY_TASK_PLAN_CREATE_FAILED' });
  return toPlanDto(inserted);
}

const dailyTaskDateArgValidators = {
  language: v.optional(v.string()),
  localDate: v.optional(v.string()),
  timezoneOffsetMinutes: v.optional(v.number()),
};

export const getTodayPlan = query({
  args: dailyTaskDateArgValidators,
  handler: async (ctx, args): Promise<DailyTaskPlanDto> => buildPlan(ctx as DailyTaskCtx, args),
});

export const generateTodayPlan = mutation({
  args: dailyTaskDateArgValidators,
  handler: async (ctx, args): Promise<DailyTaskPlanDto> =>
    upsertTodayPlan(ctx as DailyTaskWriteCtx, args),
});

export const updateTaskCompletion = mutation({
  args: {
    taskId: v.string(),
    completed: v.boolean(),
    currentCount: v.optional(v.number()),
    ...dailyTaskDateArgValidators,
  },
  handler: async (ctx, args): Promise<DailyTaskPlanDto> => {
    const plan = await upsertTodayPlan(ctx as DailyTaskWriteCtx, args);
    const userId = await getAuthUserId(ctx);
    const persisted = await getPersistedPlanByDate(ctx, userId, plan.date);
    if (!persisted) throw new ConvexError({ code: 'DAILY_TASK_PLAN_NOT_FOUND' });

    const updatedTasks: DailyTaskItemDto[] = plan.tasks.map(task => {
      if (task.taskId !== args.taskId) return task;
      const targetCount = task.targetCount ?? 1;
      const nextCurrentCount =
        typeof args.currentCount === 'number'
          ? Math.max(0, args.currentCount)
          : args.completed
            ? Math.max(task.currentCount ?? 0, targetCount)
            : (task.currentCount ?? 0);
      return {
        ...task,
        currentCount: nextCurrentCount,
        completed: args.completed || nextCurrentCount >= targetCount,
      };
    });

    const matched = updatedTasks.some(task => task.taskId === args.taskId);
    if (!matched) {
      throw new ConvexError({
        code: 'DAILY_TASK_NOT_FOUND',
        message: `Unknown task "${args.taskId}"`,
      });
    }

    const completedAt =
      updatedTasks.length > 0 && updatedTasks.every(task => task.completed)
        ? Date.now()
        : undefined;
    await ctx.db.patch(persisted._id, {
      tasks: updatedTasks.map(task => ({
        taskId: task.taskId,
        kind: task.kind,
        title: task.title,
        description: task.description,
        targetCount: task.targetCount,
        currentCount: task.currentCount,
        completed: task.completed,
        linkPath: task.linkPath,
        assetType: task.assetType,
        assetRefId: task.assetRefId,
        metadata: task.metadata,
      })),
      status: completedAt ? 'completed' : 'ready',
      updatedAt: Date.now(),
      completedAt,
    });

    const updated = await ctx.db.get(persisted._id);
    if (!updated) {
      throw new ConvexError({ code: 'DAILY_TASK_PLAN_NOT_FOUND' });
    }
    return toPlanDto(updated);
  },
});

export const scheduleTopikRewriteTask = mutation({
  args: {
    taskType: v.string(),
    promptPreview: v.string(),
    latestAttemptId: v.id('topik_writing_attempts'),
    revisionFocus: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args): Promise<DailyTaskPlanDto> => {
    const userId = await getAuthUserId(ctx);
    const attempt = await ctx.db.get(args.latestAttemptId);
    if (!attempt || attempt.userId !== userId) {
      throw new ConvexError({
        code: 'TOPIK_WRITING_ATTEMPT_NOT_FOUND',
      });
    }

    const plan = await upsertTodayPlan(ctx as DailyTaskWriteCtx);
    const persisted = await getPersistedPlanByDate(ctx, userId, plan.date);
    if (!persisted) throw new ConvexError({ code: 'DAILY_TASK_PLAN_NOT_FOUND' });

    const focus = (args.revisionFocus ?? [])
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, 3);
    const primaryFocus = focus[0] ?? '根据最近一次反馈重写同一道 TOPIK 写作题。';
    const taskId = `topik-rewrite:${String(args.latestAttemptId)}`;
    const linkPath = `/topik/writing-coach?rewriteTaskId=${encodeURIComponent(taskId)}`;
    const nextTask: DailyTaskItemDto = {
      taskId,
      kind: 'topik_rewrite',
      title: `同题重写 · Q${args.taskType}`,
      description: `下一次重写焦点：${primaryFocus}`,
      targetCount: 1,
      currentCount: 0,
      completed: false,
      linkPath,
      assetType: 'topik_rewrite',
      assetRefId: String(args.latestAttemptId),
      metadata: {
        manual: true,
        taskType: args.taskType,
        promptPreview: args.promptPreview.slice(0, 120),
        revisionFocus: focus.join('\n') || null,
        rewardXp: 24,
      },
    };

    const tasks = plan.tasks.some(task => task.taskId === taskId)
      ? plan.tasks.map(task =>
          task.taskId === taskId
            ? { ...nextTask, currentCount: task.currentCount, completed: task.completed }
            : task
        )
      : [...plan.tasks, nextTask];

    await ctx.db.patch(persisted._id, {
      tasks: tasks.map(task => ({
        taskId: task.taskId,
        kind: task.kind,
        title: task.title,
        description: task.description,
        targetCount: task.targetCount,
        currentCount: task.currentCount,
        completed: task.completed,
        linkPath: task.linkPath,
        assetType: task.assetType,
        assetRefId: task.assetRefId,
        metadata: task.metadata,
      })),
      status: tasks.every(task => task.completed) ? 'completed' : 'ready',
      updatedAt: Date.now(),
      completedAt: tasks.every(task => task.completed)
        ? (persisted.completedAt ?? Date.now())
        : undefined,
    });

    const updated = await ctx.db.get(persisted._id);
    if (!updated) {
      throw new ConvexError({ code: 'DAILY_TASK_PLAN_NOT_FOUND' });
    }
    return toPlanDto(updated);
  },
});
