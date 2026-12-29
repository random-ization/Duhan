/**
 * convex/aiWritingEvaluation.ts
 *
 * AI evaluation pipeline for TOPIK II writing submissions.
 *
 *  • saveEvaluation  — internalMutation: persists per-question AI scores and
 *                      updates the session status to EVALUATED with a totalScore.
 *  • evaluateSubmission — action: fetches session + questions, calls the
 *                         configured AI provider chain,
 *                         and calls saveEvaluation via ctx.runMutation.
 *  • getEvaluations  — query: returns all evaluation records for a session
 *                      (used by the frontend report component).
 */

import {
  action,
  internalMutation,
  internalQuery,
  query,
  type ActionCtx,
  type MutationCtx,
} from './_generated/server';
import { internal } from './_generated/api';
import { aiLogger } from './logger';
import { v } from 'convex/values';
import { getAuthUserId } from './utils';
import type { Doc, Id } from './_generated/dataModel';
import { parseJsonObjectFromModelContent, retryAsync } from './aiReliability';
import { runChatCompletionWithFallback } from './ai/chatClient';
import {
  BYOK_REQUIRED_CODE,
  BYOK_REQUIRED_MESSAGE,
  buildFastChatCompletionOptions,
  byokArgValidator,
  normalizeByokConfig,
  type ByokConfig,
} from './aiProviders';
import { clampInt, getRubricConfig, toPercent, type RubricConfig } from './topikRubric';
import { getAuthUserId as getActionAuthUserId } from '@convex-dev/auth/server';
import { makeFunctionReference } from 'convex/server';
import type { FunctionReference } from 'convex/server';

const claimEvaluationMutation = makeFunctionReference<
  'mutation',
  { sessionId: Id<'topik_writing_sessions'> },
  boolean
>('aiWritingEvaluation:claimEvaluation') as unknown as FunctionReference<
  'mutation',
  'internal',
  { sessionId: Id<'topik_writing_sessions'> },
  boolean
>;
const releaseEvaluationMutation = makeFunctionReference<
  'mutation',
  { sessionId: Id<'topik_writing_sessions'> },
  null
>('aiWritingEvaluation:releaseEvaluation') as unknown as FunctionReference<
  'mutation',
  'internal',
  { sessionId: Id<'topik_writing_sessions'> },
  null
>;

// ─── Shared dimension schema ──────────────────────────────────────────────────

const dimensionsSchema = v.object({
  taskAccomplishment: v.number(),
  developmentStructure: v.number(),
  languageUse: v.number(),
  wongojiRules: v.optional(v.number()),
});

// ─── Types ────────────────────────────────────────────────────────────────────

interface AiEvalResult {
  score: number;
  dimensions: {
    taskAccomplishment: number;
    developmentStructure: number;
    languageUse: number;
    wongojiRules?: number;
  };
  feedbackText: string;
  correctedText: string;
}

type SupportedAiResponseLanguage = 'zh' | 'en' | 'vi' | 'mn';

const AI_RESPONSE_LANGUAGE_LABELS: Record<SupportedAiResponseLanguage, string> = {
  zh: '简体中文 (Simplified Chinese)',
  en: 'English',
  vi: 'Tiếng Việt (Vietnamese)',
  mn: 'Монгол хэл (Mongolian)',
};

function normalizeAiResponseLanguage(language?: string): SupportedAiResponseLanguage {
  const normalized = (language || '').trim().toLowerCase();
  if (
    normalized === 'zh' ||
    normalized === 'zh-cn' ||
    normalized === 'zh-hans' ||
    normalized === 'cn'
  ) {
    return 'zh';
  }
  if (normalized === 'en' || normalized.startsWith('en-')) {
    return 'en';
  }
  if (normalized === 'vi' || normalized === 'vn' || normalized.startsWith('vi-')) {
    return 'vi';
  }
  if (normalized === 'mn' || normalized.startsWith('mn-')) {
    return 'mn';
  }
  return 'zh';
}

function fallbackFeedbackText(language: SupportedAiResponseLanguage): string {
  if (language === 'en') return 'Failed to generate feedback. Please try again.';
  if (language === 'vi') return 'Không thể tạo nhận xét. Vui lòng thử lại.';
  if (language === 'mn') return 'Санал хүсэлт үүсгэж чадсангүй. Дахин оролдоно уу.';
  return '评语生成失败，请重试。';
}

// ─── internalMutation: saveEvaluation ────────────────────────────────────────

