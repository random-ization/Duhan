import { useMemo } from 'react';
import { useQuery } from 'convex/react';
import { TOPIK } from '../utils/convexRefs';
import type { TopikExam } from '../types';

export interface UseTopikExamsResult {
  exams: TopikExam[];
  /** True until the first getExams result arrives; exams is [] meanwhile. */
  isLoading: boolean;
}

export const useTopikExams = (): UseTopikExamsResult => {
  const topikExamsData = useQuery(TOPIK.getExams, { limit: 200 });

  const exams = useMemo<TopikExam[]>(() => {
    if (!topikExamsData) return [];
    return Array.isArray(topikExamsData) ? topikExamsData : (topikExamsData.page ?? []);
  }, [topikExamsData]);

  // Convex useQuery returns undefined while loading. Callers must not render
  // that as "0 exams available" — that made the lobby look empty on first
  // paint until the query resolved (often noticed only after switching tabs).
  return { exams, isLoading: topikExamsData === undefined };
};
