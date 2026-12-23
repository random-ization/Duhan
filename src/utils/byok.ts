import {
  safeGetLocalStorageItem,
  safeRemoveLocalStorageItem,
  safeSetLocalStorageItem,
} from './browserStorage';

/**
 * BYOK (bring your own key) settings.
 *
 * The site no longer provides AI. The user's own API keys live only in this
 * browser's localStorage and are sent with each AI request to the Convex
 * action, which uses them for that single call and never stores them.
 * They are never synced to the account or written to the database.
 */

export type ByokSettings = {
  /** OpenAI (or OpenAI-compatible) API key — chat, TTS, Whisper. */
  apiKey: string;
  /** Optional OpenAI-compatible base URL, e.g. https://api.xiaomimimo.com/v1 */
  baseURL: string;
  /** Optional chat model override; empty means gpt-4o-mini. */
  model: string;
  /** Optional Deepgram key for podcast transcription. */
  deepgramKey: string;
  /** Optional HuggingFace token for semantic search / similar articles. */
  hfToken: string;
};

/** Argument shape accepted by Convex AI actions. */
export type ByokArg = {
  apiKey: string;
  baseURL?: string;
  model?: string;
};

const STORAGE_KEY = 'duhan:byok:v1';

export const BYOK_REQUIRED_CODE = 'BYOK_REQUIRED';

export const BYOK_SETTINGS_PATH = '/profile/settings/language';

export const EMPTY_BYOK_SETTINGS: ByokSettings = {
  apiKey: '',
  baseURL: '',
  model: '',
  deepgramKey: '',
  hfToken: '',
};

export function getByokSettings(): ByokSettings {
  const raw = safeGetLocalStorageItem(STORAGE_KEY);
  if (!raw) return { ...EMPTY_BYOK_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<ByokSettings>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      baseURL: typeof parsed.baseURL === 'string' ? parsed.baseURL : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
      deepgramKey: typeof parsed.deepgramKey === 'string' ? parsed.deepgramKey : '',
      hfToken: typeof parsed.hfToken === 'string' ? parsed.hfToken : '',
    };
  } catch {
    return { ...EMPTY_BYOK_SETTINGS };
  }
}

export function saveByokSettings(settings: ByokSettings): boolean {
  const trimmed: ByokSettings = {
    apiKey: settings.apiKey.trim(),
    baseURL: settings.baseURL.trim(),
    model: settings.model.trim(),
    deepgramKey: settings.deepgramKey.trim(),
    hfToken: settings.hfToken.trim(),
  };
  if (!trimmed.apiKey && !trimmed.deepgramKey && !trimmed.hfToken) {
    return safeRemoveLocalStorageItem(STORAGE_KEY);
  }
  return safeSetLocalStorageItem(STORAGE_KEY, JSON.stringify(trimmed));
}

export function clearByokSettings(): boolean {
  return safeRemoveLocalStorageItem(STORAGE_KEY);
}

export function hasByokKey(): boolean {
  return getByokSettings().apiKey.trim().length > 0;
}

export function hasDeepgramKey(): boolean {
  return getByokSettings().deepgramKey.trim().length > 0;
}

/** `byok` argument for Convex AI actions, or undefined when no key is set. */
export function getByokArg(): ByokArg | undefined {
  const settings = getByokSettings();
  const apiKey = settings.apiKey.trim();
  if (!apiKey) return undefined;
  return {
    apiKey,
    ...(settings.baseURL.trim() ? { baseURL: settings.baseURL.trim() } : {}),
    ...(settings.model.trim() ? { model: settings.model.trim() } : {}),
  };
}

export function getDeepgramKeyArg(): string | undefined {
  const key = getByokSettings().deepgramKey.trim();
  return key || undefined;
}

export function getHfTokenArg(): string | undefined {
  const token = getByokSettings().hfToken.trim();
  return token || undefined;
}

export function isByokRequiredError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object') {
    const candidate = error as { code?: unknown; errorCode?: unknown; data?: unknown };
    if (candidate.code === BYOK_REQUIRED_CODE || candidate.errorCode === BYOK_REQUIRED_CODE) {
      return true;
    }
    if (candidate.data === BYOK_REQUIRED_CODE) return true;
    if (
      candidate.data &&
      typeof candidate.data === 'object' &&
      (candidate.data as Record<string, unknown>).code === BYOK_REQUIRED_CODE
    ) {
      return true;
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  return message.includes(BYOK_REQUIRED_CODE);
}

/** Guidance shown instead of an error when no key is filled in. */
export function byokRequiredMessage(language?: string): string {
  if (language && !language.toLowerCase().startsWith('zh')) {
    return 'Please add your own API key first (Profile → Settings → AI API Key). This site no longer provides AI; usage is billed to your key.';
  }
  return '请先填写自己的 API key（个人中心 → 设置 → AI API Key）。本站不再提供 AI，填写后费用由你的 key 承担。';
}