export const saveEvaluation = internalMutation({
  args: {
    sessionId: v.id('topik_writing_sessions'),
    userId: v.id('users'),
    questionNumber: v.number(),
    score: v.number(),
    dimensions: dimensionsSchema,
    feedbackText: v.string(),
    correctedText: v.optional(v.string()),
    isLastQuestion: v.boolean(), // trigger session finalization when true
  },
  handler: async (ctx, args) => {
    const { isLastQuestion, ...evaluation } = args;
    await upsertEvaluation(ctx, evaluation);
    if (isLastQuestion) await finalizeSession(ctx, args.sessionId);
  },
});

export async function upsertEvaluation(
  ctx: MutationCtx,
  evaluation: Omit<Doc<'topik_writing_evaluations'>, '_id' | '_creationTime' | 'createdAt'>
) {
  const existing = await ctx.db
    .query('topik_writing_evaluations')
    .withIndex('by_session', q => q.eq('sessionId', evaluation.sessionId))
    .collect();
  const previous = existing.find(e => e.questionNumber === evaluation.questionNumber);

  if (previous) {
    await ctx.db.patch(previous._id, { ...evaluation, createdAt: Date.now() });
  } else {
    await ctx.db.insert('topik_writing_evaluations', { ...evaluation, createdAt: Date.now() });
  }
}

/** Mark the session EVALUATED with the sum of its per-question scores. */
export async function finalizeSession(ctx: MutationCtx, sessionId: Id<'topik_writing_sessions'>) {
  const evaluations = await ctx.db
    .query('topik_writing_evaluations')
    .withIndex('by_session', q => q.eq('sessionId', sessionId))
    .collect();
  const totalScore = evaluations.reduce((sum, e) => sum + e.score, 0);
  await ctx.db.patch(sessionId, { status: 'EVALUATED', totalScore });
  return totalScore;
}

// ─── action: evaluateSubmission ───────────────────────────────────────────────

export const evaluateSubmission = action({
  args: {
    sessionId: v.id('topik_writing_sessions'),
    language: v.optional(v.string()),
    /** Caller's own API key (BYOK). Evaluation is billed to it and the key
     *  is used only for this request — never stored, never scheduled. */
    byok: v.optional(byokArgValidator),
  },
  handler: async (ctx, { sessionId, language, byok }) => {
    if (!normalizeByokConfig(byok)) {
      return {
        success: false,
        errorCode: BYOK_REQUIRED_CODE,
        error: BYOK_REQUIRED_MESSAGE,
        questionsEvaluated: 0,
      };
    }
    const callerId = (await getActionAuthUserId(ctx).catch(() => null)) as Id<'users'> | null;
    if (!callerId) throw new Error('UNAUTHORIZED');
    // 1. Fetch session and verify it belongs to the caller.
    const session = (await ctx.runQuery(internal.aiWritingEvaluation.getSessionInternal, {
      sessionId,
    })) as {
      _id: Id<'topik_writing_sessions'>;
      userId: Id<'users'>;
      examId: Id<'topik_exams'>;
      status: string;
      answers: Record<string, string>;
      endTime: number;
      startTime: number;
    } | null;

    if (!session) throw new Error('Session not found');
    if (session.userId !== callerId) throw new Error('FORBIDDEN');
    const userId = session.userId;
    if (session.status === 'EVALUATED') {
      return { success: true, questionsEvaluated: 0 };
    }
    // Claim the session so concurrent triggers (report auto-start, retry,
    // second tab) cannot double-bill the caller's key.
    const claimed = await ctx.runMutation(claimEvaluationMutation, { sessionId });
    if (!claimed) {
      return {
        success: false,
        errorCode: 'EVALUATION_ALREADY_RUNNING',
        error: 'Evaluation is already running.',
        questionsEvaluated: 0,
      };
    }
    try {
      return await evaluateClaimedSession(ctx, {
        sessionId,
        userId,
        examId: session.examId,
        answers: (session.answers as Record<string, string>) ?? {},
        language,
        byok,
      });
    } catch (error) {
      await ctx.runMutation(releaseEvaluationMutation, { sessionId }).catch(() => undefined);
      throw error;
    }
  },
});

