import { describe, expect, it } from 'vitest';
import { getAuthedDocumentTitle } from '../../src/utils/appTitle';

const translate = (key: string, options?: { defaultValue?: string }) => {
  const dictionary: Record<string, string> = {
    'common.appName': 'DuHan',
    'nav.dashboard': '仪表盘',
  };

  return dictionary[key] ?? options?.defaultValue ?? key;
};

describe('getAuthedDocumentTitle', () => {
  it('falls back to route config titles for standard authed pages', () => {
    expect(getAuthedDocumentTitle('/dashboard', translate)).toBe('仪表盘 - DuHan');
  });
});
