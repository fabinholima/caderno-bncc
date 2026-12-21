import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderAssessment } from './render-contract.mjs';

test('converte o contrato imutável para t-basicexam e escapa conteúdo', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.assessment.title = 'Prova 100% segura & versionada';
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\usemodule\[basicexam\]\[mode=student\]/);
  assert.match(tex, /\\mainlanguage\[pt\]/);
  assert.match(tex, /\\setupalign\[hyphenated,hz,hanging,tolerant,stretch\]/);
  assert.match(tex, /layout basicexam-v1/);
  assert.match(tex, /Prova 100\\% segura \\& versionada/);
  assert.match(tex, /\\startcitem\[\*\] 30 \\stopcitem/);
  assert.match(tex, /\\stoptext/);
  assert.match(tex, /\\setupbodyfont\[plex,11pt\]/);
  assert.match(
    tex,
    /\\setuppagenumbering\[location=\{footer,right\},style=\\tfx\]/,
  );
});

test('renderiza Note e adote opcional após o enunciado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'adoteNote',
    text: 'Considere o gás ideal. CO\\low{2}, V\\low{vin}. \\par R = 0,08.',
  });
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\startframedtext\[frame=on/);
  assert.match(tex, /\\bf Note e adote:/);
  assert.match(tex, /Considere o gás ideal\./);
  assert.ok(tex.includes('CO\\low{2}, V\\low{vin}. \\par R = 0,08.'));
  snapshot.questions[0].statement.at(-1).text = '\\input arquivo';
  assert.throws(() => renderAssessment(snapshot), /não permitido/);
});

test('renderiza cartão OMR com marcas de alinhamento e cinco círculos', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.version.qrPayload =
    'CBS1:c07a8f8f-7d5e-4b34-9cc0-2d7dc36eee95:759d74e761c57f8cf0d0';
  snapshot.version.qrFileName = 'qr.png';
  snapshot.candidate = { name: 'Aluno Demonstração', number: 1 };
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\blackrule\[width=8mm,height=8mm\]/);
  assert.match(tex, /\\bf ITEM/);
  assert.match(tex, /\\bf RESPOSTA/);
  assert.match(tex, /\\bf A/);
  assert.match(tex, /\\bf E/);
  assert.match(tex, /label\(textext\("\{\\switchtobodyfont\[7pt\]01\}"\)/);
  assert.equal(
    (tex.match(/draw fullcircle scaled 4\.6mm shifted/g) || []).length,
    5,
  );
  assert.match(tex, /\\bold\{CARTÃO-RESPOSTA\}/);
  // Nome impresso a partir da turma; o único campo para preencher é a assinatura.
  assert.match(tex, /\{\\tfx\\bold\{\\WORD\{Aluno Demonstração\}\}\}/);
  const card = tex.slice(tex.indexOf('CARTÃO-RESPOSTA'));
  assert.equal((card.match(/\\bold\{Assinatura:\}/g) || []).length, 1);
  assert.doesNotMatch(card, /Aluno\(a\)/);
  assert.doesNotMatch(card, /Nome completo|\\NC Escola:/);
  assert.doesNotMatch(tex, /Nome completo do aluno/);
  assert.doesNotMatch(tex, /AnswerCardNameGrid/);
  assert.match(tex, /\\externalfigure\[qr\.png\]/);
  assert.equal(
    (tex.match(/\\startframedtext\[width=\\textwidth/g) || []).length,
    0,
  );
});

test('mantém o cartão clássico e os círculos mesmo sem QR associado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\bold\{CARTÃO-RESPOSTA\}/);
  assert.equal(
    (tex.match(/draw fullcircle scaled 4\.6mm shifted/g) || []).length,
    5,
  );
  assert.match(tex, /Aluno\(a\):/);
  assert.match(tex, /label\(textext\("\{\\switchtobodyfont\[7pt\]01\}"\)/);
  assert.doesNotMatch(tex, /\\externalfigure\[undefined\]/);
  snapshot.render.previewOnly = true;
  assert.doesNotMatch(renderAssessment(snapshot), /CARTÃO-RESPOSTA/);
});

