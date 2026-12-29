import { describe, expect, it } from 'vitest';
import { buildExamScoreInfo, normalizeExamAttemptAnswers } from './examAttemptMetrics';

const info = buildExamScoreInfo(
  [1, 2, 3, 4].map(number => ({ number, correctAnswer: number - 1, score: 2 }))
);
const read = (answers: Record<string, number>, score?: number) =>
  Object.fromEntries(normalizeExamAttemptAnswers(answers, info, score).answersByNumber);

describe('normalizeExamAttemptAnswers', () => {
  it('reads a partly answered paper by question number', () => {
    // Only the first questions answered: these keys also look like indexes.
    expect(read({ '1': 0, '2': 1 }, 4)).toEqual({ 1: 0, 2: 1 });
    expect(read({ '1': 0, '2': 1 })).toEqual({ 1: 0, 2: 1 });
  });

  it('reads legacy index-keyed rows', () => {
    expect(read({ '0': 0 })).toEqual({ 1: 0 });
    // Question 1 left blank, so no key 0; the recorded score settles it.
    expect(read({ '1': 1, '2': 2 }, 4)).toEqual({ 2: 1, 3: 2 });
  });
});
