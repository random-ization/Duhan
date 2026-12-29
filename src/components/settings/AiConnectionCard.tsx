import React, { useState } from 'react';
import { useAction, useMutation, useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { api } from '../../../convex/_generated/api';
import { Button } from '../ui';
import { getConvexSiteUrl } from '../../utils/convexConfig';
import { notify } from '../../utils/notify';

/** Connection link that lets the learner's own AI app grade and explain TOPIK exams. */
export const AiConnectionCard: React.FC = () => {
  const { t } = useTranslation();
  const status = useQuery(api.aiConnections.status);
  const create = useAction(api.aiConnections.create);
  const revoke = useMutation(api.aiConnections.revoke);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  if (!status) return null;

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch {
      notify.error(t('aiGrading.failed'));
    } finally {
      setBusy(false);
    }
  };

  const generate = () =>
    run(async () => {
      const { token } = await create({});
      setLink(`${getConvexSiteUrl()}/mcp/${token}`);
    });

  const disconnect = () =>
    run(async () => {
      await revoke({});
      setLink('');
    });

  return (
    <section className="rounded-2xl border-2 border-border bg-card p-5 space-y-3">
      <h3 className="text-base font-black text-foreground">{t('aiGrading.connectTitle')}</h3>
      <p className="text-sm text-muted-foreground">{t('aiGrading.connectHelp')}</p>

      {link ? (
        <div className="space-y-2">
          <p className="select-all break-all rounded-xl bg-muted p-3 font-mono text-xs">{link}</p>
          <p className="text-xs text-destructive">{t('aiGrading.keyWarning')}</p>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              void navigator.clipboard
                .writeText(link)
                .then(() => notify.success(t('aiGrading.copied')))
            }
          >
            {t('aiGrading.copyLink')}
          </Button>
        </div>
      ) : (
        status.connected && (
          <p className="text-sm text-foreground">
            {status.lastUsedAt
              ? t('aiGrading.lastUsed', { time: new Date(status.lastUsedAt).toLocaleString() })
              : t('aiGrading.unused')}
          </p>
        )
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void generate()}>
          {status.connected ? t('aiGrading.replace') : t('aiGrading.create')}
        </Button>
        {status.connected && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void disconnect()}
          >
            {t('aiGrading.disconnect')}
          </Button>
        )}
      </div>
    </section>
  );
};