test('mantém círculos alinhados no cartão do Simulado sem QR associado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.template = 'simulado-v1';
  snapshot.questions = Array.from({ length: 19 }, (_, index) => ({
    ...snapshot.questions[0],
    number: index + 1,
  }));
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\bold\{CARTÃO-RESPOSTA\}/);
  assert.match(tex, /label\(textext\("\{\\switchtobodyfont\[7pt\]\\bf A\}"\)/);
  assert.equal(
    (tex.match(/draw fullcircle scaled 4\.6mm shifted/g) || []).length,
    95,
  );
  assert.match(tex, /label\(textext\("\{\\switchtobodyfont\[7pt\]01\}"\)/);
  assert.match(tex, /label\(textext\("\{\\switchtobodyfont\[7pt\]19\}"\)/);
  assert.equal(
    (tex.match(/setbounds currentpicture to unitsquare xscaled 41\.4mm/g) || [])
      .length,
    1,
  );
  assert.match(
    tex,
    /setbounds currentpicture to unitsquare xscaled 41\.4mm yscaled 115\.6mm/,
  );
});

test('organiza o simulado com logotipo à esquerda, QR à direita e cartão simplificado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.template = 'simulado-v1';
  snapshot.institution.logoFileName = 'institution-logo.png';
  snapshot.version.qrPayload =
    'CBS1:c07a8f8f-7d5e-4b34-9cc0-2d7dc36eee95:759d74e761c57f8cf0d0';
  snapshot.version.qrFileName = 'assessment-qr.png';
  snapshot.sections = [
    {
      title: 'Química',
      subject: 'Química',
      columns: 2,
      startOnNewPage: false,
      questions: snapshot.questions,
    },
  ];
  const tex = renderAssessment(snapshot);
  // Brasão escalado pela altura da caixa e limitado a 2,6 cm de largura.
  assert.match(
    tex,
    /lg := externalfigure "institution-logo\.png"; numeric ls,lh,lw;/,
  );
  assert.match(tex, /lw := 2\.6cm/);
  assert.match(tex, /q := externalfigure "assessment-qr\.png" scaled 0\.65/);
  assert.match(tex, /draw q shifted \(15\.0cm,1\.35cm\)/);
  assert.match(tex, /H := 2\.8cm/);
  assert.doesNotMatch(tex, /H := 3\.2cm/);
  assert.match(tex, /DISCIPLINA: etex,[\s\S]*?Química etex/);
  assert.match(
    tex,
    /\\startmixedcolumns\[n=2,balance=yes,distance=8mm,separator=rule,rulethickness=\.5pt,rulecolor=simuladocolumnrule\]/,
  );
  assert.match(tex, /\\definecolor\[simuladocolumnrule\]\[s=\.65\]/);
  assert.match(
    tex,
    /\\setuppagenumbering\[location=\{footer,right\},style=\\tfx\]/,
  );
  assert.match(tex, /\\bold\{Assinatura:\}/);
  assert.match(tex, /Cartão sem aluno vinculado/);
  assert.doesNotMatch(tex, /Nº\/Matrícula:/);
  assert.doesNotMatch(tex, /Data de nascimento:/);
});

test('renderiza o Modelo 3 em duas colunas com folha de respostas OMR', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.template = 'caderno-duas-colunas-v1';
  snapshot.institution.logoFileName = 'institution-logo.png';
  snapshot.version.qrPayload =
    'CBS1:c07a8f8f-7d5e-4b34-9cc0-2d7dc36eee95:759d74e761c57f8cf0d0';
  snapshot.version.qrFileName = 'assessment-qr.png';
  snapshot.candidate = { name: 'Estudante Modelo', number: '17' };
  snapshot.sections = [
    {
      title: 'Matemática',
      subject: 'Matemática',
      columns: 2,
      startOnNewPage: false,
      questions: snapshot.questions,
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /Gerado automaticamente pelo Modelo 3/);
  assert.match(
    tex,
    /\\startmixedcolumns\[n=2,balance=yes,distance=8mm,separator=rule,rulethickness=\.5pt,rulecolor=modelthreerule\]/,
  );
  assert.match(tex, /\\bold\{FOLHA DE RESPOSTAS\}/);
  assert.match(tex, /\\tfx\\bold\{\\WORD\{Estudante Modelo\}\}/);
  assert.match(tex, /\\bold\{Assinatura:\}/);
  assert.match(tex, /Versão A/);
  assert.doesNotMatch(tex, /\\NC Escola:/);
  assert.match(tex, /\\externalfigure\[assessment-qr\.png\]/);
  assert.match(tex, /\\blackrule\[width=7mm,height=7mm\]/);
  assert.match(tex, /\\bf ITEM/);
  assert.match(tex, /\\bf RESPOSTA/);
  assert.match(tex, /\\definecolor\[modelthreerule\]\[s=\.62\]/);
});

test('aplica somente família e tamanho de fonte permitidos', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.font = 'libertinus';
  snapshot.render.fontSize = 16;
  assert.match(
    renderAssessment(snapshot),
    /\\setupbodyfont\[libertinus,16pt\]/,
  );
  snapshot.render.font = 'times';
  assert.throws(() => renderAssessment(snapshot), /Fonte de renderização/);
  snapshot.render.font = 'plex';
  snapshot.render.fontSize = 9;
  assert.throws(() => renderAssessment(snapshot), /entre 10 e 16 pt/);
});

test('rejeita layout que não esteja no registro', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.template = '/tmp/modelo.tex';
  assert.throws(() => renderAssessment(snapshot), /não permitido/);
});

test('renderiza MetaPost e questão discursiva sem lista de alternativas', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'metapost',
    code: 'draw fullcircle scaled 2cm;',
  });
  snapshot.questions[0].type = 'essay';
  snapshot.questions[0].alternatives = [];
  snapshot.questions[0].answer.explanation = [
    { type: 'paragraph', text: 'Resposta esperada.' },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\startMPcode\ndraw fullcircle scaled 2cm;\n\\stopMPcode/);
  assert.doesNotMatch(tex, /\\startchoice/);
  assert.match(tex, /\\blank\[4\*big\]/);
});

