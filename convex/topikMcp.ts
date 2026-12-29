/**
 * Data behind the TOPIK MCP tools. Every function is internal and takes the
 * userId resolved from the connection link; ownership and exam entitlement are
 * checked here again. Nothing about an unsubmitted exam (answers, model
 * answers) is ever returned.
 */
import { ConvexError, v } from 'convex/values';
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { finalizeSession, upsertEvaluation } from './aiWritingEvaluation';
import { evaluateTopikExamAccess, resolveEntitlementPlan } from './entitlements';
import { buildExamScoreInfo, normalizeExamAttemptAnswers } from './examAttemptMetrics';
import { resolveUrl } from './topik';
import { clampInt, getRubricConfig, toPercent } from './topikRubric';

const MAX_TEXT_LENGTH = 6000;

function fail(message: string): never {
  throw new ConvexError(message);
}

async function requireExam(ctx: QueryCtx, userId: Id<'users'>, examId: Id<'topik_exams'>) {
  const exam = await ctx.db.get(examId);
  if (!exam) fail('Exam not found.');
  const plan = resolveEntitlementPlan(await ctx.db.get(userId));
  if (!evaluateTopikExamAccess(plan, exam).allowed) {
    fail('This exam requires a Pro subscription on Duhan.');
  }
  return exam;
}

async function requireWritingSession(
  ctx: QueryCtx | MutationCtx,
  userId: Id<'users'>,
  rawId: string
): Promise<Doc<'topik_writing_sessions'>> {
  const id = ctx.db.normalizeId('topik_writing_sessions', rawId);
  const session = id ? await ctx.db.get(id) : null;
  if (!session || session.userId !== userId) fail('Writing submission not found.');
  if (session.status === 'IN_PROGRESS') {
    fail('This exam has not been submitted yet. Submit it on Duhan first.');
  }
  return session;
}

async function writingQuestions(ctx: QueryCtx, examId: Id<'topik_exams'>) {
  const questions = await ctx.db
    .query('topik_writing_questions')
    .withIndex('by_exam', q => q.eq('examId', examId))
    .collect();
  return questions.sort((a, b) => a.number - b.number);
}

export const listAttempts = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const writing = await ctx.db
      .query('topik_writing_sessions')
      .withIndex('by_user', q => q.eq('userId', userId))
      .filter(q => q.neq(q.field('status'), 'IN_PROGRESS'))
      .order('desc')
      .take(10);
    const objective = await ctx.db
      .query('exam_attempts')
      .withIndex('by_user', q => q.eq('userId', userId))
      .order('desc')
      .take(10);

    const title = async (examId: Id<'topik_exams'>) => {
      const exam = await ctx.db.get(examId);
      return { title: exam?.title ?? '(deleted exam)', type: exam?.type ?? 'UNKNOWN' };
    };

    return {
      writing: await Promise.all(
        writing.map(async s => ({
          session_id: s._id,
          exam: (await title(s.examId)).title,
          submitted_at: new Date(s.completedAt ?? s.endTime).toISOString(),
          graded: s.status === 'EVALUATED',
          total_score: s.status === 'EVALUATED' ? (s.totalScore ?? 0) : null,
        }))
      ),
      reading_and_listening: await Promise.all(
        objective.map(async a => {
          const exam = await title(a.examId);
          return {
            attempt_id: a._id,
            exam: exam.title,
            type: exam.type,
            submitted_at: new Date(a.createdAt).toISOString(),
            score: a.score,
            max_score: a.maxScore ?? null,
            correct: a.correctCount ?? null,
            total_questions: a.totalQuestions,
          };
        })
      ),
    };
  },
});

export const getWritingSubmission = internalQuery({
  args: { userId: v.id('users'), sessionId: v.string() },
  handler: async (ctx, { userId, sessionId }) => {
    const session = await requireWritingSession(ctx, userId, sessionId);
    const exam = await requireExam(ctx, userId, session.examId);
    const answers = (session.answers ?? {}) as Record<string, string>;
    const evaluations = await ctx.db
      .query('topik_writing_evaluations')
      .withIndex('by_session', q => q.eq('sessionId', session._id))
      .collect();

    return {
      session_id: session._id,
      exam: exam.title,
      graded: session.status === 'EVALUATED',
      total_score: session.status === 'EVALUATED' ? (session.totalScore ?? 0) : null,
      questions: await Promise.all(
        (await writingQuestions(ctx, session.examId)).map(async q => {
          const rubric = getRubricConfig(q);
          const previous = evaluations.find(e => e.questionNumber === q.number);
          return {
            question_number: q.number,
            type: q.questionType,
            instruction: q.instruction ?? null,
            reference_material: q.contextBox ?? null,
            image_url: (await resolveUrl(ctx, q.image)) ?? null,
            max_points: {
              task: rubric.taskMax,
              structure: rubric.structureMax,
              language: rubric.languageMax,
              total: rubric.totalMax,
            },
            rubric: rubric.rubricText,
            grading_notes: q.gradingCriteria ?? null,
            model_answer: q.modelAnswer ?? null,
            learner_answer: answers[String(q.number)] ?? '',
            existing_evaluation: previous
              ? {
                  score: previous.score,
                  feedback: previous.feedbackText,
                  corrected_text: previous.correctedText ?? null,
                }
              : null,
          };
        })
      ),
    };
  },
});

