import {
  compactCardProfile,
  isCompactTemplate,
} from '../../lib/compact-assessment.mjs';
import {
  isRenderFontId,
  DEFAULT_RENDER_FONT,
} from '../../lib/render-templates.mjs';
import { compactAnswerCard } from './templates/compacto-10-v1.mjs';
import { escapeContext } from './render-contract.mjs';

// Gabarito duplo: uma folha A4 com duas metades iguais, separadas por linha de
// corte. A metade de cima é o cartão-resposta do aluno (em branco, com QR); a
// de baixo é o gabarito do professor da mesma versão, com as esferas corretas
// pintadas. Vale para os modelos compactos (A–E e C/E).

// Rótulo correto de cada questão, na ordem de impressão (1..N).
export function correctLabelsFor(questions, labels) {
  return questions.map((question, index) => {
    const correct = new Set(question.answer?.correctStableKeys ?? []);
    const position = (question.alternatives ?? []).findIndex((alternative) =>
      correct.has(alternative.stableKey),
    );
    if (position < 0)
      throw new Error(
        `Gabarito duplo: a questão ${index + 1} não tem alternativa correta.`,
      );
    const label = labels[position];
    if (!label)
      throw new Error(
        `Gabarito duplo: a alternativa da questão ${index + 1} não tem esfera no modelo.`,
      );
    return label;
  });
}

function flattenQuestions(snapshot) {
  return Array.isArray(snapshot.sections) && snapshot.sections.length
    ? snapshot.sections.flatMap((section) => section.questions ?? [])
    : (snapshot.questions ?? []);
}

function half({ kind, snapshot, profile, qrFileName, filled }) {
  const institution = escapeContext(snapshot.institution?.name || '');
  const title = escapeContext(snapshot.assessment?.title || '');
  const grade = escapeContext(snapshot.assessment?.grade || '');
  const version = escapeContext(snapshot.version?.code || '');
  const student = kind === 'student';
  const candidateName = escapeContext(snapshot.candidate?.name || '');
  const identification = student
    ? `Aluno(a): ${candidateName || '\\thinrules[n=1,width=9cm]'} \\quad Turma: \\thinrules[n=1,width=2cm]`
    : '';
  return `\\vbox to 128mm{\\vfill
\\midaligned{\\tfb ${institution}}
\\midaligned{${title}}
\\midaligned{${grade} \\quad Versão ${version} \\quad ${student ? 'Cartão-resposta do aluno' : 'Gabarito do professor'}}
\\blank[small]
${identification ? `\\midaligned{${identification}}\\blank[small]` : ''}
${compactAnswerCard(
  profile,
  qrFileName,
  student
    ? { showQr: true }
    : {
        filled,
        title: 'GABARITO DO PROFESSOR',
        instruction: 'Esferas pintadas: resposta correta de cada questão.',
        showQr: false,
      },
)}
\\vfill}`;
}

export function renderCardSheet(snapshot) {
  const template = snapshot.render?.template;
  if (!isCompactTemplate(template))
    throw new Error(
      'Gabarito duplo está disponível somente nos modelos compactos.',
    );
  const questions = flattenQuestions(snapshot);
  const profile = compactCardProfile(template, questions.length);
  const filled = correctLabelsFor(questions, profile.labels);
  const font = isRenderFontId(snapshot.render?.font)
    ? snapshot.render.font
    : DEFAULT_RENDER_FONT;
  const fontSize = Number(snapshot.render?.fontSize) || 10;
  const qrFileName = String(snapshot.version?.qrFileName || '');
  const cut = `\\dontleavehmode\\hbox to \\hsize{\\leaders\\hbox to 3mm{\\hss\\vrule width .3mm height .3pt depth 0pt\\hss}\\hfill}\\par\\blank[small]`;
  return `% Gerado automaticamente: gabarito duplo (cartão do aluno e gabarito na mesma folha).
\\mainlanguage[pt]
\\setuppapersize[A4][A4]
\\setupbodyfont[${font},${fontSize}pt]
\\setuplayout[topspace=8mm,bottomspace=8mm,backspace=12mm,width=middle,height=middle,header=0mm,headerdistance=0mm,footer=0mm,footerdistance=0mm]
\\setupalign[hyphenated,hz,tolerant]
\\starttext
${half({ kind: 'student', snapshot, profile, qrFileName, filled })}
${cut}
${half({ kind: 'answer-key', snapshot, profile, qrFileName, filled })}
\\stoptext
`;
}