test('preserva rótulos btex e etex e rejeita escapes TeX codificados', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'metapost',
    code: 'label.ulft(btex $B$ etex, origin);',
  });
  assert.match(
    renderAssessment(snapshot),
    /label.ulft\(btex \$B\$ etex, origin\);/,
  );
  snapshot.questions[0].statement.at(-1).code =
    'label(btex ^^5cinput arquivo etex, origin);';
  assert.throws(
    () => renderAssessment(snapshot),
    /MetaPost inválido|notação \^\^ do TeX/,
  );
});
test('rejeita MetaPost com execução de script', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'metapost',
    code: 'runscript "externo";',
  });
  assert.throws(() => renderAssessment(snapshot), /MetaPost inválido/);
});

test('renderiza fórmulas matemáticas e equações químicas estruturadas', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push(
    { type: 'math', tex: '\\frac{n}{V}' },
    { type: 'chemical', formula: '2H_2 + O_2 -> 2H_2O' },
  );
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\startformula\n\\frac\{n\}\{V\}\n\\stopformula/);
  assert.match(tex, /\\chemical\{2H_2\}/);
  assert.match(tex, /\\chemical\{GIVES\}/);
});

test('renderiza conteúdo científico inline e condições de reação', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    { type: 'paragraph', text: 'Na reação' },
    {
      type: 'chemical',
      formula: 'N_2 + 3H_2 <=> 2NH_3',
      display: true,
      conditionAbove: '450 °C',
      conditionBelow: 'Fe',
    },
    { type: 'paragraph', text: 'e na concentração' },
    { type: 'math', tex: '\\frac{n}{V}', display: false },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\chemical\{EQUILIBRIUM\}\{450 °C\}\{Fe\}/);
  assert.match(
    tex,
    /e na concentração \\allowbreak\{\}\\mathematics\{\\frac\{n\}\{V\}\}/,
  );
});

test('preserva matemática romana e negrito seguro no texto importado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'Considere \\m{\\rm E^o_{Zn/Zn^{2+}}} no estado \\bold{padrão}.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\m\{\\rm E\^o_\{Zn\/Zn\^\{2\+\}\}\}/);
  assert.match(tex, /\\bold\{padrão\}/);
});

test('normaliza a grafia portuguesa alfa para o comando nativo do ConTeXt', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: String.raw`Partículas alfa (\m{\alfa}) e beta.`,
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\m\{\\alpha\}/);
  assert.doesNotMatch(tex, /\\alfa\b/);
  assert.doesNotMatch(tex, /\\(?:directlua|ctxlua|startluacode)/);
});

test('renderiza estrutura orgânica por preset seguro', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'chemicalStructure',
    preset: 'benzene',
    caption: 'Benzeno',
  });
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\chemical\[SIX,SB246,DB135\]/);
  assert.match(tex, /\\midaligned\{Benzeno\}/);
});

test('incorpora estrutura SMILES aprovada como arquivo vetorial', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'chemicalStructure',
    smiles: 'CCO',
    approved: true,
    fileName: 'chemical-structure-1.pdf',
    caption: 'Etanol',
  });
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\externalfigure\[chemical-structure-1\.pdf\]/);
  assert.match(tex, /\\midaligned\{Etanol\}/);
});

test('organiza disciplinas em seções com uma ou duas colunas', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.sections = [
    {
      title: 'Matemática',
      subject: 'Matemática',
      columns: 2,
      startOnNewPage: false,
      questions: snapshot.questions,
    },
    {
      title: 'Química',
      subject: 'Química',
      columns: 1,
      startOnNewPage: true,
      questions: snapshot.questions,
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\subject\{Matemática\}/);
  assert.match(
    tex,
    /\\startmixedcolumns\[n=2,balance=yes,distance=10mm,separator=rule,rulethickness=\.5pt,rulecolor=middlegray\]/,
  );
  assert.match(tex, /\\stopmixedcolumns/);
  assert.match(tex, /\\page\n\\subject\{Química\}/);
});

