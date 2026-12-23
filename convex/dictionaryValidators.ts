import { v } from 'convex/values';

// Validators for the KRDICT search payload cached in `dictionary_cache`.
// Mirrors the DictionaryEntry / SearchResult interfaces in dictionary.ts
// (which is a 'use node' module, so the validators live here for reuse by
// schema.ts and dictionaryQueries.ts).
export const DictionaryEntryValidator = v.object({
  targetCode: v.string(),
  word: v.string(),
  pronunciation: v.optional(v.string()),
  wordGrade: v.optional(v.string()),
  pos: v.optional(v.string()),
  link: v.optional(v.string()),
  senses: v.array(
    v.object({
      order: v.number(),
      definition: v.string(),
      translation: v.optional(
        v.object({
          lang: v.string(),
          word: v.string(),
          definition: v.string(),
        })
      ),
      examples: v.optional(
        v.array(
          v.object({
            ko: v.string(),
            translation: v.optional(v.string()),
          })
        )
      ),
    })
  ),
});

export const DictionarySearchResultValidator = v.object({
  total: v.number(),
  start: v.number(),
  num: v.number(),
  entries: v.array(DictionaryEntryValidator),
});
