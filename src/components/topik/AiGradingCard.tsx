import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui';
import { BYOK_SETTINGS_PATH } from '../../utils/byok';
import { notify } from '../../utils/notify';

/** Ask the learner's own AI app (connected over MCP) to grade or explain this paper. */
export const AiGradingCard: React.FC<{ sessionId: string; graded: boolean }> = ({
  sessionId,
  graded,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const prompt = graded
    ? t('aiGrading.explainPrompt', { id: sessionId })
    : t('aiGrading.gradePrompt', { id: sessionId });

  const copy = () => {
    void navigator.clipboard.writeText(prompt).then(
      () => notify.success(t('aiGrading.copied')),
      () => notify.error(t('aiGrading.copyFailed'))
    );
  };

  return (
    <div className="w-full max-w-xl mx-auto rounded-2xl border-2 border-border bg-card p-4 space-y-3 text-left">
      <p className="flex items-center gap-2 text-sm font-black text-foreground">
        <Sparkles className="h-4 w-4" />
        {graded ? t('aiGrading.explainTitle') : t('aiGrading.gradeTitle')}
      </p>
      <p className="select-all rounded-xl bg-muted p-3 text-xs text-foreground break-all">
        {prompt}
      </p>
      {!graded && <p className="text-xs text-muted-foreground">{t('aiGrading.pending')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={copy}>
          <Copy className="h-3.5 w-3.5 mr-1" />
          {t('aiGrading.copy')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => navigate(BYOK_SETTINGS_PATH)}
        >
          {t('aiGrading.setup')}
        </Button>
      </div>
    </div>
  );
};