async function evaluateClaimedSession(
  ctx: ActionCtx,
  args: {
    sessionId: Id<'topik_writing_sessions'>;
    userId: Id<'users'>;
    examId: Id<'topik_exams'>;
    answers: Record<string, string>;
    language?: string;
    byok?: ByokConfig;
  }
) {
  const { sessionId, userId, language, byok } = args;

  // 2. Fetch writing questions for this exam
  const questions = (await ctx.runQuery(internal.aiWritingEvaluation.getWritingQuestionsInternal, {
    examId: args.examId,
  })) as Array<{
    _id: string;
    number: number;
    questionType: string;
    instruction?: string;
    contextBox?: string;
    image?: string;
    score: number;
  }>;

  const answers: Record<string, string> = args.answers;
  const responseLanguage = normalizeAiResponseLanguage(language);

  // 3. Evaluate each question independently.
  // Run model calls in parallel to cut end-to-end latency for the report.
  const questionsSorted = [...questions].sort((a, b) => a.number - b.number);
  const evaluated = await Promise.all(
    questionsSorted.map(async q => {
      const answerText = answers[String(q.number)] ?? '';

      // No mock scoring: if the caller's key/model fails, surface the
      // error and leave the session EVALUATING so it can be retried,
      // instead of persisting fabricated scores.
      const result = await callAiProvider(q, answerText, responseLanguage, byok);
      return { question: q, result };
    })
  );

  // Persist in sorted order so finalization remains deterministic.
  for (let i = 0; i < evaluated.length; i += 1) {
    const { question, result } = evaluated[i];
    await ctx.runMutation(internal.aiWritingEvaluation.saveEvaluation, {
      sessionId,
      userId,
      questionNumber: question.number,
      score: result.score,
      dimensions: result.dimensions,
      feedbackText: result.feedbackText,
      correctedText: result.correctedText,
      isLastQuestion: i === evaluated.length - 1,
    });
  }

  return { success: true, questionsEvaluated: questionsSorted.length };
}

// ─── claim/release (double-billing guard) ───────────────────────────────────

export const claimEvaluation = internalMutation({
  args: { sessionId: v.id('topik_writing_sessions') },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== 'EVALUATING') return false;
    await ctx.db.patch(sessionId, { status: 'EVALUATING_RUNNING' });
    return true;
  },
});

export const releaseEvaluation = internalMutation({
  args: { sessionId: v.id('topik_writing_sessions') },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (session?.status === 'EVALUATING_RUNNING') {
      await ctx.db.patch(sessionId, { status: 'EVALUATING' });
    }
    return null;
  },
});

// ─── internal helpers (queries) ───────────────────────────────────────────────

export const getSessionInternal = internalQuery({
  args: { sessionId: v.id('topik_writing_sessions') },
  handler: async (ctx, { sessionId }) => ctx.db.get(sessionId),
});

export const getWritingQuestionsInternal = internalQuery({
  args: { examId: v.id('topik_exams') },
  handler: async (ctx, { examId }) => {
    return ctx.db
      .query('topik_writing_questions')
      .withIndex('by_exam', q => q.eq('examId', examId))
      .collect();
  },
});

// ─── query: getEvaluations ────────────────────────────────────────────────────

export const getEvaluations = query({
  args: {
    sessionId: v.id('topik_writing_sessions'),
  },
  handler: async (ctx, { sessionId }) => {
    const userId = await getAuthUserId(ctx).catch(() => null);
    if (!userId) return null;

    // Guard: user must own the session
    const session = await ctx.db.get(sessionId);
    if (!session || session.userId !== userId) return null;

    const evals = await ctx.db
      .query('topik_writing_evaluations')
      .withIndex('by_session', q => q.eq('sessionId', sessionId))
      .collect();

    return {
      session,
      evaluations: evals.sort((a, b) => a.questionNumber - b.questionNumber),
    };
  },
});

// ─── AI provider call helper ──────────────────────────────────────────────────

