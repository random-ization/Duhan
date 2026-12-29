/**
 * WritingEvaluationReport.tsx
 *
 * Displays AI evaluation results for a completed TOPIK II writing session.
 *
 * States:
 *  EVALUATING  → animated "AI grading…" skeleton
 *  EVALUATED   → full report with scores, dimensions, diff view, and feedback
 */

import React, { useState } from 'react';
import { useAction, useQuery } from 'convex/react';
import { Award, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Button } from '../ui';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useIsMobile } from '../../hooks/useIsMobile';
import { aRef, type ByokArg } from '../../utils/convexRefs';
import { byokRequiredMessage, getByokArg, hasByokKey, isByokRequiredError } from '../../utils/byok';
import { AiGradingCard } from './AiGradingCard';
import { MobileImmersiveHeader } from '../mobile/MobileImmersiveHeader';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface WritingEvaluationReportProps {
  sessionId: Id<'topik_writing_sessions'>;
  /** Original answers keyed by question number (string) */
  originalAnswers?: Record<string, string>;
  onBack?: () => void;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

/** Animated skeleton while EVALUATING */
interface EvaluatingScreenProps {
  onRetry?: () => void;
  retrying?: boolean;
  retryError?: string | null;
  retryCooldownSeconds?: number;
}

const EvaluatingScreen: React.FC<EvaluatingScreenProps> = ({
  onRetry,
  retrying = false,
  retryError = null,
  retryCooldownSeconds = 0,
}) => {
  const { t } = useTranslation();
  const retryDisabled = retrying || retryCooldownSeconds > 0;
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-8">
      {/* Orbiting glow animation */}
      <div className="relative w-28 h-28">
        <div className="absolute inset-0 rounded-full border-4 border-primary/20 animate-ping" />
        <div className="absolute inset-2 rounded-full border-4 border-primary/40 animate-ping [animation-delay:0.3s]" />
        <div className="absolute inset-4 rounded-full bg-primary/10 flex items-center justify-center">
          <Sparkles size={36} className="text-primary animate-pulse" />
        </div>
      </div>

      <div className="text-center space-y-2">
        <h2 className="text-2xl font-black text-foreground">
          {t('topikWriting.report.evaluatingTitle', { defaultValue: 'AI is evaluating...' })}
        </h2>
        <p className="text-muted-foreground font-medium text-sm max-w-xs">
          {t('topikWriting.report.evaluatingDesc', {
            defaultValue:
              'Analyzing based on official TOPIK grading criteria. Usually takes 30-60 seconds.',
          })}
        </p>
      </div>

      {/* Skeleton bars */}
      <div className="w-full max-w-lg space-y-3 px-4">
        {[
          t('topikWriting.report.dimTask', { defaultValue: 'Task Accomplishment' }),
          t('topikWriting.report.dimStructure', { defaultValue: 'Development & Structure' }),
          t('topikWriting.report.dimLanguage', { defaultValue: 'Language Use' }),
          t('topikWriting.report.dimWongoji', { defaultValue: 'Wongoji Formatting' }),
        ].map((label, i) => (
          <div key={label} className="space-y-1">
            <div className="text-xs font-bold text-muted-foreground">{label}</div>
            <div className="h-2.5 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-primary/20 rounded-full animate-pulse"
                style={{
                  width: `${60 + i * 8}%`,
                  animationDelay: `${i * 0.2}s`,
                }}
              />
            </div>
          </div>
        ))}
      </div>

      {onRetry && (
        <div className="flex flex-col items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="auto"
            onClick={onRetry}
            disabled={retryDisabled}
            className="px-4 py-2 rounded-xl border-2 border-border font-bold text-sm text-foreground hover:bg-muted transition disabled:opacity-60"
          >
            {retrying
              ? t('topikWriting.report.retriggering', { defaultValue: 'Retrying...' })
              : retryCooldownSeconds > 0
                ? t('topikWriting.report.retriggerCooldown', {
                    count: retryCooldownSeconds,
                    defaultValue: 'Retry in {{count}}s',
                  })
                : t('topikWriting.report.retrigger', { defaultValue: 'Retry Evaluation' })}
          </Button>
          {retryError && (
            <p className="text-xs text-destructive font-medium text-center">{retryError}</p>
          )}
        </div>
      )}
    </div>
  );
};

