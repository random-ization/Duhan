'use node';
import { ActionCtx, action } from './_generated/server';
import { makeFunctionReference, type FunctionReference } from 'convex/server';
import { v } from 'convex/values';
import { toErrorMessage } from './errors';
import { createLogger } from './logger';
import { tokenizeWithCache } from './kiwi';

import { buildAffixCandidateSet, inferLemma, scoreGrammarMatch } from './grammarMapping';
import type { TokenInfo } from 'kiwi-nlp';
import { GrammarMatch } from './dictionaryQueries';

const log = createLogger('DICTIONARY');

const KRDICT_API_URL = 'https://krdict.korean.go.kr/api/search';
const KRDICT_VIEW_URL = 'https://krdict.korean.go.kr/api/view';

// Translation language codes
// 1: 영어(English), 2: 일본어(Japanese), 3: 프랑스어(French), 4: 스페인어(Spanish)
// 5: 아랍어(Arabic), 6: 몽골어(Mongolian), 7: 베트남어(Vietnamese), 8: 태국어(Thai)
// 9: 인도네시아어(Indonesian), 10: 러시아어(Russian), 11: 중국어(Chinese)
const TRANS_LANG_MAP: Record<string, string> = {
  en: '1',
  ja: '2',
  fr: '3',
  es: '4',
  ar: '5',
  mn: '6',
  vi: '7',
  th: '8',
  id: '9',
  ru: '10',
  zh: '11',
};

const POSTPOSITION_SUFFIXES = [
  '에서부터',
  '으로부터',
  '로부터',
  '에게서',
  '께서',
  '까지',
  '부터',
  '에서',
  '으로',
  '로',
  '에게',
  '한테',
  '께',
  '와',
  '과',
  '도',
  '만',
  '은',
  '는',
  '이',
  '가',
  '을',
  '를',
  '에',
  '의',
];

function normalizeLookupWord(value: string): string {
  return value.replaceAll(/[^\p{L}\p{N}]+/gu, '').trim();
}

function stripPostposition(value: string): string {
  const trimmed = normalizeLookupWord(value);
  for (const suffix of POSTPOSITION_SUFFIXES) {
    if (trimmed.endsWith(suffix) && trimmed.length > suffix.length) {
      return trimmed.slice(0, -suffix.length);
    }
  }
  return trimmed;
}

export interface DictionaryEntry {
  targetCode: string;
  word: string;
  pronunciation?: string;
  wordGrade?: string; // 초급, 중급, 고급
  pos?: string; // 품사 (part of speech)
  link?: string;
  senses: Array<{
    order: number;
    definition: string;
    translation?: {
      lang: string;
      word: string;
      definition: string;
    };
    examples?: Array<{
      ko: string;
      translation?: string;
    }>;
  }>;
}

export interface SearchResult {
  total: number;
  start: number;
  num: number;
  entries: DictionaryEntry[];
}

function emptySearchResult(start?: number, num?: number): SearchResult {
  const safeStart = Number.isFinite(start) && (start ?? 0) > 0 ? Math.floor(start as number) : 1;
  const requestedNum = Number.isFinite(num) ? (num as number) : 10;
  const safeNum = Math.max(10, Math.min(Math.floor(requestedNum), 100));
  return {
    total: 0,
    start: safeStart,
    num: safeNum,
    entries: [],
  };
}

/**
 * Parse XML response from KRDICT API
 */