async function callAiProvider(
  question: {
    number: number;
    questionType: string;
    instruction?: string;
    contextBox?: string;
    image?: string;
    score: number;
  },
  answerText: string,
  language: SupportedAiResponseLanguage,
  byok?: ByokConfig
): Promise<AiEvalResult> {
  const rubric = getRubricConfig(question);
  const systemPrompt = buildSystemPrompt(question, rubric, language);
  const userPrompt = buildUserPrompt(question, answerText);
  const hasImage = Boolean(question.image?.trim());
  const userContent: Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string; detail: 'low' } }
  > = [{ type: 'text', text: userPrompt }];
  if (hasImage) {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: question.image!.trim(),
        detail: 'low',
      },
    });
  }

  const { completion, provider } = await runChatCompletionWithFallback(
    ({ client, provider: activeProvider }) =>
      retryAsync(
        () =>
          client.chat.completions.create({
            model: activeProvider.model,
            ...buildFastChatCompletionOptions(activeProvider, 1800),
            temperature: 0.3,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: userContent,
              },
            ],
          }),
        { retries: 0, label: `writing_eval_q${question.number}` }
      ),
    {
      label: `writing_eval_q${question.number}`,
      timeoutMs: hasImage ? 20000 : 15000,
      requirements: { vision: hasImage },
      byok,
    }
  );
  aiLogger.info(`Writing evaluation completed for Q${question.number}`, {
    provider: provider.provider,
    model: provider.model,
  });

  const raw = completion.choices[0]?.message?.content ?? '{}';
  const parsed = (parseJsonObjectFromModelContent(raw) || {}) as {
    score?: number;
    dimensions?: {
      taskAccomplishment?: number;
      developmentStructure?: number;
      languageUse?: number;
      wongojiRules?: number | null;
    };
    rubricScores?: {
      taskAccomplishment?: number;
      developmentStructure?: number;
      languageUse?: number;
      taskAccomplishmentPoints?: number;
      developmentStructurePoints?: number;
      languageUsePoints?: number;
    };
    feedbackText?: string;
    correctedText?: string;
  };

  const taskPointsRaw =
    parsed.rubricScores?.taskAccomplishmentPoints ?? parsed.rubricScores?.taskAccomplishment;
  const structurePointsRaw =
    parsed.rubricScores?.developmentStructurePoints ?? parsed.rubricScores?.developmentStructure;
  const languagePointsRaw =
    parsed.rubricScores?.languageUsePoints ?? parsed.rubricScores?.languageUse;

  const taskPoints = clampInt(
    taskPointsRaw ?? ((parsed.dimensions?.taskAccomplishment ?? 0) / 100) * rubric.taskMax,
    rubric.taskMax
  );
  const structurePoints = clampInt(
    structurePointsRaw ??
      ((parsed.dimensions?.developmentStructure ?? 0) / 100) * rubric.structureMax,
    rubric.structureMax
  );
  const languagePoints = clampInt(
    languagePointsRaw ?? ((parsed.dimensions?.languageUse ?? 0) / 100) * rubric.languageMax,
    rubric.languageMax
  );

  const rubricTotal = taskPoints + structurePoints + languagePoints;
  const finalScore = clampInt(rubricTotal > 0 ? rubricTotal : (parsed.score ?? 0), rubric.totalMax);

  return {
    score: finalScore,
    dimensions: {
      taskAccomplishment: toPercent(taskPoints, rubric.taskMax),
      developmentStructure: toPercent(structurePoints, rubric.structureMax),
      languageUse: toPercent(languagePoints, rubric.languageMax),
      wongojiRules:
        question.questionType !== 'FILL_BLANK'
          ? clampInt(parsed.dimensions?.wongojiRules ?? 0, 100)
          : undefined,
    },
    feedbackText: parsed.feedbackText ?? fallbackFeedbackText(language),
    correctedText: parsed.correctedText ?? answerText,
  };
}

// ─── Prompt builders ──────────────────────────────────────────────────────────

function buildSystemPrompt(
  question: { number: number; questionType: string; score: number },
  rubric: RubricConfig,
  language: SupportedAiResponseLanguage
) {
  const languageLabel = AI_RESPONSE_LANGUAGE_LABELS[language];
  return `You are an official TOPIK II writing grader.
Your task is to score and evaluate question ${question.number} strictly based on the rubric.

Question type: ${question.questionType}
Maximum score: ${rubric.totalMax}
Scoring rubric:
${rubric.rubricText}

Dimension definitions:
- taskAccomplishment: relevance to prompt and task completion
- developmentStructure: organization, progression, coherence
- languageUse: vocabulary and grammar accuracy/range
- wongojiRules: writing-sheet formatting (only for Q53/Q54, optional)

You must output JSON only (no markdown, no extra text):
{
  "rubricScores": {
    "taskAccomplishment": <integer 0-${rubric.taskMax}>,
    "developmentStructure": <integer 0-${rubric.structureMax}>,
    "languageUse": <integer 0-${rubric.languageMax}>
  },
  "score": <integer 0-${rubric.totalMax}, should equal sum of rubricScores>,
  "dimensions": {
    "taskAccomplishment": <0-100 optional>,
    "developmentStructure": <0-100 optional>,
    "languageUse": <0-100 optional>,
    "wongojiRules": <0-100 or null>
  },
  "feedbackText": "<2-3 paragraphs of detailed feedback in ${languageLabel}>",
  "correctedText": "<polished high-scoring reference answer in Korean, keep learner intent>"
}`;
}

function buildUserPrompt(
  question: { number: number; instruction?: string; contextBox?: string; image?: string },
  answerText: string
) {
  const parts: string[] = [`[Question ${question.number}]`];
  if (question.instruction) parts.push(`Prompt:\n${question.instruction}`);
  if (question.contextBox) parts.push(`Reference material:\n${question.contextBox}`);
  if (question.image?.trim())
    parts.push('Image prompt: see attached image and include it in scoring.');
  parts.push(`\nLearner answer:\n${answerText || '(No answer)'}`);
  return parts.join('\n\n');
}