/** Dimension score bar */
interface DimensionBarProps {
  label: string;
  value: number;
  color: string;
}

const DimensionBar: React.FC<DimensionBarProps> = ({ label, value, color }) => (
  <div className="space-y-1.5">
    <div className="flex justify-between items-center">
      <span className="text-sm font-bold text-foreground">{label}</span>
      <span className="text-sm font-black text-foreground">{value}</span>
    </div>
    <div className="h-2.5 bg-muted rounded-full overflow-hidden">
      <div
        className={cn('h-full rounded-full transition-all duration-700', color)}
        style={{ width: `${Math.min(100, value)}%` }}
      />
    </div>
  </div>
);

/** Score ring — simple CSS-based circular score display */
interface ScoreRingProps {
  score: number;
  maxScore: number;
  label: string;
  compact?: boolean;
}

const ScoreRing: React.FC<ScoreRingProps> = ({ score, maxScore, label, compact = false }) => {
  const pct = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  const color = pct >= 80 ? 'text-emerald-500' : pct >= 60 ? 'text-amber-500' : 'text-rose-500';

  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className={cn(
          compact ? 'h-16 w-16 border-[3px]' : 'w-20 h-20 border-4',
          'relative rounded-full flex items-center justify-center',
          pct >= 80
            ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-900/20'
            : pct >= 60
              ? 'border-amber-400 bg-amber-50 dark:bg-amber-900/20'
              : 'border-rose-400 bg-rose-50 dark:bg-rose-900/20'
        )}
      >
        <span className={cn(compact ? 'text-base' : 'text-xl', 'font-black', color)}>{score}</span>
      </div>
      <span className="text-[11px] font-bold text-muted-foreground text-center">{label}</span>
      <span className="text-[10px] text-muted-foreground">
        {t('topikWriting.report.maxScore', { score: maxScore, defaultValue: `Max ${maxScore}` })}
      </span>
    </div>
  );
};

/** Collapsible per-question evaluation card */
interface QuestionCardProps {
  evaluation: {
    _id: string;
    questionNumber: number;
    score: number;
    dimensions: {
      taskAccomplishment: number;
      developmentStructure: number;
      languageUse: number;
      wongojiRules?: number;
    };
    feedbackText: string;
    correctedText?: string;
  };
  originalAnswer?: string;
  questionMaxScore: number;
  defaultOpen?: boolean;
  isMobile?: boolean;
}