test('interrompe e retoma duas colunas para questão em largura total nos três layouts', async () => {
  const base = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const questions = [1, 2, 3].map((number) => ({
    ...base.questions[0],
    id: `snapshot-${number}`,
    number,
    fullWidth: number === 2,
  }));
  base.questions = questions;
  base.sections = [
    {
      title: 'Geografia',
      subject: 'Geografia',
      columns: 2,
      startOnNewPage: false,
      questions,
    },
  ];
  for (const template of [
    'basicexam-v1',
    'simulado-v1',
    'caderno-duas-colunas-v1',
  ]) {
    base.render.template = template;
    const tex = renderAssessment(base);
    assert.equal(tex.match(/\\startmixedcolumns\[/g)?.length, 2);
    assert.match(
      tex,
      /\\stopmixedcolumns\n\\blank\[medium\]\n\\startquestion\[point=1,showanswer=false\][\s\S]*?\\stopquestion\n\\blank\[medium\]\n\\startmixedcolumns/,
    );
  }
});

test('respeita uma coluna no Modelo 3 e limita figuras à largura da coluna ativa', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const image = { type: 'image', fileName: 'question-image-1.png' };
  snapshot.render.template = 'caderno-duas-colunas-v1';
  snapshot.questions[0].statement.push(image);
  snapshot.sections = [
    {
      title: 'Matemática',
      subject: 'Matemática',
      columns: 1,
      questions: snapshot.questions,
    },
  ];
  const single = renderAssessment(snapshot);
  assert.doesNotMatch(single, /\\startmixedcolumns/);
  assert.match(
    single,
    /\\externalfigure\[question-image-1\.png\]\[maxwidth=\.88\\hsize/,
  );
  snapshot.sections[0].columns = 2;
  const double = renderAssessment(snapshot);
  assert.match(double, /\\startmixedcolumns/);
  assert.match(
    double,
    /\\externalfigure\[question-image-1\.png\]\[maxwidth=\.88\\hsize/,
  );
});

test('gera gabarito limpo com a letra correta e sem marcações internas', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.mode = 'answer-key';
  const tex = renderAssessment(snapshot);
  assert.match(tex, /Gabarito - Avaliação bimestral/);
  assert.match(tex, /\\NC 1 \\NC Matemática \\NC B \\NC\\NR/);
  assert.match(tex, /Comentários e critérios de correção/);
  assert.doesNotMatch(tex, /showanswer=true/);
  assert.doesNotMatch(tex, /\\startcitem/);
});

test('renderiza os dados e o logotipo do cabeçalho institucional', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.assessment.header = {
    institutionName: 'Escola Modelo',
    teacherName: 'Prof. Ana & Silva',
    className: '7º A',
    term: '2º bimestre',
    date: '15/09/2026',
  };
  snapshot.institution.name = snapshot.assessment.header.institutionName;
  snapshot.institution.logoFileName = 'institution-logo.png';
  snapshot.version.qrFileName = 'assessment-qr.png';
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /\\externalfigure\[institution-logo\.png\]\[width=22mm,height=14mm,factor=fit\]/,
  );
  assert.match(tex, /\\framed\[width=\\textwidth,frame=on/);
  assert.match(tex, /Prof\. Ana \\& Silva/);
  assert.match(tex, /7º A/);
  assert.match(tex, /2º bimestre/);
  assert.match(tex, /15\/09\/2026/);
  assert.match(tex, /\\bold\{Aluno\(a\):\}/);
  assert.match(tex, /Professor\(a\): Prof\. Ana/);
  assert.match(
    tex,
    /\\externalfigure\[assessment-qr\.png\]\[width=15mm,height=15mm\]/,
  );
  assert.doesNotMatch(tex, /AVALIAÇÃO BIMESTRAL/);
  assert.match(tex, /\\setuppapersize\[A4\]/);
  assert.match(tex, /header=\.1cm/);
});

test('renderiza imagem materializada no enunciado com limite de página', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement.push({
    type: 'image',
    fileName: 'question-image-1.png',
    alt: 'Gráfico da questão',
    caption: 'Figura 1 — Transformação química',
  });
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /\\externalfigure\[question-image-1\.png\]\[maxwidth=\.88\\hsize,maxheight=\.32\\textheight\]/,
  );
  assert.match(tex, /Figura 1 — Transformação química/);
});

test('renderiza lista romana e equação destacada como ambientes ConTeXt', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    { type: 'paragraph', text: 'Considere as afirmações:' },
    {
      type: 'romanList',
      items: [
        'Primeira afirmação com \\chemical{H_{2}O}.',
        'Segunda afirmação.',
      ],
    },
    {
      type: 'math',
      tex: '2\\,\\mathrm{HI}(g) \\rightarrow \\mathrm{H}_2(g) + \\mathrm{I}_2(g)',
      display: true,
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\startitemize\[I,packed\]/);
  assert.match(
    tex,
    /\\item Primeira afirmação com \\allowbreak\{\}\\chemical\{H_\{2\}O\}\./,
  );
  assert.match(tex, /\\stopitemize/);
  assert.match(tex, /\\startformula/);
  assert.match(tex, /2\\,\\mathrm\{HI\}/);
  assert.match(tex, /\\stopformula/);
});

