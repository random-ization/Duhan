import { cronJobs, makeFunctionReference } from 'convex/server';
import type { FunctionReference } from 'convex/server';

type PollSourceArgs = {
  sourceKey: string;
};

type ProjectBatchArgs = {
  courseId: string;
  limit: number;
};

type EmptyArgs = Record<string, never>;

const pollSourceAction = makeFunctionReference<'action', PollSourceArgs, unknown>(
  'newsSources:pollSource'
) as unknown as FunctionReference<'action', 'internal', PollSourceArgs, unknown>;

const projectBatchMutation = makeFunctionReference<'mutation', ProjectBatchArgs, unknown>(
  'newsProjection:projectBatch'
) as unknown as FunctionReference<'mutation', 'internal', ProjectBatchArgs, unknown>;

const sendStreakReminderMutation = makeFunctionReference<'mutation', EmptyArgs, unknown>(
  'notifications:sendStreakReminder'
) as unknown as FunctionReference<'mutation', 'internal', EmptyArgs, unknown>;

const sendExamCountdownMutation = makeFunctionReference<'mutation', EmptyArgs, unknown>(
  'notifications:sendExamCountdown'
) as unknown as FunctionReference<'mutation', 'internal', EmptyArgs, unknown>;

const crons = cronJobs();

// Low-frequency baseline polling:
// user feed refresh is now user-scoped, so global ingestion can run much less often.
// For urgent updates, use manual triggers in newsAdmin (triggerSource/triggerAllSources).
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_khan_daily', { minutes: 1440 }, pollSourceAction, {
//   sourceKey: 'khan',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_donga_daily', { minutes: 1440 }, pollSourceAction, {
//   sourceKey: 'donga',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_hankyung_daily', { minutes: 1440 }, pollSourceAction, {
//   sourceKey: 'hankyung',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_mk_daily', { minutes: 1440 }, pollSourceAction, {
//   sourceKey: 'mk',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_itdonga_12h', { minutes: 720 }, pollSourceAction, {
//   sourceKey: 'itdonga',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_voa_12h', { minutes: 720 }, pollSourceAction, {
//   sourceKey: 'voa_ko',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_naver_12h', { minutes: 720 }, pollSourceAction, {
//   sourceKey: 'naver_news_search',
// });
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_poll_wiki_featured_daily', { minutes: 1440 }, pollSourceAction, {
//   sourceKey: 'wiki_ko_featured',
// });

// Projection into textbook_units(courseId="news_ko_mvp")
// DISABLED 2026-12-24: news ingestion stopped to fit Convex free tier (feature/entry kept).
// crons.interval('news_project_to_course_daily', { minutes: 1440 }, projectBatchMutation, {
//   courseId: 'news_ko_mvp',
//   limit: 120,
// });

// Notification pipeline (E3)
crons.interval(
  'notifications_send_streak_reminder_hourly',
  { minutes: 60 },
  sendStreakReminderMutation,
  {}
);
crons.interval(
  'notifications_send_exam_countdown_hourly',
  { minutes: 60 },
  sendExamCountdownMutation,
  {}
);
// Friend activity digest cron disabled 2026-12-23 (friends/community offline).

// League settlement cron disabled 2026-12-23 (league offline).

export default crons;