const QuestionCard: React.FC<QuestionCardProps> = ({
  evaluation,
  originalAnswer,
  questionMaxScore,
  defaultOpen = false,
  isMobile = false,
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const correctedText = evaluation.correctedText?.trim();

  const DIMENSION_CONFIG = [
    {
      key: 'taskAccomplishment' as const,
      label: t('topikWriting.report.dimTask', { defaultValue: 'Task Accomplishment' }),
      color: 'bg-blue-500',
    },
    {
      key: 'developmentStructure' as const,
      label: t('topikWriting.report.dimStructure', { defaultValue: 'Development & Structure' }),
      color: 'bg-violet-500',
    },
    {
      key: 'languageUse' as const,
      label: t('topikWriting.report.dimLanguage', { defaultValue: 'Language Use' }),
      color: 'bg-emerald-500',
    },
    {
      key: 'wongojiRules' as const,
      label: t('topikWriting.report.dimWongoji', { defaultValue: 'Wongoji Formatting' }),
      color: 'bg-amber-500',
    },
  ] as const;

  const pct = questionMaxScore > 0 ? Math.round((evaluation.score / questionMaxScore) * 100) : 0;

  return (
    <div className="rounded-2xl border-2 border-border bg-card overflow-hidden">
      {/* Card header — always visible */}
      <Button
        type="button"
        variant="ghost"
        size="auto"
        onClick={() => setIsOpen(v => !v)}
        className={cn(
          'w-full flex items-center justify-between hover:bg-muted/50 transition text-left',
          isMobile ? 'p-4' : 'p-5'
        )}
      >
        <div className={cn('flex items-center', isMobile ? 'gap-3' : 'gap-4')}>
          <div
            className={cn(
              'rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-black shrink-0',
              isMobile ? 'h-10 w-10 text-xs' : 'w-11 h-11 text-sm'
            )}
          >
            #{evaluation.questionNumber}
          </div>
          <div className="min-w-0">
            <div className={cn('font-black text-foreground', isMobile ? 'text-sm' : '')}>
              {t('topikWriting.session.questionX', {
                num: evaluation.questionNumber,
                defaultValue: `Question ${evaluation.questionNumber}`,
              })}
            </div>
            <div className="text-xs text-muted-foreground font-medium">
              {t('topikWriting.report.scoreLabel', { defaultValue: 'Score:' })}
              <span
                className={cn(
                  'font-black text-sm ml-0.5',
                  pct >= 80
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : pct >= 60
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                )}
              >
                {evaluation.score}
              </span>
              /{questionMaxScore}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em]',
              pct >= 80
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'
                : pct >= 60
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300'
                  : 'bg-rose-100 text-rose-700 dark:bg-rose-900/20 dark:text-rose-300'
            )}
          >
            {pct}%
          </span>
          {isOpen ? (
            <ChevronUp size={18} className="text-muted-foreground" />
          ) : (
            <ChevronDown size={18} className="text-muted-foreground" />
          )}
        </div>
      </Button>

      {/* Expanded content */}
      {isOpen && (
        <div className="border-t border-border divide-y divide-border">
          {/* Dimension bars */}
          <div className={cn(isMobile ? 'p-4' : 'p-5', 'space-y-3')}>
            <h4 className="text-xs font-black text-muted-foreground uppercase tracking-wider">
              {t('topikWriting.report.dimScores', { defaultValue: 'Dimension Scores' })}
            </h4>
            {DIMENSION_CONFIG.flatMap(dim => {
              const val = evaluation.dimensions[dim.key];
              if (val === undefined || val === null) return [];
              return [
                <DimensionBar key={dim.key} label={dim.label} value={val} color={dim.color} />,
              ];
            })}
          </div>

          {/* Dual-pane: original vs corrected */}
          {(originalAnswer || evaluation.correctedText) && (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
              {/* Original */}
              <div className={cn(isMobile ? 'p-4' : 'p-5', 'space-y-2')}>
                <div className="flex items-center gap-2 text-xs font-black text-muted-foreground uppercase tracking-wide">
                  <BookOpen size={13} />
                  {t('topikWriting.report.originalText', { defaultValue: 'Your Original Answer' })}
                </div>
                <p
                  className={cn(
                    'text-sm text-foreground leading-relaxed whitespace-pre-wrap font-medium bg-muted/40 rounded-xl min-h-[80px]',
                    isMobile ? 'p-3 text-[13px]' : 'p-3'
                  )}
                >
                  {originalAnswer?.trim() || (
                    <span className="text-muted-foreground italic">
                      {t('topikWriting.report.notAnswered', { defaultValue: '(Not answered)' })}
                    </span>
                  )}
                </p>
              </div>

              {/* AI corrected */}
              <div className={cn(isMobile ? 'p-4' : 'p-5', 'space-y-2')}>
                <div className="flex items-center gap-2 text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wide">
                  <Sparkles size={13} />
                  {t('topikWriting.report.aiCorrected', { defaultValue: 'AI Polished Version' })}
                </div>
                <p
                  className={cn(
                    'text-sm text-foreground leading-relaxed whitespace-pre-wrap font-medium bg-emerald-50/60 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-400/20 rounded-xl min-h-[80px]',
                    isMobile ? 'p-3 text-[13px]' : 'p-3'
                  )}
                >
                  {correctedText ||
                    t('topikWriting.report.noCorrection', { defaultValue: '(No correction)' })}
                </p>
              </div>
            </div>
          )}

          {/* Feedback */}
          <div className={cn(isMobile ? 'p-4' : 'p-5', 'space-y-2')}>
            <div className="flex items-center gap-2 text-xs font-black text-muted-foreground uppercase tracking-wide">
              <Award size={13} />
              {t('topikWriting.report.feedback', { defaultValue: 'Overall Feedback' })}
            </div>
            <div
              className={cn(
                'bg-muted/50 rounded-xl text-sm text-foreground leading-relaxed font-medium whitespace-pre-wrap',
                isMobile ? 'p-3 text-[13px]' : 'p-4'
              )}
            >
              {evaluation.feedbackText}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Main component ───────────────────────────────────────────────────────────

const QUESTION_MAX_SCORES: Record<number, number> = {
  51: 10,
  52: 10,
  53: 30,
  54: 50,
};

export const WritingEvaluationReport: React.FC<WritingEvaluationReportProps> = ({
  sessionId,
  originalAnswers = {},
  onBack,
}) => {
  const { t, i18n } = useTranslation();
  const isMobile = useIsMobile();
  const result = useQuery(api.aiWritingEvaluation.getEvaluations, { sessionId });
  // BYOK: grading is triggered from the client with the user's own key.
  // The server never schedules it (scheduler args would persist the key).
  const evaluateSubmission = useAction(
    aRef<
      { sessionId: Id<'topik_writing_sessions'>; language?: string; byok?: ByokArg },
      { success: boolean; errorCode?: string; error?: string; questionsEvaluated: number }
    >('aiWritingEvaluation:evaluateSubmission')
  );
  const autoEvaluateStartedRef = React.useRef(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryCooldownUntil, setRetryCooldownUntil] = useState(0);
  const [retryNow, setRetryNow] = useState(() => Date.now());
  const retryCooldownSeconds = Math.max(0, Math.ceil((retryCooldownUntil - retryNow) / 1000));

  React.useEffect(() => {
    if (retryCooldownUntil <= Date.now()) return;
    const timer = globalThis.window.setInterval(() => {
      setRetryNow(Date.now());
    }, 1000);
    return () => globalThis.window.clearInterval(timer);
  }, [retryCooldownUntil]);

  const sessionStatus = result?.session?.status;
  React.useEffect(() => {
    if (sessionStatus !== 'EVALUATING' || autoEvaluateStartedRef.current) return;
    // Without a key the learner grades through their own AI app (AiGradingCard).
    if (!hasByokKey()) return;
    autoEvaluateStartedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- existing sync, runs once per change
    setRetrying(true);
    void evaluateSubmission({ sessionId, language: i18n.language, byok: getByokArg() })
      .then(res => {
        if (!res.success && res.errorCode !== 'EVALUATION_ALREADY_RUNNING') {
          setRetryError(
            res.errorCode === 'BYOK_REQUIRED'
              ? byokRequiredMessage(i18n.language)
              : res.error ||
                  t('topikWriting.report.retryFailed', {
                    defaultValue: 'Retry failed. Please try again later.',
                  })
          );
          autoEvaluateStartedRef.current = false;
        }
      })
      .catch((error: unknown) => {
        setRetryError(
          isByokRequiredError(error)
            ? byokRequiredMessage(i18n.language)
            : error instanceof Error
              ? error.message
              : t('topikWriting.report.retryFailed', {
                  defaultValue: 'Retry failed. Please try again later.',
                })
        );
        autoEvaluateStartedRef.current = false;
      })
      .finally(() => setRetrying(false));
  }, [sessionStatus, evaluateSubmission, sessionId, i18n.language, t]);

  // ── Loading ──────────────────────────────────────────────────────────────
  if (result === undefined) {
    if (isMobile) {
      return (
        <div className="min-h-screen bg-background">
          <MobileImmersiveHeader
            eyebrow={t('dashboard.topik.writing', { defaultValue: 'TOPIK Writing' })}
            title={t('topikWriting.report.title', { defaultValue: 'Writing Evaluation Report' })}
            subtitle={t('topikWriting.report.loading', {
              defaultValue: 'Loading evaluation results...',
            })}
            onBack={() => onBack?.()}
            backLabel={t('topikWriting.report.back', { defaultValue: 'Back' })}
          />
          <div className="flex min-h-[calc(100dvh-var(--mobile-header-offset))] items-center justify-center px-4 pb-mobile-safe pt-8">
            <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary border-t-transparent" />
          </div>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (result === null) {
    if (isMobile) {
      return (
        <div className="min-h-screen bg-background">
          <MobileImmersiveHeader
            eyebrow={t('dashboard.topik.writing', { defaultValue: 'TOPIK Writing' })}
            title={t('topikWriting.report.title', { defaultValue: 'Writing Evaluation Report' })}
            subtitle={t('topikWriting.report.loadingError', {
              defaultValue: 'Failed to load evaluation, please refresh the page.',
            })}
            onBack={() => onBack?.()}
            backLabel={t('topikWriting.report.back', { defaultValue: 'Back' })}
          />
          <div className="flex min-h-[calc(100dvh-var(--mobile-header-offset))] flex-col items-center justify-center gap-4 px-4 pb-mobile-safe text-center">
            <div className="text-4xl">⚠️</div>
            <p className="text-muted-foreground font-bold">
              {t('topikWriting.report.loadingError', {
                defaultValue: 'Failed to load evaluation, please refresh the page.',
              })}
            </p>
            {onBack ? (
              <Button
                type="button"
                variant="link"
                size="auto"
                onClick={onBack}
                className="text-sm text-primary font-bold underline"
              >
                {t('topikWriting.report.back', { defaultValue: 'Back' })}
              </Button>
            ) : null}
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
        <div className="text-4xl">⚠️</div>
        <p className="text-muted-foreground font-bold">
          {t('topikWriting.report.loadingError', {
            defaultValue: 'Failed to load evaluation, please refresh the page.',
          })}
        </p>
        {onBack && (
          <Button
            type="button"
            variant="link"
            size="auto"
            onClick={onBack}
            className="text-sm text-primary font-bold underline"
          >
            {t('topikWriting.report.back', { defaultValue: 'Back' })}
          </Button>
        )}
      </div>
    );
  }

  const { session, evaluations } = result;
  const sessionAnswers = (session.answers as Record<string, string> | undefined) ?? {};

  // ── Still evaluating ─────────────────────────────────────────────────────
  if (session.status === 'EVALUATING' || session.status === 'EVALUATING_RUNNING') {
    const evaluatingContent = (
      <div className={cn('space-y-6 pb-8', !hasByokKey() && 'px-4 pt-8')}>
        {/* The progress animation only when the built-in grader is really running. */}
        {hasByokKey() && (
          <EvaluatingScreen
            onRetry={() => {
              if (retryCooldownSeconds > 0) return;
              setRetrying(true);
              setRetryError(null);
              void evaluateSubmission({ sessionId, language: i18n.language, byok: getByokArg() })
                .then(res => {
                  setRetryCooldownUntil(Date.now() + 8000);
                  setRetryNow(Date.now());
                  if (!res.success && res.errorCode !== 'EVALUATION_ALREADY_RUNNING') {
                    setRetryError(
                      res.errorCode === 'BYOK_REQUIRED'
                        ? byokRequiredMessage(i18n.language)
                        : res.error ||
                            t('topikWriting.report.retryFailed', {
                              defaultValue: 'Retry failed. Please try again later.',
                            })
                    );
                  }
                })
                .catch((error: unknown) => {
                  const msg = isByokRequiredError(error)
                    ? byokRequiredMessage(i18n.language)
                    : error instanceof Error
                      ? error.message
                      : t('topikWriting.report.retryFailed', {
                          defaultValue: 'Retry failed. Please try again later.',
                        });
                  setRetryError(msg);
                })
                .finally(() => setRetrying(false));
            }}
            retrying={retrying}
            retryError={retryError}
            retryCooldownSeconds={retryCooldownSeconds}
          />
        )}
        <AiGradingCard sessionId={sessionId} graded={false} />
      </div>
    );

    if (isMobile) {
      return (
        <div className="min-h-screen bg-background">
          <MobileImmersiveHeader
            eyebrow={t('dashboard.topik.writing', { defaultValue: 'TOPIK Writing' })}
            title={t('topikWriting.report.title', { defaultValue: 'Writing Evaluation Report' })}
            subtitle={
              !hasByokKey()
                ? undefined
                : t('topikWriting.report.evaluatingDesc', {
                    defaultValue:
                      'Analyzing based on official TOPIK grading criteria. Usually takes 30-60 seconds.',
                  })
            }
            onBack={() => onBack?.()}
            backLabel={t('topikWriting.report.back', { defaultValue: 'Back' })}
            status={
              <div className="rounded-2xl border border-border bg-card px-3 py-2 text-right shadow-sm">
                <div className="text-[9px] font-black uppercase tracking-[0.18em] text-muted-foreground">
                  {t('topikWriting.report.status', { defaultValue: 'Status' })}
                </div>
                <div className="mt-1 text-sm font-black text-foreground">
                  {t('topikWriting.report.evaluatingShort', { defaultValue: 'AI review' })}
                </div>
              </div>
            }
          />
          <div className="px-4 pb-mobile-safe pt-6">{evaluatingContent}</div>
        </div>
      );
    }

    return evaluatingContent;
  }

  // ── Computed stats ───────────────────────────────────────────────────────
  const totalScore = session.totalScore ?? evaluations.reduce((s, e) => s + e.score, 0);
  const maxPossible = Object.values(QUESTION_MAX_SCORES).reduce((a, b) => a + b, 0);
  const pct = maxPossible > 0 ? Math.round((totalScore / maxPossible) * 100) : 0;
  const elapsedMs =
    session.completedAt && session.startTime ? session.completedAt - session.startTime : null;
  const elapsedStr = elapsedMs
    ? t('topikWriting.report.timeFormat', {
        min: Math.floor(elapsedMs / 60000),
        sec: Math.floor((elapsedMs % 60000) / 1000),
        defaultValue: `{{min}}m {{sec}}s`,
      })
    : '—';

  const passLabel =
    pct >= 80
      ? t('topikWriting.report.passExcellent', { defaultValue: 'Excellent 🎉' })
      : pct >= 60
        ? t('topikWriting.report.passGood', { defaultValue: 'Pass ✅' })
        : t('topikWriting.report.passNeedsWork', { defaultValue: 'Needs Work 📚' });

  // ── Full report ───────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-background">
      {isMobile ? (
        <MobileImmersiveHeader
          eyebrow={t('dashboard.topik.writing', { defaultValue: 'TOPIK Writing' })}
          title={t('topikWriting.report.title', { defaultValue: 'Writing Evaluation Report' })}
          subtitle={t('topikWriting.report.subtitle', {
            defaultValue: 'TOPIK II Writing · AI Evaluation',
          })}
          onBack={() => onBack?.()}
          backLabel={t('topikWriting.report.back', { defaultValue: 'Back' })}
          status={
            <div className="rounded-2xl border border-border bg-card px-3 py-2 text-right shadow-sm">
              <div className="text-[9px] font-black uppercase tracking-[0.18em] text-muted-foreground">
                {t('topikWriting.report.totalScore', { defaultValue: 'Total Score:' })}
              </div>
              <div className="mt-1 text-sm font-black text-foreground">
                {totalScore}/{maxPossible}
              </div>
            </div>
          }
        >
          <div className="text-xs font-semibold text-muted-foreground">{passLabel}</div>
        </MobileImmersiveHeader>
      ) : null}

      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 font-sans md:py-8">
        <AiGradingCard sessionId={sessionId} graded />
        {!isMobile ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-3xl font-black text-foreground">
                {t('topikWriting.report.title', { defaultValue: 'Writing Evaluation Report' })}
              </h1>
              <p className="text-muted-foreground font-medium mt-1">
                {t('topikWriting.report.subtitle', {
                  defaultValue: 'TOPIK II Writing · AI Evaluation',
                })}
              </p>
            </div>
            {onBack && (
              <Button
                type="button"
                variant="ghost"
                size="auto"
                onClick={onBack}
                className="px-4 py-2 rounded-xl border-2 border-border font-bold text-sm text-foreground hover:bg-muted transition"
              >
                ← {t('topikWriting.report.back', { defaultValue: 'Back' })}
              </Button>
            )}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-4 rounded-2xl border-2 border-border bg-card p-5 md:grid-cols-4 md:gap-6 md:p-6">
          <div className="col-span-2 flex justify-center md:col-span-1">
            <ScoreRing score={totalScore} maxScore={maxPossible} label={passLabel} />
          </div>

          {evaluations.map(e => (
            <div key={e._id} className="flex justify-center">
              <ScoreRing
                score={e.score}
                maxScore={QUESTION_MAX_SCORES[e.questionNumber] ?? 50}
                label={t('topikWriting.session.questionX', {
                  num: e.questionNumber,
                  defaultValue: `Question ${e.questionNumber}`,
                })}
                compact={isMobile}
              />
            </div>
          ))}

          <div className="col-span-2 flex flex-col items-start gap-2 border-t border-border pt-4 text-sm font-medium text-muted-foreground md:col-span-4 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {t('topikWriting.report.timeElapsed', { defaultValue: 'Time elapsed:' })}{' '}
              <strong className="text-foreground">{elapsedStr}</strong>
            </span>
            <span>
              {t('topikWriting.report.totalScore', { defaultValue: 'Total Score:' })}{' '}
              <strong className="text-foreground">
                {totalScore} / {maxPossible}
              </strong>
            </span>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-emerald-500" />
              <span>
                {t('topikWriting.report.aiDone', { defaultValue: 'AI Evaluation Complete' })}
              </span>
            </div>
          </div>
        </div>

        {evaluations.length > 0 ? (
          <div className="rounded-2xl border-2 border-border bg-card p-5 md:p-6 space-y-4">
            <h2 className="font-black text-base text-foreground">
              {t('topikWriting.report.overallAnalysis', {
                defaultValue: 'Overall Dimension Analysis',
              })}
            </h2>
            {(
              [
                {
                  key: 'taskAccomplishment',
                  label: t('topikWriting.report.dimTask', { defaultValue: 'Task Accomplishment' }),
                  color: 'bg-blue-500',
                },
                {
                  key: 'developmentStructure',
                  label: t('topikWriting.report.dimStructure', {
                    defaultValue: 'Development & Structure',
                  }),
                  color: 'bg-violet-500',
                },
                {
                  key: 'languageUse',
                  label: t('topikWriting.report.dimLanguage', { defaultValue: 'Language Use' }),
                  color: 'bg-emerald-500',
                },
                {
                  key: 'wongojiRules',
                  label: t('topikWriting.report.dimWongoji', {
                    defaultValue: 'Wongoji Formatting',
                  }),
                  color: 'bg-amber-500',
                },
              ] as const
            ).map(dim => {
              const vals = evaluations
                .map(e => e.dimensions[dim.key])
                .filter((v): v is number => v !== undefined && v !== null);
              if (vals.length === 0) return null;
              const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
              return <DimensionBar key={dim.key} label={dim.label} value={avg} color={dim.color} />;
            })}
          </div>
        ) : null}

        <div className="space-y-4 pb-mobile-safe">
          <h2 className="font-black text-base text-foreground">
            {t('topikWriting.report.questionFeedback', {
              defaultValue: 'Detailed Feedback by Question',
            })}
          </h2>
          {evaluations.map((e, idx) => (
            <QuestionCard
              key={e._id}
              evaluation={e}
              originalAnswer={
                originalAnswers[String(e.questionNumber)] ??
                sessionAnswers[String(e.questionNumber)]
              }
              questionMaxScore={QUESTION_MAX_SCORES[e.questionNumber] ?? 50}
              defaultOpen={idx === 0}
              isMobile={isMobile}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default WritingEvaluationReport;