const gradeValidator = v.object({
  question_number: v.number(),
  task_points: v.number(),
  structure_points: v.number(),
  language_points: v.number(),
  wongoji_score: v.optional(v.number()),
  feedback: v.string(),
  corrected_text: v.string(),
});

export const saveWritingEvaluation = internalMutation({
  args: { userId: v.id('users'), sessionId: v.string(), evaluations: v.array(gradeValidator) },
  handler: async (ctx, { userId, sessionId, evaluations }) => {
    const session = await requireWritingSession(ctx, userId, sessionId);
    await requireExam(ctx, userId, session.examId);
    const questions = await writingQuestions(ctx, session.examId);
    const answers = (session.answers ?? {}) as Record<string, string>;

    // The total is the sum over questions, so a partial save would record a wrong score.
    const given = evaluations.map(e => e.question_number).sort((a, b) => a - b);
    const expected = questions.map(q => q.number);
    if (given.join(',') !== expected.join(',')) {
      fail(`Send exactly one evaluation for each of questions ${expected.join(', ')}.`);
    }

    const scores: Array<{ question_number: number; score: number; max: number }> = [];
    for (const question of questions) {
      const grade = evaluations.find(e => e.question_number === question.number)!;
      const rubric = getRubricConfig(question);
      const blank = !(answers[String(question.number)] ?? '').trim();
      const points = (value: number, max: number) => (blank ? 0 : clampInt(value, max));
      const task = points(grade.task_points, rubric.taskMax);
      const structure = points(grade.structure_points, rubric.structureMax);
      const language = points(grade.language_points, rubric.languageMax);
      const score = clampInt(task + structure + language, rubric.totalMax);

      await upsertEvaluation(ctx, {
        sessionId: session._id,
        userId,
        questionNumber: question.number,
        score,
        dimensions: {
          taskAccomplishment: toPercent(task, rubric.taskMax),
          developmentStructure: toPercent(structure, rubric.structureMax),
          languageUse: toPercent(language, rubric.languageMax),
          wongojiRules:
            question.questionType !== 'FILL_BLANK'
              ? points(grade.wongoji_score ?? 0, 100)
              : undefined,
        },
        feedbackText: grade.feedback.slice(0, MAX_TEXT_LENGTH),
        correctedText: grade.corrected_text.slice(0, MAX_TEXT_LENGTH),
      });
      scores.push({ question_number: question.number, score, max: rubric.totalMax });
    }

    return { saved: true, total_score: await finalizeSession(ctx, session._id), scores };
  },
});

export const getObjectiveReview = internalQuery({
  args: {
    userId: v.id('users'),
    attemptId: v.string(),
    questionNumbers: v.optional(v.array(v.number())),
  },
  handler: async (ctx, { userId, attemptId, questionNumbers }) => {
    const id = ctx.db.normalizeId('exam_attempts', attemptId);
    const attempt = id ? await ctx.db.get(id) : null;
    if (!attempt || attempt.userId !== userId) fail('Exam attempt not found.');
    const exam = await requireExam(ctx, userId, attempt.examId);
    const questions = await ctx.db
      .query('topik_questions')
      .withIndex('by_exam', q => q.eq('examId', exam._id))
      .collect();
    const { answersByNumber } = normalizeExamAttemptAnswers(
      attempt.answers ?? {},
      buildExamScoreInfo(questions),
      attempt.score
    );

    const wanted = questionNumbers?.length
      ? questions.filter(q => questionNumbers.includes(q.number))
      : questions.filter(q => answersByNumber.get(q.number) !== q.correctAnswer);

    // Choices are reported 1-4, as printed on the paper.
    const choice = (index: number | undefined) => (index === undefined ? null : index + 1);

    return {
      exam: exam.title,
      type: exam.type,
      score: attempt.score,
      max_score: attempt.maxScore ?? null,
      wrong_question_numbers: questions
        .filter(q => answersByNumber.get(q.number) !== q.correctAnswer)
        .map(q => q.number)
        .sort((a, b) => a - b),
      note:
        exam.type === 'LISTENING'
          ? 'Listening exam: the audio and its script are not available here. Say so instead of guessing what was said.'
          : null,
      questions: await Promise.all(
        wanted
          .sort((a, b) => a.number - b.number)
          .map(async q => ({
            question_number: q.number,
            points: q.score,
            instruction: q.instruction ?? null,
            passage: q.passage ?? null,
            question: q.question,
            reference_box: q.contextBox ?? null,
            options: q.options,
            option_image_urls: q.optionImages
              ? await Promise.all(q.optionImages.map(image => resolveUrl(ctx, image)))
              : null,
            image_url: (await resolveUrl(ctx, q.image)) ?? null,
            correct_choice: choice(q.correctAnswer),
            learner_choice: choice(answersByNumber.get(q.number)),
            official_explanation: q.explanation ?? null,
          }))
      ),
    };
  },
});