function parseSearchXML(xmlText: string): SearchResult {
  // Simple XML parsing without external dependencies
  const getTagContent = (xml: string, tag: string): string => {
    const regex = new RegExp(String.raw`<${tag}>([\s\S]*?)</${tag}>`, 'i');
    const match = regex.exec(xml);
    return match ? match[1].trim() : '';
  };

  const getAllTagContents = (xml: string, tag: string): string[] => {
    const regex = new RegExp(String.raw`<${tag}>([\s\S]*?)</${tag}>`, 'gi');
    const matches = [];
    let match;
    while ((match = regex.exec(xml)) !== null) {
      matches.push(match[1].trim());
    }
    return matches;
  };

  const total = Number.parseInt(getTagContent(xmlText, 'total'), 10) || 0;
  const start = Number.parseInt(getTagContent(xmlText, 'start'), 10) || 1;
  const num = Number.parseInt(getTagContent(xmlText, 'num'), 10) || 10;

  const items = getAllTagContents(xmlText, 'item');
  const entries: DictionaryEntry[] = items.map(item => {
    const senses = getAllTagContents(item, 'sense');

    return {
      targetCode: getTagContent(item, 'target_code'),
      word: getTagContent(item, 'word'),
      pronunciation: getTagContent(item, 'pronunciation') || undefined,
      wordGrade: getTagContent(item, 'word_grade') || undefined,
      pos: getTagContent(item, 'pos') || undefined,
      link: getTagContent(item, 'link') || undefined,
      senses: senses.map((sense, index) => {
        const translations = getAllTagContents(sense, 'translation');
        const firstTranslation = translations[0] || '';

        return {
          order: Number.parseInt(getTagContent(sense, 'sense_order'), 10) || index + 1,
          definition: getTagContent(sense, 'definition'),
          translation: firstTranslation
            ? {
                lang: getTagContent(firstTranslation, 'trans_lang'),
                word: getTagContent(firstTranslation, 'trans_word'),
                definition: getTagContent(firstTranslation, 'trans_dfn'),
              }
            : undefined,
          examples: getAllTagContents(sense, 'example').map(ex => ({
            ko: getTagContent(ex, 'example_ko') || getTagContent(ex, 'exam') || '',
            translation: getTagContent(ex, 'example_en') || getTagContent(ex, 'example_zh') || getTagContent(ex, 'example_vi') || getTagContent(ex, 'example_mn') || undefined
          })).filter(ex => !!ex.ko)
        };
      }),
    };
  });

  return { total, start, num, entries };
}

type KrdictSearchArgs = {
  query: string;
  translationLang?: string;
  start?: number;
  num?: number;
  part?: string;
  sort?: string;
};

const KRDICT_TIMEOUT_MS = 8000;

function normalizeSearchStart(start?: number): number {
  return start || 1;
}

function normalizeSearchNum(num?: number): number {
  return Math.max(10, Math.min(num || 10, 100));
}

/**
 * Fetch one KRDICT search page. Returns null when no API key is configured,
 * throws on HTTP/API errors and on timeout — callers must not cache those.
 */