test('aceita sen e tg com \\operatorname e define a grafia brasileira em todos os layouts', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'math',
      tex: '\\operatorname{sen} x + \\operatorname{tg}(2x) = \\sen^2 x + \\tg x',
    },
    {
      type: 'contextFormula',
      code: '\\frac{\\operatorname{sen} x}{\\cos x} = \\tan x',
    },
  ];
  for (const template of [
    'basicexam-v1',
    'simulado-v1',
    'caderno-duas-colunas-v1',
  ]) {
    const tex = renderAssessment({
      ...snapshot,
      render: { ...snapshot.render, template },
    });
    assert.match(tex, /\\operatorname\{sen\} x \+ \\operatorname\{tg\}\(2x\)/);
    assert.match(tex, /\\setupmathlabeltext\[pt\]\[tan=tg,/);
    assert.match(tex, /\\definemathfunction\[sen\]/);
    assert.match(tex, /\\definemathfunction\[tg\]/);
    assert.match(
      tex,
      /\\protected\\def\\operatorname#1#\{\\CadernoOperatorName\}/,
    );
    assert.ok(
      tex.indexOf('\\definemathfunction[sen]') < tex.indexOf('\\starttext'),
    );
  }
});

test('renderiza equação termoquímica com chemical e módulo units', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'thermochemicalEquation',
      equation: '2HI(g) -> H_2(g) + I_2(g)',
      temperature: '25 degrees celsius',
      enthalpy: '-51,9 kilo joule',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\usemodule\[units\]/);
  assert.match(tex, /\\def\\lqd\{\\m\{\\char"1D4C1\}\}/);
  assert.match(
    tex,
    /\\def\\halfr\{\\frac\[vfactor=500, method=horizontal\]\{1\}\{2\}\}/,
  );
  assert.doesNotMatch(tex, /\\def\\halfr\{\\utfchar/);
  assert.match(tex, /\\setupunittext\[liter=L\]/);
  assert.match(tex, /\\setupformulas\[align=flushleft\]/);
  assert.match(
    tex,
    /\\define\[1\]\\HabilidadeBNCC\{\{\\switchtobodyfont\[cursor\]#1\}\}/,
  );
  assert.match(
    tex,
    /\\setupquestion\[question\]\[option=\{Cr:num,packed,joinedup,continue\}\]/,
  );
  assert.match(tex, /\\chemical\{\} \\chemical\{2HI\(g\)\}/);
  assert.match(tex, /\\chemical\{2HI\(g\)\} \\chemical\{GIVES\}/);
  assert.match(tex, /\\chemical\{PLUS\} \\chemical\{I_2\(g\)\}/);
  assert.match(tex, /\\Delta H\(\\unit\{25 degrees celsius\}\)/);
  assert.match(tex, /\\unit\{-51,9 kilo joule\}/);
});

test('preserva código ConTeXt seguro para o módulo units interpretar', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'contextFormula',
      code: '\\chemical{} \\chemical{NO_2(g)} \\qquad m=\\unit{18,4 g} \\quad E=\\unit{51,9 kJ} \\quad T=\\unit{25 °C}',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\unit\{18,4 g\}/);
  assert.match(tex, /\\unit\{51,9 kJ\}/);
  assert.match(tex, /\\unit\{25 °C\}/);
});

test('renderiza chemical e unit em linha no texto corrido', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    { type: 'paragraph', text: 'As energias de ligação do' },
    { type: 'contextInline', code: '\\chemical{H_2}' },
    { type: 'paragraph', text: 'e do' },
    { type: 'contextInline', code: '\\chemical{Cl_2}' },
    { type: 'paragraph', text: 'em' },
    { type: 'contextInline', code: '\\unit{kilo joule inverse mol}' },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /ligação do \\allowbreak\{\}\\chemical\{H_2\} e do \\allowbreak\{\}\\chemical\{Cl_2\} em \\allowbreak\{\}\\unit\{kilo joule inverse mol\}/,
  );
});

test('preserva chemical e unit exatamente no meio de um único parágrafo', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'As energias de ligação do \\chemical{H_2}, do \\chemical{Cl_2} e do \\chemical{HCl}, em \\unit{kilo joule inverse mol}.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /ligação do \\allowbreak\{\}\\chemical\{H_2\}, do \\allowbreak\{\}\\chemical\{Cl_2\} e do \\allowbreak\{\}\\chemical\{HCl\}, em \\allowbreak\{\}\\unit\{kilo joule inverse mol\}\./,
  );
});

test('escapa comandos não permitidos digitados no parágrafo', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    { type: 'paragraph', text: 'Não executar \\input{arquivo}.' },
  ];
  const tex = renderAssessment(snapshot);
  assert.doesNotMatch(tex, /Não executar \\input\{arquivo\}/);
  assert.match(tex, /letterbackslash/);
});

test('renderiza matemática ampla com m no meio do parágrafo', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'Considere \\m{\\frac{a_1}{b^2} + \\sqrt{x} \\le \\Delta H \\rightarrow \\infty} no cálculo.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /Considere \\allowbreak\{\}\\m\{\\frac\{a_1\}\{b\^2\} \+ \\sqrt\{x\} \\le \\Delta H \\rightarrow \\infty\} no cálculo\./,
  );
});

test('permite ell em fórmulas matemáticas inseridas no texto', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'Considere \\m{HC\\ell} e \\m{C\\ell_2}.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /Considere \\allowbreak\{\}\\m\{HC\\ell\} e \\allowbreak\{\}\\m\{C\\ell_2\}\./,
  );
});

