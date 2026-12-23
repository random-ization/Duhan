import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Eye, EyeOff, KeyRound, Trash2 } from 'lucide-react';
import { Card, HanjaSeal, KT, SectionHead } from '../mobile/ksoft/ksoft';
import { notify } from '../../utils/notify';
import {
  clearByokSettings,
  getByokSettings,
  saveByokSettings,
  type ByokSettings,
} from '../../utils/byok';

/**
 * BYOK settings: the user fills in their own API keys.
 * Keys are stored only in this browser's localStorage and sent per AI
 * request; the server never persists them. See src/utils/byok.ts.
 */
export const ByokSettingsCard: React.FC = () => {
  const { i18n } = useTranslation();
  const zh = i18n.language?.toLowerCase().startsWith('zh') ?? true;
  const [settings, setSettings] = useState<ByokSettings>(() => getByokSettings());
  const [savedSettings, setSavedSettings] = useState<ByokSettings>(() => getByokSettings());
  const [showKeys, setShowKeys] = useState(false);

  const copy = zh
    ? {
        title: 'AI API Key（自备）',
        sub: '本站不再提供 AI。写作批改、语法答疑、句子讲解、翻译、朗读等 AI 功能需要填写你自己的 API key，费用由你的 key 承担。key 只保存在这台设备的浏览器里，每次请求时发送、服务端不保存；换设备需要重新填写。已生成的绘本、词卡、缓存翻译和缓存朗读不受影响。',
        apiKey: 'OpenAI API Key',
        apiKeyHint:
          '用于 AI 对话、写作批改、翻译、朗读（TTS）和视频转写。在 platform.openai.com 创建。',
        baseURL: '接口地址（可选）',
        baseURLHint:
          'OpenAI 兼容接口，如小米 Mimo：https://api.xiaomimimo.com/v1。留空为 OpenAI 官方。注意：朗读/转写需要接口支持对应端点。',
        model: '对话模型（可选）',
        modelHint: '留空默认 gpt-4o-mini。用 Mimo 时填 mimo-v2.5 等。',
        deepgramKey: 'Deepgram API Key（可选）',
        deepgramHint:
          '用于播客转录。在 deepgram.com 创建；不填则播客转录不可用（已有字幕不受影响）。',
        hfToken: 'HuggingFace Token（可选）',
        hfHint: '用于语义搜索/相似文章。不填则该功能关闭，其余功能不受影响。',
        save: '保存',
        saved: '已保存到本机浏览器',
        saveFailed: '保存失败，请检查浏览器存储权限',
        clear: '清除全部 key',
        cleared: '已清除本机保存的 key',
        configured: '已填写',
        notConfigured: '未填写，AI 功能将提示填写',
        show: '显示',
        hide: '隐藏',
      }
    : {
        title: 'AI API Key (bring your own)',
        sub: 'This site no longer provides AI. Writing feedback, grammar chat, sentence explanation, translation and text-to-speech need your own API key, billed to you. Keys stay in this browser only, are sent per request, and are never stored on the server. Existing picture books, flashcards, cached translations and cached audio are unaffected.',
        apiKey: 'OpenAI API Key',
        apiKeyHint:
          'For AI chat, writing feedback, translation, TTS and video transcription. Create one at platform.openai.com.',
        baseURL: 'Base URL (optional)',
        baseURLHint:
          'OpenAI-compatible endpoint, e.g. Xiaomi Mimo: https://api.xiaomimimo.com/v1. Empty means OpenAI. TTS/transcription need matching endpoints.',
        model: 'Chat model (optional)',
        modelHint: 'Empty defaults to gpt-4o-mini. For Mimo use e.g. mimo-v2.5.',
        deepgramKey: 'Deepgram API Key (optional)',
        deepgramHint:
          'For podcast transcription, from deepgram.com. Without it, new transcription is unavailable; existing transcripts still work.',
        hfToken: 'HuggingFace Token (optional)',
        hfHint:
          'For semantic search / similar articles. Without it that feature is off; everything else still works.',
        save: 'Save',
        saved: 'Saved in this browser',
        saveFailed: 'Save failed; check browser storage permissions',
        clear: 'Clear all keys',
        cleared: 'Keys removed from this browser',
        configured: 'Configured',
        notConfigured: 'Not set — AI features will ask for a key',
        show: 'Show',
        hide: 'Hide',
      };

  const dirty = JSON.stringify(settings) !== JSON.stringify(savedSettings);
  const configured = savedSettings.apiKey.trim().length > 0;

  const handleSave = () => {
    if (saveByokSettings(settings)) {
      const next = getByokSettings();
      setSettings(next);
      setSavedSettings(next);
      notify.success(copy.saved);
    } else {
      notify.error(copy.saveFailed);
    }
  };

  const handleClear = () => {
    clearByokSettings();
    const next = getByokSettings();
    setSettings(next);
    setSavedSettings(next);
    notify.success(copy.cleared);
  };

  const field = (
    label: string,
    hint: string,
    value: string,
    onChange: (value: string) => void,
    secret: boolean,
    placeholder: string
  ) => (
    <label className="block">
      <span className="block text-sm font-black" style={{ color: KT.ink }}>
        {label}
      </span>
      <input
        type={secret && !showKeys ? 'password' : 'text'}
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className="mt-1.5 w-full px-3 py-2.5 text-sm outline-none"
        style={{
          borderRadius: 14,
          border: `1px solid ${KT.line}`,
          background: KT.bg,
          color: KT.ink,
        }}
      />
      <span className="mt-1 block text-xs leading-relaxed" style={{ color: KT.sub }}>
        {hint}
      </span>
    </label>
  );

  return (
    <section>
      <SectionHead kanji="鍵" title={copy.title} />
      <div className="mt-3">
        <Card pad={18}>
          <div className="flex items-start gap-3">
            <HanjaSeal c="鑰" size={46} bg={KT.indigo} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[17px] font-black" style={{ color: KT.ink }}>
                  {copy.title}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black"
                  style={{
                    background: configured ? KT.mint : KT.butter,
                    color: configured ? '#1E5B3A' : '#73561A',
                  }}
                >
                  {configured ? <Check size={12} /> : <KeyRound size={12} />}
                  {configured ? copy.configured : copy.notConfigured}
                </span>
              </div>
              <p className="mt-1 text-sm leading-relaxed" style={{ color: KT.sub }}>
                {copy.sub}
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {field(
              copy.apiKey,
              copy.apiKeyHint,
              settings.apiKey,
              value => setSettings(prev => ({ ...prev, apiKey: value })),
              true,
              'sk-...'
            )}
            {field(
              copy.baseURL,
              copy.baseURLHint,
              settings.baseURL,
              value => setSettings(prev => ({ ...prev, baseURL: value })),
              false,
              'https://api.openai.com/v1'
            )}
            {field(
              copy.model,
              copy.modelHint,
              settings.model,
              value => setSettings(prev => ({ ...prev, model: value })),
              false,
              'gpt-4o-mini'
            )}
            {field(
              copy.deepgramKey,
              copy.deepgramHint,
              settings.deepgramKey,
              value => setSettings(prev => ({ ...prev, deepgramKey: value })),
              true,
              ''
            )}
            {field(
              copy.hfToken,
              copy.hfHint,
              settings.hfToken,
              value => setSettings(prev => ({ ...prev, hfToken: value })),
              true,
              'hf_...'
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={!dirty}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-black disabled:opacity-40"
              style={{ background: KT.crimson, color: '#fff' }}
            >
              <Check size={15} />
              {copy.save}
            </button>
            <button
              type="button"
              onClick={() => setShowKeys(prev => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-black"
              style={{ border: `1px solid ${KT.line}`, background: KT.bg, color: KT.ink }}
            >
              {showKeys ? <EyeOff size={15} /> : <Eye size={15} />}
              {showKeys ? copy.hide : copy.show}
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-black"
              style={{ border: `1px solid ${KT.line}`, background: KT.bg, color: KT.crimson }}
            >
              <Trash2 size={15} />
              {copy.clear}
            </button>
          </div>
        </Card>
      </div>
    </section>
  );
};

export default ByokSettingsCard;
