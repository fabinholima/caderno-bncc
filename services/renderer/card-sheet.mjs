import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  compactCardProfile,
  isCompactTemplate,
} from '../../lib/compact-assessment.mjs';

// Gabarito duplo: uma folha A4 com duas metades iguais, separadas por linha de
// corte. A metade de cima é o cartão-resposta do aluno (com QR); a de baixo é o
// gabarito do professor da mesma versão, com as esferas corretas pintadas.
// Vale para os modelos compactos (A–E e C/E).
//
// Não usa ConTeXt: o desenho é feito diretamente em PDF (pdf-lib). A geometria
// das marcas e das esferas vem de lib/compact-assessment.mjs, a mesma que o
// leitor OMR usa, então a folha do professor e o cartão do aluno são lidos
// nas mesmas posições.

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 12;
const FRAME_W = 186;
const QR_MM = 30;
const HALF_TOP = [6, 155];
const CUT_Y = 148.5;
const MARK_MM = 2.4;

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

// Fonte padrão (WinAnsi): troca o que ela não representa, sem interromper a folha.
function printable(value) {
  return String(value ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF–—]/g, '?');
}

// Plano de desenho de uma metade, em milímetros da página (origem no canto
// superior esquerdo). Cada primitiva é independente do PDF, para os testes.
function halfPlan({ kind, snapshot, profile, top, filled }) {
  const student = kind === 'student';
  const graphicH = profile.heightMm + 2 * 3;
  const frameTop = top + 34;
  const frameH = 19 + graphicH;
  const graphicLeft = MARGIN_X + 4 + QR_MM + 8;
  const graphicTop = frameTop + 15;
  // Coordenadas locais do cartão: origem na base da caixa gráfica (com a
  // margem de 3 mm), y para cima, como no desenho original.
  const at = (lx, ly) => ({
    x: graphicLeft + lx,
    y: graphicTop + graphicH - ly,
  });
  const plan = { texts: [], lines: [], rects: [], circles: [], qr: null };

  plan.texts.push(
    {
      x: PAGE_W / 2,
      y: top + 8,
      size: 12,
      bold: true,
      align: 'center',
      text: printable(snapshot.institution?.name),
    },
    {
      x: PAGE_W / 2,
      y: top + 14,
      size: 10,
      align: 'center',
      text: printable(snapshot.assessment?.title),
    },
    {
      x: PAGE_W / 2,
      y: top + 20,
      size: 9,
      align: 'center',
      text: printable(
        `${snapshot.assessment?.grade || ''}   Versão ${snapshot.version?.code || ''}   ${student ? 'Cartão-resposta do aluno' : 'Gabarito do professor'}`,
      ),
    },
  );
  if (student) {
    const name = printable(snapshot.candidate?.name);
    plan.texts.push({
      x: MARGIN_X,
      y: top + 28,
      size: 9,
      text: `Aluno(a): ${name}`,
    });
    plan.lines.push(
      { x1: 120, y1: top + 28.6, x2: 140, y2: top + 28.6 }, // Turma (campo em branco)
    );
    plan.texts.push({ x: 109, y: top + 28, size: 9, text: 'Turma:' });
  }

  plan.rects.push({
    x: MARGIN_X,
    y: frameTop,
    w: FRAME_W,
    h: frameH,
    border: 0.6,
  });
  plan.texts.push(
    {
      x: MARGIN_X + 4,
      y: frameTop + 6,
      size: 9,
      bold: true,
      text: student ? 'QUADRO DE RESPOSTAS' : 'GABARITO DO PROFESSOR',
    },
    {
      x: MARGIN_X + 4,
      y: frameTop + 11,
      size: 8,
      text: student
        ? `Preencha completamente uma opção por questão. ${profile.labels.length === 2 ? 'C = certo; E = errado.' : 'Alternativas A, B, C, D e E.'}`
        : 'Esferas pintadas: resposta correta de cada questão.',
    },
  );

  // Marcas de registro nos quatro cantos da área das respostas.
  for (const lx of [3, 3 + profile.widthMm])
    for (const ly of [3, 3 + profile.heightMm]) {
      const c = at(lx, ly);
      plan.rects.push({
        x: c.x - MARK_MM / 2,
        y: c.y - MARK_MM / 2,
        w: MARK_MM,
        h: MARK_MM,
        fill: true,
      });
    }

  // Cabeçalho das colunas e números/esferas, como no desenho do cartão.
  profile.columnStartsMm.forEach((start) => {
    const q = at(start + 3 - 9, profile.heightMm + 3 - 5);
    plan.texts.push({
      x: q.x,
      y: q.y,
      size: 7,
      text: 'Q.',
      bold: true,
      center: true,
    });
    profile.labels.forEach((label, index) => {
      const p = at(
        start + 3 + index * profile.columnSpacingMm,
        profile.heightMm + 3 - 5,
      );
      plan.texts.push({
        x: p.x,
        y: p.y,
        size: 7,
        text: label,
        bold: true,
        center: true,
      });
    });
    for (let row = 0; row < profile.rowsPerColumn; row++) {
      const number =
        profile.columnStartsMm.indexOf(start) * profile.rowsPerColumn + row + 1;
      if (number > profile.questionCount) continue;
      const ly =
        profile.heightMm + 3 - profile.firstRowMm - row * profile.rowSpacingMm;
      const numberAt = at(start + 3 - 9, ly);
      plan.texts.push({
        x: numberAt.x,
        y: numberAt.y,
        size: 7,
        text: String(number).padStart(2, '0'),
        center: true,
      });
      profile.labels.forEach((label, index) => {
        const c = at(start + 3 + index * profile.columnSpacingMm, ly);
        const chosen = filled && filled[number - 1] === label;
        plan.circles.push({
          x: c.x,
          y: c.y,
          r: profile.radiusMm,
          filled: chosen,
          letter: chosen ? null : label,
        });
      });
    }
  });

  // O QR só existe na metade do aluno; a do gabarito fica sem identificação.
  if (student) plan.qr = { x: MARGIN_X + 4, y: graphicTop, size: QR_MM };
  return plan;
}

