/**
 * TOPIK II writing rubric, shared by the built-in grader (aiWritingEvaluation)
 * and the MCP tools (topikMcp) so both score on the same scale.
 */

export interface RubricConfig {
  taskMax: number;
  structureMax: number;
  languageMax: number;
  totalMax: number;
  rubricText: string;
}

export function clampInt(value: number, max: number): number {
  return Math.min(Math.max(0, Math.round(value)), max);
}

export function toPercent(points: number, max: number): number {
  if (max <= 0) return 0;
  return clampInt((points / max) * 100, 100);
}

export function getRubricConfig(question: {
  number: number;
  questionType: string;
  score: number;
}): RubricConfig {
  if (question.number === 53) {
    return {
      taskMax: 7,
      structureMax: 7,
      languageMax: 16,
      totalMax: 30,
      rubricText: `第53题（小作文）请严格按以下分值：
- 内容完成度：7分（A=7, B=6, C=4~5, D=3, E=2, F=0~1）
- 文章结构：7分（A=7, B=6, C=4~5, D=3, E=2, F=0~1）
- 语言使用：16分（A=16, B=14, C=10~12, D=8, E=6, F=0~4）`,
    };
  }

  if (question.number === 54) {
    return {
      taskMax: 12,
      structureMax: 12,
      languageMax: 26,
      totalMax: 50,
      rubricText: `第54题（大作文）请严格按以下分值：
- 内容及题目完成度：12分（A=11~12, B=9~10, C=7~8, D=5~6, E=3~4, F=0~2）
- 文章结构：12分（A=11~12, B=9~10, C=7~8, D=5~6, E=3~4, F=0~2）
- 语言使用：26分（A=24~26, B=20~22, C=16~18, D=12~14, E=8~10, F=0~6）`,
    };
  }

  if (question.number === 51) {
    return {
      taskMax: 4,
      structureMax: 3,
      languageMax: 3,
      totalMax: 10,
      rubricText: `第51题（造句）按10分制评分：
- 内容与语境匹配：4分
- 前后衔接自然：3分
- 语法与文体准确：3分
特别要求：句末优先使用格式体（如 "합니다 / ㅂ니다 / 입니다" 等）。`,
    };
  }

  if (question.number === 52) {
    return {
      taskMax: 4,
      structureMax: 3,
      languageMax: 3,
      totalMax: 10,
      rubricText: `第52题（造句）按10分制评分：
- 内容与语境匹配：4分
- 前后衔接自然：3分
- 语法与文体准确：3分
特别要求：优先使用基本阶（书写体，如 "는다/ㄴ다" 等），并关注敬语/谦词是否得当。`,
    };
  }

  // Fallback for unexpected imported question sets.
  const taskMax = Math.max(1, Math.round(question.score * 0.3));
  const structureMax = Math.max(1, Math.round(question.score * 0.3));
  const languageMax = Math.max(1, question.score - taskMax - structureMax);
  return {
    taskMax,
    structureMax,
    languageMax,
    totalMax: question.score,
    rubricText: `本题按以下分值评分：内容${taskMax}分、结构${structureMax}分、语言${languageMax}分。`,
  };
}
