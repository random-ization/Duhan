/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as abilityProfiler from "../abilityProfiler.js";
import type * as accountRecovery from "../accountRecovery.js";
import type * as accountRecoveryInternal from "../accountRecoveryInternal.js";
import type * as achievementCatalog from "../achievementCatalog.js";
import type * as achievements from "../achievements.js";
import type * as admin from "../admin.js";
import type * as adminUserUtils from "../adminUserUtils.js";
import type * as ai from "../ai.js";
import type * as ai_authGuards from "../ai/authGuards.js";
import type * as ai_chatClient from "../ai/chatClient.js";
import type * as ai_errorHandlers from "../ai/errorHandlers.js";
import type * as ai_textProcessors from "../ai/textProcessors.js";
import type * as ai_transcriptProcessors from "../ai/transcriptProcessors.js";
import type * as aiCache from "../aiCache.js";
import type * as aiConnections from "../aiConnections.js";
import type * as aiContentFeedback from "../aiContentFeedback.js";
import type * as aiDraftReview from "../aiDraftReview.js";
import type * as aiProviders from "../aiProviders.js";
import type * as aiReliability from "../aiReliability.js";
import type * as aiUsageLogs from "../aiUsageLogs.js";
import type * as aiWritingEvaluation from "../aiWritingEvaluation.js";
import type * as analytics from "../analytics.js";
import type * as android from "../android.js";
import type * as annotations from "../annotations.js";
import type * as assetUrlMigration from "../assetUrlMigration.js";
import type * as auth from "../auth.js";
import type * as awsSigV4 from "../awsSigV4.js";
import type * as canvas from "../canvas.js";
import type * as community from "../community.js";
import type * as communityInsights from "../communityInsights.js";
import type * as contentImport_difficulty from "../contentImport/difficulty.js";
import type * as contentImport_index from "../contentImport/index.js";
import type * as contentImport_shared from "../contentImport/shared.js";
import type * as contentImport_splitter from "../contentImport/splitter.js";
import type * as crons from "../crons.js";
import type * as dailyChallenges from "../dailyChallenges.js";
import type * as dailyTask from "../dailyTask.js";
import type * as dailyTask_index from "../dailyTask/index.js";
import type * as dailyTask_shared from "../dailyTask/shared.js";
import type * as diagnostics from "../diagnostics.js";
import type * as dictionary from "../dictionary.js";
import type * as dictionaryQueries from "../dictionaryQueries.js";
import type * as dictionaryValidators from "../dictionaryValidators.js";
import type * as embeddings from "../embeddings.js";
import type * as entitlements from "../entitlements.js";
import type * as env from "../env.js";
import type * as errors from "../errors.js";
import type * as examAttemptMetrics from "../examAttemptMetrics.js";
import type * as files from "../files.js";
import type * as friends from "../friends.js";
import type * as fsrs from "../fsrs.js";
import type * as fsrsReview from "../fsrsReview.js";
import type * as fsrsUtils from "../fsrsUtils.js";
import type * as grammarMapping from "../grammarMapping.js";
import type * as grammars from "../grammars.js";
import type * as groups from "../groups.js";
import type * as http from "../http.js";
import type * as id from "../id.js";
import type * as importedContent from "../importedContent.js";
import type * as institutes from "../institutes.js";
import type * as jsonValidators from "../jsonValidators.js";
import type * as kiwi from "../kiwi.js";
import type * as kiwiCache from "../kiwiCache.js";
import type * as leaderboard from "../leaderboard.js";
import type * as league from "../league.js";
import type * as learningAssets from "../learningAssets.js";
import type * as learningStats from "../learningStats.js";
import type * as legal from "../legal.js";
import type * as lemonsqueezy from "../lemonsqueezy.js";
import type * as lemonsqueezyHelpers from "../lemonsqueezyHelpers.js";
import type * as logger from "../logger.js";
import type * as mcpHttp from "../mcpHttp.js";
import type * as mcpProtocol from "../mcpProtocol.js";
import type * as migrations_migrateAudioToSpaces from "../migrations/migrateAudioToSpaces.js";
import type * as migrations_migrateAudioToSpacesQueries from "../migrations/migrateAudioToSpacesQueries.js";
import type * as migrations_migrateVocabNotebooks from "../migrations/migrateVocabNotebooks.js";
import type * as newsAdmin from "../newsAdmin.js";
import type * as newsConfig from "../newsConfig.js";
import type * as newsIngestion from "../newsIngestion.js";
import type * as newsProjection from "../newsProjection.js";
import type * as newsSources from "../newsSources.js";
import type * as notePages from "../notePages.js";
import type * as notePages_notePagesMutations from "../notePages/notePagesMutations.js";
import type * as notePages_notePagesQueries from "../notePages/notePagesQueries.js";
import type * as notePages_notePagesTypes from "../notePages/notePagesTypes.js";
import type * as notePages_notePagesUtils from "../notePages/notePagesUtils.js";
import type * as notePages_new from "../notePages_new.js";
import type * as notebooks from "../notebooks.js";
import type * as notificationCopy from "../notificationCopy.js";
import type * as notifications from "../notifications.js";
import type * as onboarding from "../onboarding.js";
import type * as onboarding_index from "../onboarding/index.js";
import type * as onboarding_shared from "../onboarding/shared.js";
import type * as partnerships from "../partnerships.js";
import type * as paymentStatus from "../paymentStatus.js";
import type * as paymentsMutations from "../paymentsMutations.js";
import type * as pdfHelpers from "../pdfHelpers.js";
import type * as podcastActions from "../podcastActions.js";
import type * as podcastTranscripts from "../podcastTranscripts.js";
import type * as podcasts from "../podcasts.js";
import type * as polyglot from "../polyglot.js";
import type * as posthog from "../posthog.js";
import type * as progress from "../progress.js";
import type * as publishers from "../publishers.js";
import type * as qa from "../qa.js";
import type * as qaForum from "../qaForum.js";
import type * as qaTopics from "../qaTopics.js";
import type * as queryLimits from "../queryLimits.js";
import type * as readingBooks from "../readingBooks.js";
import type * as readingLibrary from "../readingLibrary.js";
import type * as readingLibraryActions from "../readingLibraryActions.js";
import type * as readingLibraryAdmin from "../readingLibraryAdmin.js";
import type * as readingLibrarySchema from "../readingLibrarySchema.js";
import type * as readingProgress from "../readingProgress.js";
import type * as recommendations from "../recommendations.js";
import type * as reports from "../reports.js";
import type * as search from "../search.js";
import type * as seedMutations from "../seedMutations.js";
import type * as seedTopikGrammar from "../seedTopikGrammar.js";
import type * as seedYsk from "../seedYsk.js";
import type * as sentenceExplainer_explain from "../sentenceExplainer/explain.js";
import type * as sentenceExplainer_quality from "../sentenceExplainer/quality.js";
import type * as sentenceExplainer_query from "../sentenceExplainer/query.js";
import type * as sentenceExplainer_save from "../sentenceExplainer/save.js";
import type * as sentenceExplainer_shared from "../sentenceExplainer/shared.js";
import type * as sentry from "../sentry.js";
import type * as settings from "../settings.js";
import type * as setupDailyPhrases from "../setupDailyPhrases.js";
import type * as spacesConfig from "../spacesConfig.js";
import type * as speakingCoach from "../speakingCoach.js";
import type * as storage from "../storage.js";
import type * as storageAudit from "../storageAudit.js";
import type * as storagePresign from "../storagePresign.js";
import type * as subscription from "../subscription.js";
import type * as textHash from "../textHash.js";
import type * as topik from "../topik.js";
import type * as topikCoach_index from "../topikCoach/index.js";
import type * as topikCoach_reading from "../topikCoach/reading.js";
import type * as topikCoach_shared from "../topikCoach/shared.js";
import type * as topikCoach_weakPoints from "../topikCoach/weakPoints.js";
import type * as topikCoach_writing from "../topikCoach/writing.js";
import type * as topikMcp from "../topikMcp.js";
import type * as topikRubric from "../topikRubric.js";
import type * as topikWriting from "../topikWriting.js";
import type * as topikWritingCoach from "../topikWritingCoach.js";
import type * as topikWritingCoachKiwi from "../topikWritingCoachKiwi.js";
import type * as topikWritingSeed from "../topikWritingSeed.js";
import type * as topikWritingValidators from "../topikWritingValidators.js";
import type * as transcriptMigrations from "../transcriptMigrations.js";
import type * as transcriptSchema from "../transcriptSchema.js";
import type * as transcriptStorage from "../transcriptStorage.js";
import type * as translateYsk from "../translateYsk.js";
import type * as tts from "../tts.js";
import type * as ttsCache from "../ttsCache.js";
import type * as typing from "../typing.js";
import type * as units from "../units.js";
import type * as user from "../user.js";
import type * as userProfile from "../userProfile.js";
import type * as userSettings from "../userSettings.js";
import type * as userStats from "../userStats.js";
import type * as userStatsHelpers from "../userStatsHelpers.js";
import type * as users from "../users.js";
import type * as utils from "../utils.js";
import type * as validation from "../validation.js";
import type * as videos from "../videos.js";
import type * as vocab from "../vocab.js";
import type * as vocab_vocabMutations from "../vocab/vocabMutations.js";
import type * as vocab_vocabQueries from "../vocab/vocabQueries.js";
import type * as vocab_vocabTypes from "../vocab/vocabTypes.js";
import type * as vocabHelpers from "../vocabHelpers.js";
import type * as vocabPdf from "../vocabPdf.js";
import type * as vocabPdfQueries from "../vocabPdfQueries.js";
import type * as vocab_new from "../vocab_new.js";
import type * as weakPoints from "../weakPoints.js";
import type * as weeklyReport from "../weeklyReport.js";
import type * as xp from "../xp.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  abilityProfiler: typeof abilityProfiler;
  accountRecovery: typeof accountRecovery;
  accountRecoveryInternal: typeof accountRecoveryInternal;
  achievementCatalog: typeof achievementCatalog;
  achievements: typeof achievements;
  admin: typeof admin;
  adminUserUtils: typeof adminUserUtils;
  ai: typeof ai;
  "ai/authGuards": typeof ai_authGuards;
  "ai/chatClient": typeof ai_chatClient;
  "ai/errorHandlers": typeof ai_errorHandlers;
  "ai/textProcessors": typeof ai_textProcessors;
  "ai/transcriptProcessors": typeof ai_transcriptProcessors;
  aiCache: typeof aiCache;
  aiConnections: typeof aiConnections;
  aiContentFeedback: typeof aiContentFeedback;
  aiDraftReview: typeof aiDraftReview;
  aiProviders: typeof aiProviders;
  aiReliability: typeof aiReliability;
  aiUsageLogs: typeof aiUsageLogs;
  aiWritingEvaluation: typeof aiWritingEvaluation;
  analytics: typeof analytics;
  android: typeof android;
  annotations: typeof annotations;
  assetUrlMigration: typeof assetUrlMigration;
  auth: typeof auth;
  awsSigV4: typeof awsSigV4;
  canvas: typeof canvas;
  community: typeof community;
  communityInsights: typeof communityInsights;
  "contentImport/difficulty": typeof contentImport_difficulty;
  "contentImport/index": typeof contentImport_index;
  "contentImport/shared": typeof contentImport_shared;
  "contentImport/splitter": typeof contentImport_splitter;
  crons: typeof crons;
  dailyChallenges: typeof dailyChallenges;
  dailyTask: typeof dailyTask;
  "dailyTask/index": typeof dailyTask_index;
  "dailyTask/shared": typeof dailyTask_shared;
  diagnostics: typeof diagnostics;
  dictionary: typeof dictionary;
  dictionaryQueries: typeof dictionaryQueries;
  dictionaryValidators: typeof dictionaryValidators;
  embeddings: typeof embeddings;
  entitlements: typeof entitlements;
  env: typeof env;
  errors: typeof errors;
  examAttemptMetrics: typeof examAttemptMetrics;
  files: typeof files;
  friends: typeof friends;
  fsrs: typeof fsrs;
  fsrsReview: typeof fsrsReview;
  fsrsUtils: typeof fsrsUtils;
  grammarMapping: typeof grammarMapping;
  grammars: typeof grammars;
  groups: typeof groups;
  http: typeof http;
  id: typeof id;
  importedContent: typeof importedContent;
  institutes: typeof institutes;
  jsonValidators: typeof jsonValidators;
  kiwi: typeof kiwi;
  kiwiCache: typeof kiwiCache;
  leaderboard: typeof leaderboard;
  league: typeof league;
  learningAssets: typeof learningAssets;
  learningStats: typeof learningStats;
  legal: typeof legal;
  lemonsqueezy: typeof lemonsqueezy;
  lemonsqueezyHelpers: typeof lemonsqueezyHelpers;
  logger: typeof logger;
  mcpHttp: typeof mcpHttp;
  mcpProtocol: typeof mcpProtocol;
  "migrations/migrateAudioToSpaces": typeof migrations_migrateAudioToSpaces;
  "migrations/migrateAudioToSpacesQueries": typeof migrations_migrateAudioToSpacesQueries;
  "migrations/migrateVocabNotebooks": typeof migrations_migrateVocabNotebooks;
  newsAdmin: typeof newsAdmin;
  newsConfig: typeof newsConfig;
  newsIngestion: typeof newsIngestion;
  newsProjection: typeof newsProjection;
  newsSources: typeof newsSources;
  notePages: typeof notePages;
  "notePages/notePagesMutations": typeof notePages_notePagesMutations;
  "notePages/notePagesQueries": typeof notePages_notePagesQueries;
  "notePages/notePagesTypes": typeof notePages_notePagesTypes;
  "notePages/notePagesUtils": typeof notePages_notePagesUtils;
  notePages_new: typeof notePages_new;
  notebooks: typeof notebooks;
  notificationCopy: typeof notificationCopy;
  notifications: typeof notifications;
  onboarding: typeof onboarding;
  "onboarding/index": typeof onboarding_index;
  "onboarding/shared": typeof onboarding_shared;
  partnerships: typeof partnerships;
  paymentStatus: typeof paymentStatus;
  paymentsMutations: typeof paymentsMutations;
  pdfHelpers: typeof pdfHelpers;
  podcastActions: typeof podcastActions;
  podcastTranscripts: typeof podcastTranscripts;
  podcasts: typeof podcasts;
  polyglot: typeof polyglot;
  posthog: typeof posthog;
  progress: typeof progress;
  publishers: typeof publishers;
  qa: typeof qa;
  qaForum: typeof qaForum;
  qaTopics: typeof qaTopics;
  queryLimits: typeof queryLimits;
  readingBooks: typeof readingBooks;
  readingLibrary: typeof readingLibrary;
  readingLibraryActions: typeof readingLibraryActions;
  readingLibraryAdmin: typeof readingLibraryAdmin;
  readingLibrarySchema: typeof readingLibrarySchema;
  readingProgress: typeof readingProgress;
  recommendations: typeof recommendations;
  reports: typeof reports;
  search: typeof search;
  seedMutations: typeof seedMutations;
  seedTopikGrammar: typeof seedTopikGrammar;
  seedYsk: typeof seedYsk;
  "sentenceExplainer/explain": typeof sentenceExplainer_explain;
  "sentenceExplainer/quality": typeof sentenceExplainer_quality;
  "sentenceExplainer/query": typeof sentenceExplainer_query;
  "sentenceExplainer/save": typeof sentenceExplainer_save;
  "sentenceExplainer/shared": typeof sentenceExplainer_shared;
  sentry: typeof sentry;
  settings: typeof settings;
  setupDailyPhrases: typeof setupDailyPhrases;
  spacesConfig: typeof spacesConfig;
  speakingCoach: typeof speakingCoach;
  storage: typeof storage;
  storageAudit: typeof storageAudit;
  storagePresign: typeof storagePresign;
  subscription: typeof subscription;
  textHash: typeof textHash;
  topik: typeof topik;
  "topikCoach/index": typeof topikCoach_index;
  "topikCoach/reading": typeof topikCoach_reading;
  "topikCoach/shared": typeof topikCoach_shared;
  "topikCoach/weakPoints": typeof topikCoach_weakPoints;
  "topikCoach/writing": typeof topikCoach_writing;
  topikMcp: typeof topikMcp;
  topikRubric: typeof topikRubric;
  topikWriting: typeof topikWriting;
  topikWritingCoach: typeof topikWritingCoach;
  topikWritingCoachKiwi: typeof topikWritingCoachKiwi;
  topikWritingSeed: typeof topikWritingSeed;
  topikWritingValidators: typeof topikWritingValidators;
  transcriptMigrations: typeof transcriptMigrations;
  transcriptSchema: typeof transcriptSchema;
  transcriptStorage: typeof transcriptStorage;
  translateYsk: typeof translateYsk;
  tts: typeof tts;
  ttsCache: typeof ttsCache;
  typing: typeof typing;
  units: typeof units;
  user: typeof user;
  userProfile: typeof userProfile;
  userSettings: typeof userSettings;
  userStats: typeof userStats;
  userStatsHelpers: typeof userStatsHelpers;
  users: typeof users;
  utils: typeof utils;
  validation: typeof validation;
  videos: typeof videos;
  vocab: typeof vocab;
  "vocab/vocabMutations": typeof vocab_vocabMutations;
  "vocab/vocabQueries": typeof vocab_vocabQueries;
  "vocab/vocabTypes": typeof vocab_vocabTypes;
  vocabHelpers: typeof vocabHelpers;
  vocabPdf: typeof vocabPdf;
  vocabPdfQueries: typeof vocabPdfQueries;
  vocab_new: typeof vocab_new;
  weakPoints: typeof weakPoints;
  weeklyReport: typeof weeklyReport;
  xp: typeof xp;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
