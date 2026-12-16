import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  compactCardProfile,
  isCompactTemplate,
} from '../../lib/compact-assessment.mjs';

// Gabarito duplo: uma folha A4 com dois cartões-resposta de alunos, um em cima e
// outro embaixo, separados por linha de corte. Cada cartão segue o layout do
// exemplo: cabeçalho da instituição, título, nome do aluno em destaque, turma e
// número, QR à direita, marcas nos cantos e rodapé. Vale para os modelos
// compactos (A–E e C/E).
//
// Não usa ConTeXt: o desenho é feito diretamente em PDF (pdf-lib). A grade de
// esferas e as marcas internas vêm de lib/compact-assessment.mjs, a mesma que o
// leitor OMR usa, então os cartões são lidos nas mesmas posições relativas.

const PAGE_W = 210;
const PAGE_H = 297;
const QR_MM = 22;
const QR_X = 156;
const TEXT_X = 29;
const GRID_LEFT = 54;
const HALF_TOP = [14, 156];
const CUT_Y = 145;
const CUT_X1 = 15;
const CUT_X2 = 195;
const CORNER_MM = 7;
const CORNER_LEFT_X = 19;
const CORNER_RIGHT_X = 184;
const CORNER_BOTTOM_OFFSET = 113;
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

// Plano de desenho de um cartão, em milímetros da página (origem no canto
// superior esquerdo). `top` é a posição do cartão na folha.
function halfPlan({ snapshot, profile, top }) {
  const graphicH = profile.heightMm + 2 * 3;
  const graphicTop = top + 49;
  // Coordenadas locais da grade: origem na base da caixa gráfica (com a
  // margem de 3 mm), y para cima, como no desenho original.
  const at = (lx, ly) => ({
    x: GRID_LEFT + lx,
    y: graphicTop + graphicH - ly,
  });
  const plan = { texts: [], lines: [], rects: [], circles: [], qr: null };

  const name = printable(snapshot.candidate?.name).toUpperCase();
  const className =
    snapshot.assessment?.header?.className || snapshot.assessment?.grade || '';
  const number = snapshot.candidate?.number ?? '';

  // Cabeçalho, nome e dados do aluno, à esquerda do QR.
  plan.texts.push(
    {
      x: TEXT_X,
      y: top + 2.5,
      size: 7,
      bold: true,
      text: printable(
        `CARTÃO-RESPOSTA · ${snapshot.institution?.name ?? ''}`,
      ).toUpperCase(),
    },
    {
      x: TEXT_X,
      y: top + 8,
      size: 11,
      bold: true,
      text: printable(snapshot.assessment?.title),
    },
    { x: TEXT_X, y: top + 13.5, size: 13, bold: true, text: name },
    {
      x: TEXT_X,
      y: top + 18.5,
      size: 9,
      text: printable(`${className} · Nº ${number}`),
    },
    {
      x: TEXT_X,
      y: top + 24,
      size: 6.5,
      text: 'Pinte totalmente uma bolinha por questão, com caneta preta ou azul-escura.',
    },
    { x: TEXT_X, y: top + 28, size: 6, text: 'Certo:' },
    { x: 41, y: top + 28, size: 6, text: 'Errado:' },
    {
      x: 63,
      y: top + 28,
      size: 6,
      text: 'Não rasure, não dobre e não cubra os quadrados pretos.',
    },
  );

  // Legenda: esfera cheia (certo), esfera com X e esfera com barra (errado).
  const legendY = top + 27.6;
  plan.circles.push(
    { x: 38, y: legendY, r: 1.2, filled: true, letter: null },
    { x: 52.5, y: legendY, r: 1.2, filled: false, letter: null },
    { x: 56.5, y: legendY, r: 1.2, filled: false, letter: null },
  );
  plan.lines.push(
    { x1: 51.6, y1: legendY - 0.8, x2: 53.4, y2: legendY + 0.8 },
    { x1: 53.4, y1: legendY - 0.8, x2: 51.6, y2: legendY + 0.8 },
    { x1: 55.6, y1: legendY + 0.9, x2: 57.4, y2: legendY - 0.9 },
  );

  // Marcas pretas nos cantos do cartão (fora da grade).
  for (const x of [CORNER_LEFT_X, CORNER_RIGHT_X])
    for (const dy of [0, CORNER_BOTTOM_OFFSET])
      plan.rects.push({
        x,
        y: top + dy,
        w: CORNER_MM,
        h: CORNER_MM,
        fill: true,
      });

  plan.texts.push({
    x: PAGE_W / 2,
    y: top + 118,
    size: 5,
    align: 'center',
    text: 'SIGA Clarinda · correção automática pela câmera · não escreva fora dos campos',
  });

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
        plan.circles.push({
          x: c.x,
          y: c.y,
          r: profile.radiusMm,
          filled: false,
          letter: label,
        });
      });
    }
  });

  // QR à direita, no topo do cartão, como no exemplo.
  plan.qr = { x: QR_X, y: top + 1, size: QR_MM };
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
  const halves = [halfPlan({ snapshot: first, profile, top: HALF_TOP[0] })];
  if (second)
    halves.push(halfPlan({ snapshot: second, profile, top: HALF_TOP[1] }));
  return {
    widthMm: PAGE_W,
    heightMm: PAGE_H,
    cut: { y: CUT_Y, x1: CUT_X1, x2: CUT_X2 },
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
  const profile = {
    ...compactCardProfile(template, questions.length),
    questionCount: questions.length,
  };
  const halves = HALF_TOP.map((top) => halfPlan({ snapshot, profile, top }));
  return {
    widthMm: PAGE_W,
    heightMm: PAGE_H,
    cut: { y: CUT_Y, x1: CUT_X1, x2: CUT_X2 },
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