async function fetchKrdictSearch(args: KrdictSearchArgs): Promise<SearchResult | null> {
  const apiKey = process.env.KRDICT_API_KEY;
  if (!apiKey) return null;

  const params = new URLSearchParams({
    key: apiKey,
    q: args.query,
    start: String(normalizeSearchStart(args.start)),
    num: String(normalizeSearchNum(args.num)),
  });

  if (args.part) params.set('part', args.part);
  if (args.sort) params.set('sort', args.sort);

  if (args.translationLang) {
    const transLangCode = TRANS_LANG_MAP[args.translationLang];
    if (transLangCode) {
      params.set('translated', 'y');
      params.set('trans_lang', transLangCode);
    }
  }

  const url = `${KRDICT_API_URL}?${params.toString()}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), KRDICT_TIMEOUT_MS);
  let xmlText: string;
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`KRDICT API error: ${response.status}`);
    }
    xmlText = await response.text();
  } finally {
    clearTimeout(timeout);
  }
  if (xmlText.includes('<error>')) {
    const errorCode = /<error_code>(\d+)<\/error_code>/.exec(xmlText)?.[1];
    const errorMsg = /<message>([^<]+)<\/message>/.exec(xmlText)?.[1];
    throw new Error(`KRDICT Error ${errorCode}: ${errorMsg}`);
  }
  return parseSearchXML(xmlText);
}

// --- KRDICT search cache (dictionary_cache table) ------------------------
// This module is 'use node', so cache reads/writes go through the
// internalQuery/internalMutation in dictionaryQueries.ts.

const getDictionaryCacheRef = makeFunctionReference<'query', { key: string }, SearchResult | null>(
  'dictionaryQueries:getDictionaryCache'
) as unknown as FunctionReference<'query', 'internal', { key: string }, SearchResult | null>;

const upsertDictionaryCacheRef = makeFunctionReference<
  'mutation',
  { key: string; query: string; result: SearchResult },
  unknown
>('dictionaryQueries:upsertDictionaryCache') as unknown as FunctionReference<
  'mutation',
  'internal',
  { key: string; query: string; result: SearchResult },
  unknown
>;

function dictionaryCacheKey(args: KrdictSearchArgs): string {
  // Normalize exactly the way fetchKrdictSearch builds the request, so
  // equivalent calls share one cache row. An unmapped translationLang sends
  // no translation params, so it keys the same as no translationLang.
  const transLangCode = args.translationLang ? TRANS_LANG_MAP[args.translationLang] : undefined;
  return JSON.stringify([
    'krdict-search-v1',
    args.query.trim(),
    transLangCode ?? '',
    args.part ?? '',
    args.sort ?? '',
    normalizeSearchStart(args.start),
    normalizeSearchNum(args.num),
  ]);
}

/**
 * Cache-first KRDICT search. Successful responses (including genuinely
 * empty ones) are cached; errors and missing-API-key nulls are not.
 * Cache read/write failures degrade to a plain API call.
 */
async function fetchKrdictSearchCached(
  ctx: ActionCtx,
  args: KrdictSearchArgs
): Promise<SearchResult | null> {
  const key = dictionaryCacheKey(args);
  try {
    const cached = await ctx.runQuery(getDictionaryCacheRef, { key });
    if (cached) return cached;
  } catch (error: unknown) {
    log.warn('Dictionary cache read failed, falling through to KRDICT', {
      error: toErrorMessage(error),
    });
  }

  const result = await fetchKrdictSearch({ ...args, query: args.query.trim() });
  if (result) {
    try {
      await ctx.runMutation(upsertDictionaryCacheRef, {
        key,
        query: args.query.trim(),
        result,
      });
    } catch (error: unknown) {
      log.warn('Dictionary cache write failed', { error: toErrorMessage(error) });
    }
  }
  return result;
}

const getWordByLemmaQueryRef = makeFunctionReference<
  'query',
  { lemma: string },
  {
    word: string;
    meaning: string;
    meaningEn?: string;
    meaningVi?: string;
    meaningMn?: string;
    partOfSpeech: string;
    pronunciation?: string;
    hanja?: string;
    audioUrl?: string;
  } | null
>('dictionaryQueries:getWordByLemmaQuery') as unknown as FunctionReference<
  'query',
  'internal',
  { lemma: string },
  {
    word: string;
    meaning: string;
    meaningEn?: string;
    meaningVi?: string;
    meaningMn?: string;
    partOfSpeech: string;
    pronunciation?: string;
    hanja?: string;
    audioUrl?: string;
  } | null
>;

const getGrammarPointsForMatchingQueryRef = makeFunctionReference<
  'query',
  Record<string, never>,
  Array<GrammarMatch & { searchPatterns: string[] }>
>('dictionaryQueries:getGrammarPointsForMatchingQuery') as unknown as FunctionReference<
  'query',
  'internal',
  Record<string, never>,
  Array<GrammarMatch & { searchPatterns: string[] }>
>;

let cachedGrammarPoints: Array<GrammarMatch & { searchPatterns: string[] }> | null = null;
let cachedGrammarPointsAt = 0;

async function getGrammarPointsForMatching(
  ctx: ActionCtx
): Promise<Array<GrammarMatch & { searchPatterns: string[] }>> {
  const now = Date.now();
  if (cachedGrammarPoints && now - cachedGrammarPointsAt < 5 * 60_000) return cachedGrammarPoints;
  const all = await ctx.runQuery(getGrammarPointsForMatchingQueryRef, {});
  cachedGrammarPoints = all;
  cachedGrammarPointsAt = now;
  return all;
}

type SupportedLanguage = 'zh' | 'en' | 'vi' | 'mn';

function resolveSupportedLanguage(language?: string): SupportedLanguage {
  const normalized = (language || '').toLowerCase();
  if (normalized.startsWith('en')) return 'en';
  if (normalized.startsWith('vi')) return 'vi';
  if (normalized.startsWith('mn')) return 'mn';
  return 'zh';
}

function localizeGrammarText(
  grammar: GrammarMatch,
  field: 'title' | 'summary',
  language: SupportedLanguage
): string {
  if (field === 'title') {
    const candidates =
      language === 'en'
        ? [grammar.titleEn, grammar.title, grammar.titleVi, grammar.titleMn]
        : language === 'vi'
          ? [grammar.titleVi, grammar.titleEn, grammar.title, grammar.titleMn]
          : language === 'mn'
            ? [grammar.titleMn, grammar.titleEn, grammar.title, grammar.titleVi]
            : [grammar.titleZh, grammar.title, grammar.titleEn, grammar.titleVi, grammar.titleMn];
    return candidates.find(value => typeof value === 'string' && value.trim().length > 0) || '';
  }

  const candidates =
    language === 'en'
      ? [grammar.summaryEn, grammar.summary, grammar.summaryVi, grammar.summaryMn]
      : language === 'vi'
        ? [grammar.summaryVi, grammar.summaryEn, grammar.summary, grammar.summaryMn]
        : language === 'mn'
          ? [grammar.summaryMn, grammar.summaryEn, grammar.summary, grammar.summaryVi]
          : [grammar.summary, grammar.summaryEn, grammar.summaryVi, grammar.summaryMn];
  return candidates.find(value => typeof value === 'string' && value.trim().length > 0) || '';
}

function localizeWordMeaning(
  word: { meaning: string; meaningEn?: string; meaningVi?: string; meaningMn?: string },
  language: SupportedLanguage
): string {
  const candidates =
    language === 'en'
      ? [word.meaningEn, word.meaning, word.meaningVi, word.meaningMn]
      : language === 'vi'
        ? [word.meaningVi, word.meaningEn, word.meaning, word.meaningMn]
        : language === 'mn'
          ? [word.meaningMn, word.meaningEn, word.meaning, word.meaningVi]
          : [word.meaning, word.meaningEn, word.meaningVi, word.meaningMn];
  return candidates.find(value => typeof value === 'string' && value.trim().length > 0) || '';
}

function pickWordTokens(
  tokens: TokenInfo[],
  text: string,
  charIndex?: number,
  surfaceHint?: string
) {
  let anchor: TokenInfo | undefined;
  if (charIndex !== undefined) {
    anchor = tokens.find(t => charIndex >= t.position && charIndex < t.position + t.length);
  }
  if (!anchor && surfaceHint) {
    anchor = tokens.find(t => t.str === surfaceHint);
  }
  if (!anchor) return null;

  const group = tokens.filter(
    t =>
      t.wordPosition === anchor.wordPosition &&
      t.sentPosition === anchor.sentPosition &&
      t.lineNumber === anchor.lineNumber
  );

  const begin = Math.min(...group.map(t => t.position));
  const end = Math.max(...group.map(t => t.position + t.length));
  const surface =
    begin >= 0 && end <= text.length ? text.slice(begin, end) : surfaceHint || anchor.str;
  return { group, begin, end, surface };
}

export const lookupWithMorphology = action({
  args: {
    surface: v.string(),
    contextText: v.optional(v.string()),
    charIndexInContext: v.optional(v.number()),
    translationLang: v.optional(v.string()),
    num: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const responseLanguage = resolveSupportedLanguage(args.translationLang);
    const text = args.contextText || args.surface;
    let tokenGroup: ReturnType<typeof pickWordTokens> | null = null;
    let tokens: TokenInfo[] = [];
    try {
      // Add a timeout for kiwi tokenization to avoid hanging requests
      const tokenizationPromise = tokenizeWithCache(text);
      const timeoutPromise = new Promise<TokenInfo[]>((_, reject) =>
        setTimeout(() => reject(new Error('Kiwi tokenization timed out')), 5000)
      );

      tokens = await Promise.race([tokenizationPromise, timeoutPromise]);
      tokenGroup = pickWordTokens(tokens, text, args.charIndexInContext, args.surface);
    } catch (error: unknown) {
      log.error('Kiwi tokenization failed', error);
      tokenGroup = null;
    }

    const morphemes = tokenGroup?.group ?? [];
    const { lemma, pos } = inferLemma(morphemes, args.surface);
    const surfaceFromContext = tokenGroup?.surface ?? args.surface;

    const affixForms = morphemes
      .filter(t => t.tag.startsWith('E') || t.tag.startsWith('J'))
      .map(t => t.str);
    const affixCandidates = buildAffixCandidateSet(affixForms);

    let grammarMatches: GrammarMatch[] = [];
    try {
      if (affixCandidates.size > 0) {
        const grammarPoints = await getGrammarPointsForMatching(ctx);
        const scored = grammarPoints
          .map(g => ({
            ...g,
            score: scoreGrammarMatch(g.searchPatterns, affixCandidates),
          }))
          .filter(g => g.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 5)
          .map(g => ({
            id: g.id,
            title: localizeGrammarText(g, 'title', responseLanguage),
            summary: localizeGrammarText(g, 'summary', responseLanguage),
            type: g.type,
            level: g.level,
          }));
        grammarMatches = scored;
      }
    } catch {
      grammarMatches = [];
    }

    const wordFromDb = await ctx.runQuery(getWordByLemmaQueryRef, { lemma });

    let krdict: SearchResult | null = null;
    let krdictError: string | null = null;
    const queryCandidates = [
      normalizeLookupWord(lemma),
      normalizeLookupWord(surfaceFromContext),
      normalizeLookupWord(args.surface),
      stripPostposition(lemma),
      stripPostposition(surfaceFromContext),
      stripPostposition(args.surface),
    ]
      .map(value => value.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    const uniqueCandidates = queryCandidates.filter(value => {
      if (seen.has(value)) return false;
      seen.add(value);
      return true;
    });
    try {
      for (const query of uniqueCandidates) {
        const res = await fetchKrdictSearchCached(ctx, {
          query,
          translationLang: args.translationLang,
          num: args.num ?? 10,
          part: 'word',
          sort: 'dict',
        });
        krdict = res;
        if (res?.entries?.length) break;
      }
    } catch (error: unknown) {
      krdictError = toErrorMessage(error);
    }

    return {
      token: tokenGroup
        ? {
            surface: surfaceFromContext,
            lemma,
            pos: pos ?? null,
            begin: tokenGroup.begin,
            len: tokenGroup.end - tokenGroup.begin,
          }
        : { surface: args.surface, lemma, pos: pos ?? null, begin: null, len: null },
      morphemes: morphemes.map(t => ({
        form: t.str,
        tag: t.tag,
        begin: t.position,
        len: t.length,
      })),
      wordFromDb: wordFromDb
        ? {
            word: wordFromDb.word,
            meaning: localizeWordMeaning(wordFromDb, responseLanguage),
            partOfSpeech: wordFromDb.partOfSpeech,
            pronunciation: wordFromDb.pronunciation,
            hanja: wordFromDb.hanja,
            audioUrl: wordFromDb.audioUrl,
          }
        : null,
      grammarMatches,
      krdict,
      krdictError,
    };
  },
});

/**
 * Search Korean dictionary.
 *
 * Results are served from the dictionary_cache table when fresh (see
 * dictionaryQueries.ts for TTLs); cache misses go to KRDICT with an
 * 8-second timeout. With `withFallbacks`, an empty result retries
 * server-side with sort='dict', then with no part filter — the chain the
 * dictionary page/dropdown used to run as three serial client calls.
 * Each step is cached independently, so a warm chain is one action call
 * plus cache lookups instead of three action calls.
 */
export const searchDictionary = action({
  args: {
    query: v.string(),
    translationLang: v.optional(v.string()), // en, zh, vi, mn, ja, etc.
    start: v.optional(v.number()), // Starting index (default 1)
    num: v.optional(v.number()), // Number of results (default 10, max 100)
    part: v.optional(v.string()), // word, dfn, exam (search in word, definition, or example)
    sort: v.optional(v.string()), // dict (dictionary order), popular (by popularity)
    withFallbacks: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const query = args.query.trim();
    if (!query) {
      return emptySearchResult(args.start, args.num);
    }

    if (!process.env.KRDICT_API_KEY) {
      log.warn('Missing KRDICT_API_KEY environment variable');
      return emptySearchResult(args.start, args.num);
    }

    const attempts: KrdictSearchArgs[] = [
      {
        query,
        translationLang: args.translationLang,
        start: args.start,
        num: args.num,
        part: args.part,
        sort: args.sort,
      },
    ];
    if (args.withFallbacks) {
      if (args.sort !== 'dict') {
        attempts.push({ ...attempts[0], sort: 'dict' });
      }
      if (args.part !== undefined) {
        attempts.push({ ...attempts[0], part: undefined, sort: 'dict' });
      }
    }

    log.info('Searching: ' + query);
    let result: SearchResult | null = null;
    for (const attempt of attempts) {
      try {
        result = await fetchKrdictSearchCached(ctx, attempt);
      } catch (error: unknown) {
        // Match the old client chain: a failed attempt counts as empty
        // and the next fallback still runs. Errors are never cached.
        log.error('Search error', error);
        result = null;
      }
      if (result?.entries.length) break;
    }
    if (!result) {
      return emptySearchResult(args.start, args.num);
    }
    log.info(`Found ${result.total} results for "${query}"`);
    return result;
  },
});

/**
 * Get detailed word information by target code
 */
export const getWordDetail = action({
  args: {
    targetCode: v.string(),
    translationLang: v.optional(v.string()),
  },
  handler: async (_ctx, args) => {
    const apiKey = process.env.KRDICT_API_KEY;
    if (!apiKey) {
      log.warn('Missing KRDICT_API_KEY for getWordDetail');
      return null;
    }

    const params = new URLSearchParams({
      key: apiKey,
      q: args.targetCode,
      method: 'target_code',
    });

    // Add translation if requested
    if (args.translationLang) {
      const transLangCode = TRANS_LANG_MAP[args.translationLang];
      if (transLangCode) {
        params.set('translated', 'y');
        params.set('trans_lang', transLangCode);
      }
    }

    const url = `${KRDICT_VIEW_URL}?${params.toString()}`;
    log.info('Getting detail for: ' + args.targetCode);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let response: Response;
      try {
        response = await fetch(url, { signal: controller.signal });
      } finally {
        clearTimeout(timeout);
      }
      if (!response.ok) {
        log.error(`Detail API error status: ${response.status}`);
        return null;
      }

      const xmlText = await response.text();

      // Check for error response
      if (xmlText.includes('<error>')) {
        const errorCode = /<error_code>(\d+)<\/error_code>/.exec(xmlText)?.[1];
        const errorMsg = /<message>([^<]+)<\/message>/.exec(xmlText)?.[1];
        log.error(`Detail error ${errorCode}: ${errorMsg ?? 'Unknown error'}`);
        return null;
      }

      const result = parseSearchXML(xmlText);
      return result.entries[0] || null;
    } catch (error: unknown) {
      log.error('Search error', error);
      return null;
    }
  },
});