test('permite ell dentro de chemical sem forçar itálico matemático', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'Considere \\chemical{HC\\ell} e \\chemical{C\\ell_{2}}.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /Considere \\allowbreak\{\}\\chemical\{HC\\ell\} e \\allowbreak\{\}\\chemical\{C\\ell_\{2\}\}\./,
  );
  assert.doesNotMatch(tex, /Considere \\m\{/);
});

test('preserva carga iônica e estado físico dentro de chemical', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'Íons \\chemical{C\\ell^-{(aq)}} e \\chemical{H^+{(aq)}}.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /Íons \\allowbreak\{\}\\chemical\{C\\ell\^-\{\(aq\)\}\} e \\allowbreak\{\}\\chemical\{H\^\+\{\(aq\)\}\}\./,
  );
});

test('preserva expoente dentro de chemical no texto corrido', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions[0].statement = [
    {
      type: 'paragraph',
      text: 'Considere a espécie \\chemical{2P^2} no equilíbrio.',
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /Considere a espécie \\allowbreak\{\}\\chemical\{2P\^2\} no equilíbrio\./,
  );
});

test('usa bold na fonte da questão e permite exibir a habilidade BNCC', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.showBnccSkills = true;
  snapshot.questions[0].source = { institution: 'ITA', year: 1997 };
  snapshot.questions[0].skills = [{ code: 'EM13CNT101', primary: true }];
  const tex = renderAssessment(snapshot);
  assert.match(
    tex,
    /\\HabilidadeBNCC\{EM13CNT101\}\\quad \\bold\{\(ITA-1997\)\}/,
  );
  assert.doesNotMatch(tex, /Habilidade BNCC:/);
  assert.match(tex, /\\bold\{\(ITA-1997\)\}/);
});

test('permite exibir o descritor SAEB antes do enunciado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.render.showSaebDescriptors = true;
  snapshot.questions[0].saebDescriptors = [
    {
      code: 'D20',
      description: 'Reconhecer diferentes formas de tratar uma informação.',
      topic: 'Relação entre Textos',
      primary: true,
    },
  ];
  const tex = renderAssessment(snapshot);
  assert.match(tex, /\\DescritorSAEB\{D20\}\\quad/);
});

test('separa questões com quebra de linha real sem imprimir n em todos os layouts', async () => {
  const sample = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  for (const template of [
    'basicexam-v1',
    'simulado-v1',
    'caderno-duas-colunas-v1',
  ]) {
    for (const mode of ['student', 'answer-key']) {
      const snapshot = structuredClone(sample);
      snapshot.render = { ...snapshot.render, template, mode };
      snapshot.questions.push({
        ...structuredClone(snapshot.questions[0]),
        number: 2,
        id: 'second-question',
      });
      snapshot.sections = [
        { title: '', columns: 2, questions: snapshot.questions },
      ];
      const tex = renderAssessment(snapshot);
      assert.doesNotMatch(tex, /\\stopquestion\\n/);
      if (mode === 'student')
        assert.match(tex, /\\stopquestion\n\\blank\[(?:medium|small)\]/);
    }
  }
});

test('Note e adote respeita a largura local e permite quebra e hifenização em todos os layouts', async () => {
  const base = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const note = String.raw`\startitemize[packed]
\item Experimentalmente estima-se que a força à qual o projétil é submetido, em Newtons, é numericamente igual a 45 vezes o produto entre o campo magnético produzido pela circulação da corrente no interior do solenoide e o campo magnético produzido pelo ímã (ambos em Tesla).
\stopitemize`;
  for (const template of [
    'basicexam-v1',
    'simulado-v1',
    'caderno-duas-colunas-v1',
  ]) {
    for (const columns of [1, 2]) {
      const snapshot = structuredClone(base);
      snapshot.render.template = template;
      snapshot.questions[0].statement.push({ type: 'adoteNote', text: note });
      snapshot.sections = [
        { title: '', columns, questions: snapshot.questions },
      ];
      const tex = renderAssessment(snapshot);
      assert.match(
        tex,
        /\\startframedtext\[[^\]]*width=\\hsize,align=\{normal,hyphenated,verytolerant,stretch\},offset=3mm\]/,
      );
      assert.ok(tex.includes(note));
    }
  }
});

