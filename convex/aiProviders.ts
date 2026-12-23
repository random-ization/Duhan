import { ConvexError, v } from 'convex/values';
import { toErrorMessage } from './errors';

/**
 * BYOK (bring your own key) AI provider resolution.
 *
 * The site no longer provides AI: there is no station API key in the Convex
 * environment and this module never reads one. Every AI action receives the
 * caller's own key in its arguments (`byok`), uses it for that single
 * request, and never persists it (no DB row, no scheduler args, no logs).
 * The browser keeps the key in localStorage; see src/utils/byok.ts.
 */

export type ChatProviderKind = 'byok';

export type ChatProviderConfig = {
  provider: ChatProviderKind;
  apiKey: string;
  model: string;
  baseURL?: string;
};

export type ChatProviderRequirements = {
  vision?: boolean;
};

export type FastChatCompletionOptions = {
  max_completion_tokens: number;
  thinking?: { type: 'disabled' };
};

/** Caller-supplied credentials for one AI request. Never stored server-side. */
export type ByokConfig = {
  apiKey: string;
  /** Optional OpenAI-compatible endpoint, e.g. https://api.xiaomimimo.com/v1 */
  baseURL?: string;
  /** Optional chat model override; defaults to gpt-4o-mini. */
  model?: string;
};

export const byokArgValidator = v.object({
  apiKey: v.string(),
  baseURL: v.optional(v.string()),
  model: v.optional(v.string()),
});

export const BYOK_REQUIRED_CODE = 'BYOK_REQUIRED';

export const BYOK_REQUIRED_MESSAGE =
  '请先填写自己的 API key（个人中心 → 设置 → AI API Key）。本站不再提供 AI，填写后费用由你的 key 承担。';

export function byokRequiredError(): ConvexError<string> {
  return new ConvexError(BYOK_REQUIRED_CODE);
}

export function isByokRequiredError(error: unknown): boolean {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (data === BYOK_REQUIRED_CODE) return true;
    if (
      data &&
      typeof data === 'object' &&
      (data as Record<string, unknown>).code === BYOK_REQUIRED_CODE
    ) {
      return true;
    }
  }
  return toErrorMessage(error).includes(BYOK_REQUIRED_CODE);
}

const DEFAULT_CHAT_MODEL = 'gpt-4o-mini';
const MAX_API_KEY_LENGTH = 512;
const MAX_MODEL_LENGTH = 128;

const PRIVATE_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?f[cd][0-9a-f]{2}:/i,
];

/**
 * Validate a caller-supplied OpenAI-compatible base URL.
 * The Convex action will call this URL server-side, so only public https
 * endpoints are accepted (blocks loopback/private/metadata SSRF targets).
 * Returns undefined when no base URL was supplied; throws on a bad one.
 */
export function normalizeByokBaseURL(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConvexError('BYOK_BASE_URL_INVALID');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new ConvexError('BYOK_BASE_URL_INVALID');
  }
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || PRIVATE_HOST_PATTERNS.some(pattern => pattern.test(host))) {
    throw new ConvexError('BYOK_BASE_URL_INVALID');
  }
  return value.replace(/\/+$/, '');
}

export function normalizeByokConfig(byok: ByokConfig | undefined | null): ByokConfig | null {
  const apiKey = byok?.apiKey?.trim();
  if (!apiKey || apiKey.length > MAX_API_KEY_LENGTH) return null;
  const model = byok?.model?.trim();
  return {
    apiKey,
    baseURL: normalizeByokBaseURL(byok?.baseURL),
    model: model && model.length <= MAX_MODEL_LENGTH ? model : undefined,
  };
}

export function hasByokKey(byok: ByokConfig | undefined | null): boolean {
  return normalizeByokConfig(byok) !== null;
}

/**
 * Resolve the single provider for a request from the caller's own key.
 * Returns an empty list when no usable key was supplied — callers must then
 * surface BYOK_REQUIRED instead of falling back to any station key.
 */
export function resolveChatProviderConfigs(
  byok: ByokConfig | undefined | null,
  _requirements: ChatProviderRequirements = {}
): ChatProviderConfig[] {
  const normalized = normalizeByokConfig(byok);
  if (!normalized) return [];
  return [
    {
      provider: 'byok',
      apiKey: normalized.apiKey,
      model: normalized.model || DEFAULT_CHAT_MODEL,
      ...(normalized.baseURL ? { baseURL: normalized.baseURL } : {}),
    },
  ];
}

export function buildFastChatCompletionOptions(
  provider: ChatProviderConfig,
  maxCompletionTokens: number
): FastChatCompletionOptions {
  const normalizedLimit = Math.max(64, Math.min(16_384, Math.floor(maxCompletionTokens)));
  return {
    max_completion_tokens: normalizedLimit,
    // Xiaomi Mimo models think by default; these call sites want fast JSON.
    ...(provider.model.toLowerCase().startsWith('mimo')
      ? { thinking: { type: 'disabled' as const } }
      : {}),
  };
}

export function isModelAccessError(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes('model_not_found') ||
    message.includes('does not exist or you do not have access to it') ||
    message.includes('unknown model') ||
    message.includes('unsupported model')
  );
}
