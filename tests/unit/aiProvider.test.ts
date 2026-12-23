import { describe, expect, it } from 'vitest';
import {
  buildFastChatCompletionOptions,
  isModelAccessError,
  normalizeByokBaseURL,
  resolveChatProviderConfigs,
} from '../../convex/aiProviders';

describe('resolveChatProviderConfigs (BYOK)', () => {
  it('returns no provider when the caller supplies no key', () => {
    expect(resolveChatProviderConfigs(undefined)).toEqual([]);
    expect(resolveChatProviderConfigs(null)).toEqual([]);
    expect(resolveChatProviderConfigs({ apiKey: '   ' })).toEqual([]);
  });

  it('uses OpenAI defaults with only a caller key', () => {
    expect(resolveChatProviderConfigs({ apiKey: 'sk-user' })).toEqual([
      { provider: 'byok', apiKey: 'sk-user', model: 'gpt-4o-mini' },
    ]);
  });

  it('honours caller base URL and model (e.g. Xiaomi Mimo)', () => {
    expect(
      resolveChatProviderConfigs({
        apiKey: 'mimo-user',
        baseURL: 'https://api.xiaomimimo.com/v1/',
        model: 'mimo-v2.5',
      })
    ).toEqual([
      {
        provider: 'byok',
        apiKey: 'mimo-user',
        baseURL: 'https://api.xiaomimimo.com/v1',
        model: 'mimo-v2.5',
      },
    ]);
  });

  it('rejects non-https and private base URLs (SSRF guard)', () => {
    expect(() => normalizeByokBaseURL('http://api.openai.com/v1')).toThrow();
    expect(() => normalizeByokBaseURL('https://localhost/v1')).toThrow();
    expect(() => normalizeByokBaseURL('https://169.254.169.254/latest')).toThrow();
    expect(() => normalizeByokBaseURL('https://192.168.1.1/v1')).toThrow();
    expect(normalizeByokBaseURL('')).toBeUndefined();
    expect(normalizeByokBaseURL('https://api.openai.com/v1')).toBe('https://api.openai.com/v1');
  });
});

describe('buildFastChatCompletionOptions', () => {
  it('disables Mimo thinking and clamps the output budget', () => {
    expect(
      buildFastChatCompletionOptions({ provider: 'byok', apiKey: 'key', model: 'mimo-v2.5' }, 900)
    ).toEqual({ max_completion_tokens: 900, thinking: { type: 'disabled' } });
  });

  it('does not send Mimo-only options to OpenAI models', () => {
    expect(
      buildFastChatCompletionOptions({ provider: 'byok', apiKey: 'key', model: 'gpt-4o-mini' }, 32)
    ).toEqual({ max_completion_tokens: 64 });
  });
});

describe('isModelAccessError', () => {
  it('detects missing model access errors', () => {
    expect(
      isModelAccessError(
        new Error('404 The model `mimo-v2-flash` does not exist or you do not have access to it.')
      )
    ).toBe(true);
  });

  it('ignores unrelated request failures', () => {
    expect(isModelAccessError(new Error('socket hang up'))).toBe(false);
  });
});
