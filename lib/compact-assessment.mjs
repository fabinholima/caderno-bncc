// Millimetres relative to the centres of the four registration marks.
// The ConTeXt drawing and the camera reader consume this same geometry.
export const COMPACT_TEMPLATE_IDS = Object.freeze([
  'compacto-10-v1',
  'compacto-30-v1',
  'compacto-50-v1',
  'certo-errado-10-v1',
]);

// Geometria por modelo. Os blocos de respostas são lidos da esquerda para a
// direita e de cima para baixo; cada bloco tem `rowsPerColumn` questões.
const PROFILES = Object.freeze({
  'compacto-10-v1': {
    maxQuestions: 10,
    labels: ['A', 'B', 'C', 'D', 'E'],
    widthMm: 112,
    heightMm: 42,
    rowsPerColumn: 5,
    columnStartsMm: [16, 72],
    columnSpacingMm: 7,
    firstRowMm: 12,
    rowSpacingMm: 6,
  },
  'compacto-30-v1': {
    maxQuestions: 30,
    labels: ['A', 'B', 'C', 'D', 'E'],
    widthMm: 118,
    heightMm: 60,
    rowsPerColumn: 10,
    columnStartsMm: [9, 48, 87],
    columnSpacingMm: 6,
    firstRowMm: 12,
    rowSpacingMm: 4.8,
  },
  // Quatro blocos de 13 linhas (52 posições, 50 usadas). Cabe com dois cartões
  // de aluno numa A4 (cada metade tem 148,5 mm de altura).
  'compacto-50-v1': {
    maxQuestions: 50,
    labels: ['A', 'B', 'C', 'D', 'E'],
    widthMm: 136,
    heightMm: 75,
    rowsPerColumn: 13,
    columnStartsMm: [9, 44, 79, 114],
    columnSpacingMm: 5,
    firstRowMm: 12,
    rowSpacingMm: 4.8,
  },
  'certo-errado-10-v1': {
    maxQuestions: 10,
    labels: ['C', 'E'],
    widthMm: 112,
    heightMm: 42,
    rowsPerColumn: 5,
    columnStartsMm: [16, 72],
    columnSpacingMm: 14,
    firstRowMm: 12,
    rowSpacingMm: 6,
  },
});

export function isCompactTemplate(template) {
  return COMPACT_TEMPLATE_IDS.includes(template);
}

export function isJudgmentTemplate(template) {
  return template === 'certo-errado-v1' || template === 'certo-errado-10-v1';
}

export function compactMaxQuestions(template) {
  return PROFILES[template]?.maxQuestions ?? 0;
}

export function compactCardProfile(template, questionCount) {
  if (!isCompactTemplate(template)) return null;
  const geometry = PROFILES[template];
  if (
    !Number.isInteger(questionCount) ||
    questionCount < 1 ||
    questionCount > geometry.maxQuestions
  )
    throw new Error(
      `O modelo compacto aceita de 1 a ${geometry.maxQuestions} questões.`,
    );
  return {
    id: template,
    questionCount,
    markerSizeMm: 2.4,
    radiusMm: 1.9,
    ...geometry,
    labels: [...geometry.labels],
    columnStartsMm: [...geometry.columnStartsMm],
  };
}