test('renderiza uma afirmação com as duas opções de certo ou errado', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.questions = [
    {
      ...snapshot.questions[0],
      type: 'true_false',
      statement: [
        {
          type: 'paragraph',
          text: 'Considere a multiplicação de números naturais. Julgue o item a seguir.',
        },
        { type: 'paragraph', text: 'Seis vezes sete é igual a 42.' },
      ],
      alternatives: [
        {
          stableKey: 'alt-a',
          label: 'A',
          content: [{ type: 'paragraph', text: 'Certo' }],
        },
        {
          stableKey: 'alt-b',
          label: 'B',
          content: [{ type: 'paragraph', text: 'Errado' }],
        },
      ],
      answer: { correctStableKeys: ['alt-a'] },
    },
  ];
  snapshot.version.qrPayload =
    'CB1:49de6dd7-2236-4fab-b260-5daa54e2bc09:0123456789abcdef0123';
  snapshot.render.template = 'certo-errado-v1';
  const tex = renderAssessment(snapshot);
  assert.ok(
    tex.indexOf('Julgue o item a seguir') <
      tex.indexOf('Seis vezes sete é igual a 42'),
  );
  assert.match(tex, /Seis vezes sete é igual a 42/);
  assert.equal(
    (tex.match(/draw fullcircle scaled 4mm shifted/g) || []).length,
    2,
  );
  assert.match(
    tex,
    /label\.rt\(textext\("\{\\switchtobodyfont\[8pt\]Certo\}"\)/,
  );
  assert.match(
    tex,
    /label\.rt\(textext\("\{\\switchtobodyfont\[8pt\]Errado\}"\)/,
  );
  assert.equal((tex.match(/\\startcitem/g) || []).length, 0);
  assert.ok(!tex.includes('{A}'));
  assert.ok(!tex.includes('{B}'));
  assert.ok(!tex.includes('{D}'));
  assert.match(tex, /\\bf ITEM/);
  assert.match(tex, /\\bf RESPOSTA/);
  assert.match(tex, /\\switchtobodyfont\[6pt\]\\bf C/);
  assert.match(tex, /\\switchtobodyfont\[6pt\]\\bf E/);
  assert.match(tex, /\\switchtobodyfont\[7pt\]01/);
  assert.equal(
    (tex.match(/draw fullcircle scaled 4\.6mm shifted/g) || []).length,
    2,
  );
  assert.doesNotMatch(tex, /\\framed\[width=4\.6mm/);
});

test('mantém até 20 respostas C/E em uma coluna e distribui 100 em blocos consecutivos', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const original = snapshot.questions[0];
  snapshot.render.template = 'certo-errado-v1';
  snapshot.questions = Array.from({ length: 100 }, (_, index) => ({
    ...original,
    number: index + 1,
    type: 'true_false',
    statement: [{ type: 'paragraph', text: `Afirmação ${index + 1}.` }],
    alternatives: [
      {
        stableKey: 'alt-a',
        label: 'A',
        content: [{ type: 'paragraph', text: 'Certo' }],
      },
      {
        stableKey: 'alt-b',
        label: 'B',
        content: [{ type: 'paragraph', text: 'Errado' }],
      },
    ],
    answer: { correctStableKeys: [index % 2 ? 'alt-b' : 'alt-a'] },
  }));
  const tex = renderAssessment(snapshot);
  assert.equal((tex.match(/\\bf ITEM/g) || []).length, 5);
  assert.match(tex, /\\switchtobodyfont\[7pt\]01/);
  assert.match(tex, /\\switchtobodyfont\[7pt\]21/);
  assert.match(tex, /\\switchtobodyfont\[7pt\]81/);
  assert.match(tex, /\\switchtobodyfont\[7pt\]100/);
  assert.equal((tex.match(/\\hskip 8mm/g) || []).length, 4);
  snapshot.questions = snapshot.questions.slice(0, 16);
  const compact = renderAssessment(snapshot);
  assert.equal((compact.match(/\\bf ITEM/g) || []).length, 1);
  assert.doesNotMatch(compact, /\\hskip 8mm/);
  assert.match(compact, /\\switchtobodyfont\[7pt\]16/);
});

test('gabarito exclusivo de certo ou errado usa somente C e E e rejeita mistura', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const original = snapshot.questions[0];
  snapshot.questions = ['alt-a', 'alt-b'].map((correct, index) => ({
    ...original,
    number: index + 2,
    type: 'true_false',
    alternatives: [
      {
        stableKey: 'alt-a',
        label: 'A',
        content: [{ type: 'paragraph', text: 'Certo' }],
      },
      {
        stableKey: 'alt-b',
        label: 'B',
        content: [{ type: 'paragraph', text: 'Errado' }],
      },
    ],
    answer: { correctStableKeys: [correct] },
  }));
  snapshot.render.mode = 'answer-key';
  snapshot.render.template = 'certo-errado-v1';
  const tex = renderAssessment(snapshot);
  assert.ok(tex.includes('\\NC C \\NC'));
  assert.ok(tex.includes('\\NC E \\NC'));
  assert.ok(!tex.includes('C — Certo'));
  assert.ok(!tex.includes('E — Errado'));
  snapshot.questions.push(original);
  assert.throws(() => renderAssessment(snapshot), /somente questões de Certo/);
  snapshot.render.template = 'basicexam-v1';
  assert.throws(() => renderAssessment(snapshot), /não podem ser mescladas/);
});

