import {
  DEFAULT_RENDER_TEMPLATE,
  renderTemplateCatalog,
} from '../../lib/render-templates.mjs';
import { basicExamV1 } from './templates/basicexam-v1.mjs';
import { simulatedExamV1 } from './templates/simulado-v1.mjs';
import { twoColumnExamV1 } from './templates/caderno-duas-colunas-v1.mjs';

import {
  compactExamV1,
  compactExam30V1,
  compactExam50V1,
  compactJudgmentExamV1,
} from './templates/compacto-10-v1.mjs';
import { judgmentExamV1 } from './templates/certo-errado-v1.mjs';

const templates = new Map([
  [compactExamV1.id, compactExamV1],
  [compactExam30V1.id, compactExam30V1],
  [compactExam50V1.id, compactExam50V1],
  [compactJudgmentExamV1.id, compactJudgmentExamV1],
  [judgmentExamV1.id, judgmentExamV1],
  [basicExamV1.id, basicExamV1],
  [simulatedExamV1.id, simulatedExamV1],
  [twoColumnExamV1.id, twoColumnExamV1],
]);

export function getRenderTemplate(id = DEFAULT_RENDER_TEMPLATE) {
  const template = templates.get(id);
  if (!template) throw new Error(`Layout de impressão não permitido: ${id}`);
  return template;
}

export function listRenderTemplates() {
  return renderTemplateCatalog.map((template) => ({ ...template }));
}
