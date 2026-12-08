import { basicExamV1 } from './basicexam-v1.mjs';
import { compactCardProfile } from '../../../lib/compact-assessment.mjs';

// `filled` (opcional) é o rótulo correto de cada questão, na ordem 1..N: a
// esfera correspondente é pintada (gabarito do professor). `showQr: false`
// reserva o espaço do QR sem imprimi-lo (gabarito não é identificado por aluno).
export function compactAnswerCard(
  profile,
  qrFileName,
  {
    filled = null,
    title = 'QUADRO DE RESPOSTAS',
    instruction = null,
    showQr = true,
  } = {},
) {
  const { widthMm, heightMm, markerSizeMm } = profile;
  // A caixa do QR acompanha a altura do quadro (48 mm no modelo de 10 questões).
  const pad = 3;
  const commands = [];
  for (const x of [0, widthMm])
    for (const y of [0, heightMm]) {
      commands.push(
        `fill unitsquare scaled ${markerSizeMm}mm shifted (${x + pad - markerSizeMm / 2}mm,${y + pad - markerSizeMm / 2}mm);`,
      );
    }
  profile.columnStartsMm.forEach((start, col) => {
    commands.push(
      `label(textext("{\\switchtobodyfont[8pt]\\bf Q.}"), (${start + pad - 9}mm,${heightMm + pad - 5}mm));`,
    );
    profile.labels.forEach((label, index) => {
      commands.push(
        `label(textext("{\\switchtobodyfont[8pt]\\bf ${label}}"), (${start + pad + index * profile.columnSpacingMm}mm,${heightMm + pad - 5}mm));`,
      );
    });
    for (let row = 0; row < profile.rowsPerColumn; row++) {
      const number = col * profile.rowsPerColumn + row + 1;
      if (number > profile.questionCount) continue;
      const y =
        heightMm + pad - profile.firstRowMm - row * profile.rowSpacingMm;
      commands.push(
        `label(textext("{\\switchtobodyfont[8pt]${String(number).padStart(2, '0')}}"), (${start + pad - 9}mm,${y}mm));`,
      );
      const chosen = filled ? filled[number - 1] : null;
      profile.labels.forEach((label, index) => {
        const cx = start + pad + index * profile.columnSpacingMm;
        commands.push(
          `draw fullcircle scaled ${2 * profile.radiusMm}mm shifted (${cx}mm,${y}mm) withpen pencircle scaled .65pt;`,
        );
        if (chosen === label) {
          commands.push(
            `fill fullcircle scaled ${2 * profile.radiusMm}mm shifted (${cx}mm,${y}mm);`,
          );
          return;
        }
        const labelShade =
          profile.labels.length === 2 ? '.45white' : '.55white';
        commands.push(
          `label(textext("{\\switchtobodyfont[5pt]\\bf ${label}}"), (${start + pad + index * profile.columnSpacingMm}mm,${y}mm)) withcolor ${labelShade};`,
        );
      });
    }
  });
  const graphic = `\\startMPcode
${commands.join('\n')}
setbounds currentpicture to unitsquare xscaled ${widthMm + 2 * pad}mm yscaled ${heightMm + 2 * pad}mm;
\\stopMPcode`;
  const qr = !showQr
    ? '\\hbox to 30mm{}'
    : qrFileName
      ? `\\externalfigure[${qrFileName}][width=30mm,height=30mm]`
      : '\\framed[width=30mm,height=30mm,align=middle]{\\tfx QR gerado na aplicação}';
  const legend =
    instruction ??
    `Preencha completamente uma opção por questão. ${profile.labels.length === 2 ? 'C = certo; E = errado.' : 'Alternativas A, B, C, D e E.'}`;
  return `\\startframedtext[width=\\textwidth,offset=3mm,rulethickness=.6pt]
{\\switchtobodyfont[9pt]\\bf ${title}}\\par
{\\switchtobodyfont[8pt]${legend}}\\par
\\blank[2mm]
\\dontleavehmode\\hbox to \\hsize{\\vbox to ${heightMm + 6}mm{\\vfil${qr}\\vfil}\\hfill\\hbox{${graphic}}}
\\stopframedtext
\\blank[small]`;
}

function renderCompact(options, id) {
  const profile = compactCardProfile(id, Number(options.questionCount));
  const card =
    options.mode === 'student' && !options.previewOnly
      ? compactAnswerCard(profile, options.qrFileName)
      : '';
  return basicExamV1
    .render({
      ...options,
      answerLabels: profile.labels,
      omitAnswerSheet: true,
      headerQr: false,
      compactLayout: true,
      content: `${card}${options.mode === 'student' ? 'Registre as respostas no quadro acima.\\blank[medium]\n' : ''}${options.content}`,
    })
    .replace('layout basicexam-v1', `layout ${id}`);
}

export const compactExamV1 = Object.freeze({
  id: 'compacto-10-v1',
  render: (options) => renderCompact(options, 'compacto-10-v1'),
});
export const compactExam30V1 = Object.freeze({
  id: 'compacto-30-v1',
  render: (options) => renderCompact(options, 'compacto-30-v1'),
});
export const compactJudgmentExamV1 = Object.freeze({
  id: 'certo-errado-10-v1',
  render: (options) => renderCompact(options, 'certo-errado-10-v1'),
});