// Dois cartões de alunos na mesma folha (um em cima, outro embaixo), cada um
// com o próprio nome e QR. Os dois snapshots devem ser da mesma versão.
// `second` pode ser null: a última folha de uma turma ímpar leva um cartão só.
export function studentPairPlan(first, second = null) {
  const template = first.render?.template;
  if (
    !isCompactTemplate(template) ||
    (second && second.render?.template !== template)
  )
    throw new Error('Os dois cartões precisam ser do mesmo modelo compacto.');
  const questions = flattenQuestions(first);
  const profile = compactCardProfile(template, questions.length);
  const halves = [
    halfPlan({
      kind: 'student',
      snapshot: first,
      profile,
      top: HALF_TOP[0],
      filled: null,
    }),
  ];
  if (second)
    halves.push(
      halfPlan({
        kind: 'student',
        snapshot: second,
        profile,
        top: HALF_TOP[1],
        filled: null,
      }),
    );
  return {
    widthMm: PAGE_W,
    heightMm: PAGE_H,
    cut: { y: CUT_Y, x1: 6, x2: PAGE_W - 6 },
    halves,
    questionCount: questions.length,
  };
}

export function cardSheetPlan(snapshot) {
  const template = snapshot.render?.template;
  if (!isCompactTemplate(template))
    throw new Error(
      'Gabarito duplo está disponível somente nos modelos compactos.',
    );
  const questions = flattenQuestions(snapshot);
  const profile = compactCardProfile(template, questions.length);
  const filled = correctLabelsFor(questions, profile.labels);
  const halves = [
    halfPlan({
      kind: 'student',
      snapshot,
      profile: { ...profile, questionCount: questions.length },
      top: HALF_TOP[0],
      filled: null,
    }),
    halfPlan({
      kind: 'answer-key',
      snapshot,
      profile: { ...profile, questionCount: questions.length },
      top: HALF_TOP[1],
      filled,
    }),
  ];
  return {
    widthMm: PAGE_W,
    heightMm: PAGE_H,
    cut: { y: CUT_Y, x1: 6, x2: PAGE_W - 6 },
    halves,
    questionCount: questions.length,
  };
}