test('prova vinculada a um aluno imprime nome e número e deixa só a assinatura', async () => {
  const snapshot = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  snapshot.candidate = { name: 'Ana Souza', number: '12' };
  const tex = renderAssessment(snapshot);
  const header = tex.slice(
    tex.indexOf('\\framed[width=\\textwidth,frame=on'),
    tex.indexOf('CARTÃO-RESPOSTA'),
  );
  assert.match(header, /\\bold\{Ana Souza\}\}\\hskip 3mm\\relax Nº 12/);
  assert.match(header, /\\bold\{Assinatura:\}/);
  assert.doesNotMatch(header, /\\bold\{Nº\}/);
  delete snapshot.candidate;
  const generic = renderAssessment(snapshot);
  assert.match(generic, /\\bold\{Aluno\(a\):\}\\hskip 1\.5mm\\leaders\\hrule/);
  assert.match(generic, /Cartão sem aluno vinculado/);
});

test('foto do aluno no cartão-resposta só quando a prova pede e há aluno vinculado', async () => {
  const base = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  const withPhoto = {
    ...base,
    render: { ...base.render, showStudentPhoto: true },
    candidate: {
      name: 'Fabio de Souza',
      number: '3',
      photoFileName: 'student-photo.jpg',
    },
  };
  const card = (tex) => tex.slice(tex.indexOf('CARTÃO-RESPOSTA'));
  // Foto pequena para o cabeçalho do cartão não crescer.
  assert.match(
    card(renderAssessment(withPhoto)),
    /\\externalfigure\[student-photo\.jpg\]\[width=14mm,height=18\.5mm,factor=fit\]/,
  );
  // O simulado também mostra a foto no cartão da página separada.
  const simulado = renderAssessment({
    ...withPhoto,
    render: { ...withPhoto.render, template: 'simulado-v1' },
  });
  assert.match(card(simulado), /\\externalfigure\[student-photo\.jpg\]/);
  assert.doesNotMatch(
    simulado.slice(0, simulado.indexOf('CARTÃO-RESPOSTA')),
    /student-photo/,
  );
  // Aluno sem foto cadastrada: o espaço aparece vazio, sem quebrar a prova.
  const noPhoto = card(
    renderAssessment({ ...withPhoto, candidate: { name: 'Fabio de Souza' } }),
  );
  assert.match(noPhoto, /sem foto/);
  assert.doesNotMatch(noPhoto, /externalfigure\[student-photo/);
  // Nome de arquivo inesperado nunca chega ao ConTeXt.
  assert.doesNotMatch(
    renderAssessment({
      ...withPhoto,
      candidate: { name: 'X', photoFileName: '../segredo.png' },
    }),
    /segredo/,
  );
  // Opção desligada ou PDF da versão (sem aluno): sem foto.
  assert.doesNotMatch(
    renderAssessment({ ...withPhoto, render: base.render }),
    /student-photo|sem foto/,
  );
  const { candidate: _c, ...generic } = withPhoto;
  assert.doesNotMatch(renderAssessment(generic), /student-photo|sem foto/);
});

test('questão marcada para uma coluna no cadastro sai em largura total em todos os modelos', async () => {
  const { renderTemplateIds } = await import('../../lib/render-templates.mjs');
  const { isJudgmentTemplate } =
    await import('../../lib/compact-assessment.mjs');
  const base = JSON.parse(
    await readFile(
      new URL('../../samples/assessment-snapshot.json', import.meta.url),
    ),
  );
  for (const template of renderTemplateIds) {
    const judgment = isJudgmentTemplate(template);
    const question = (number, text, extra = {}) => ({
      ...base.questions[0],
      id: `q${number}`,
      number,
      ...(judgment
        ? {
            type: 'true_false',
            alternatives: [
              {
                stableKey: 'alt-a',
                label: 'A',
                content: [{ type: 'paragraph', text: 'Certo' }],
              },
              {
                stableKey: 'alt-b',
                label: 'B',
                content: [{ type: 'paragraph', text: 'Errado' }],
              },
            ],
            answer: { correctStableKeys: ['alt-a'] },
          }
        : {}),
      statement: [{ type: 'paragraph', text }],
      ...extra,
    });
    const questions = [
      question(1, 'Antes da figura.'),
      question(2, 'Figura larga.', { recommendSingleColumn: true }),
      question(3, 'Depois da figura.'),
    ];
    const tex = renderAssessment({
      ...base,
      questions,
      sections: [
        { title: 'Seção', subject: 'Matemática', columns: 2, questions },
      ],
      render: { ...base.render, template },
    });
    const wide = tex.indexOf('Figura larga.');
    // A questão larga fica entre um \stopmixedcolumns e o próximo \startmixedcolumns.
    assert.ok(wide > 0, template);
    assert.ok(
      tex.lastIndexOf('\\stopmixedcolumns', wide) >
        tex.lastIndexOf('\\startmixedcolumns', wide),
      `${template}: questão larga dentro das colunas`,
    );
    assert.ok(
      tex.indexOf('\\startmixedcolumns', wide) > wide,
      `${template}: questões seguintes voltam às colunas`,
    );
  }
});