const mmToPt = (mm) => (mm * 72) / 25.4;

// Desenha o plano em uma página A4 (PDF). `qrPng` são os bytes do QR da
// aplicação (ou null, caso a versão não tenha QR); sem ele, a caixa fica vazia.
export async function renderCardSheetPdf(snapshot, { qrPng = null } = {}) {
  return drawSheet(cardSheetPlan(snapshot), [qrPng]);
}

// Folha de alunos: `qrPngs` tem um QR por cartão desenhado, de cima para baixo.
export async function renderStudentPairPdf(
  first,
  second = null,
  { qrPngs = [null, null] } = {},
) {
  return drawSheet(studentPairPlan(first, second), qrPngs);
}

async function drawSheet(plan, qrPngs) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([mmToPt(PAGE_W), mmToPt(PAGE_H)]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const y = (mm) => mmToPt(PAGE_H - mm); // mm de cima para baixo → pontos
  const x = (mm) => mmToPt(mm);
  const black = rgb(0, 0, 0);

  // Texto em milímetros; `center` centraliza no ponto x, `bold` usa a fonte negrito.
  const text = (t) => {
    const font = t.bold ? bold : regular;
    const width = font.widthOfTextAtSize(t.text, t.size);
    // Largura em pontos convertida para milímetros (1 mm = 72/25.4 pt).
    const left =
      t.center || t.align === 'center' ? t.x - (width / 2) * (25.4 / 72) : t.x;
    page.drawText(t.text, {
      x: mmToPt(left),
      y: y(t.y) - t.size * 0.35,
      size: t.size,
      font,
      color: black,
    });
  };

  // Cabeçalho e textos de cada metade.
  for (const half of plan.halves) {
    for (const t of half.texts) text(t);
    for (const line of half.lines)
      page.drawLine({
        start: { x: x(line.x1), y: y(line.y1) },
        end: { x: x(line.x2), y: y(line.y2) },
        thickness: 0.4,
        color: black,
      });
    for (const r of half.rects) {
      if (r.fill)
        page.drawRectangle({
          x: x(r.x),
          y: y(r.y + r.h),
          width: x(r.w),
          height: x(r.h),
          color: black,
        });
      else
        page.drawRectangle({
          x: x(r.x),
          y: y(r.y + r.h),
          width: x(r.w),
          height: x(r.h),
          borderColor: black,
          borderWidth: r.border ?? 0.6,
        });
    }
    for (const c of half.circles) {
      const center = { x: x(c.x), y: y(c.y) };
      if (c.filled)
        page.drawCircle({
          x: center.x,
          y: center.y,
          size: x(c.r),
          color: black,
        });
      else {
        page.drawCircle({
          x: center.x,
          y: center.y,
          size: x(c.r),
          borderColor: black,
          borderWidth: 0.6,
        });
        if (c.letter) {
          const w = regular.widthOfTextAtSize(c.letter, 5);
          page.drawText(c.letter, {
            x: center.x - w / 2,
            y: center.y - 1.7,
            size: 5,
            font: regular,
            color: black,
          });
        }
      }
    }
  }

  // Linha de corte tracejada entre as duas metades.
  page.drawLine({
    start: { x: x(plan.cut.x1), y: y(plan.cut.y) },
    end: { x: x(plan.cut.x2), y: y(plan.cut.y) },
    thickness: 0.4,
    color: black,
    dashArray: [3, 2],
  });

  // Um QR por metade de aluno, na ordem das metades.
  const withQr = plan.halves.filter((half) => half.qr);
  for (const [index, half] of withQr.entries()) {
    const png = qrPngs[index];
    if (!png) continue;
    const image = await pdf.embedPng(png);
    const qr = half.qr;
    page.drawImage(image, {
      x: x(qr.x),
      y: y(qr.y + qr.size),
      width: x(qr.size),
      height: x(qr.size),
    });
  }

  return pdf.save();
}
