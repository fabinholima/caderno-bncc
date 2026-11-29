import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePastedExam,
  parseContextQuestion,
  PASTED_EXAM_EXAMPLE,
} from '../../lib/pasted-exam.mjs';
import { examImportSchema, candidateUpdateSchema } from './exam-imports.mjs';

test('batch preserves ConTeXt and separates alternatives answer and resolution', () => {
  const text =
    PASTED_EXAM_EXAMPLE +
    '\n\nQUESTÃO 2\nExplique o movimento observado nesta figura.\n\\startMPcode\n% QUESTÃO 99\nlabel(btex $A$ etex, origin);\n\\stopMPcode\nRESOLUÇÃO:\n\\bold{Explicação} em ConTeXt.\nFIM DA QUESTÃO';
  const result = parsePastedExam(text);
  assert.equal(result.length, 2);
  assert.equal(result[0].correctAnswers[0], 'C');
  assert.equal(result[0].alternatives.A, '3 cm²');
  assert.match(result[0].resolution, /\\startformula\nA = l\^2/);
  assert.doesNotMatch(result[0].rawText, /RESOLUÇÃO|GABARITO/);
  assert.match(result[1].statement, /label\(btex \$A\$ etex/);
  assert.equal(
    parseContextQuestion(result[0].rawText).statement,
    result[0].statement,
  );
});
test('Markdown headings and alternative formats are accepted without rewriting content', () => {
  const result = parsePastedExam(
    '## QUESTÃO 8\nEnunciado suficientemente longo para revisar.\n(a) 10% do total\nB) Outro valor\nc. Terceiro valor\n**GABARITO:** A\n**RESOLUÇÃO:**\n\\m{10/100} sem alteração.',
  );
  assert.equal(result[0].alternatives.A, '10% do total');
  assert.equal(result[0].alternatives.C, 'Terceiro valor');
  assert.equal(result[0].correctAnswers[0], 'A');
  assert.equal(result[0].resolution, '\\m{10/100} sem alteração.');
});
test('Markdown files with titled question headings and formatted list alternatives import as a batch', () => {
  const result = parsePastedExam(
    [
      '## **Questão 12 — Movimento**',
      'Enunciado suficientemente longo para testar a importação em Markdown.',
      '- **(A)** Primeira alternativa',
      '- **(B)** Segunda alternativa',
      '- **(C)** Terceira alternativa',
      '- **(D)** Quarta alternativa',
      '- **(E)** Quinta alternativa',
      '**GABARITO:** C',
      '',
      '## Questão 13: Energia',
      'Outro enunciado suficientemente longo para o lote.',
      '**A)** Primeira alternativa',
      '**B)** Segunda alternativa',
      'GABARITO: A',
    ].join('\n'),
  );
  assert.deepEqual(
    result.map((question) => question.sourceNumber),
    [12, 13],
  );
  assert.equal(result[0].alternatives.A, 'Primeira alternativa');
  assert.deepEqual(result[0].correctAnswers, ['C']);
  assert.equal(result[1].alternatives.B, 'Segunda alternativa');
});
test('invalid boundaries, duplicates, answer labels and oversized batches fail', () => {
  assert.throws(() => parsePastedExam('sem marcador'), /Comece/);
  assert.throws(
    () => parsePastedExam(PASTED_EXAM_EXAMPLE + '\n' + PASTED_EXAM_EXAMPLE),
    /repetido/,
  );
  assert.throws(
    () =>
      parsePastedExam(
        PASTED_EXAM_EXAMPLE.replace('GABARITO: C', 'GABARITO: Z'),
      ),
    /inválido/,
  );
  assert.throws(
    () =>
      parsePastedExam(
        'QUESTÃO 1\nEnunciado suficientemente longo para revisar.\n\\startMPcode',
      ),
    /não finalizado/,
  );
  assert.throws(
    () =>
      parsePastedExam(
        'QUESTÃO 1\nEnunciado suficientemente longo para revisar.\nA) Um\nA) Dois',
      ),
    /repetida/,
  );
  assert.throws(
    () =>
      parsePastedExam(
        'QUESTÃO 1\nEnunciado suficientemente longo para revisar.\nA) Um\nGABARITO: E',
      ),
    /ausente/,
  );
  assert.throws(
    () =>
      parsePastedExam(
        Array.from(
          { length: 101 },
          (_, i) =>
            `QUESTÃO ${i + 1}\nEnunciado suficientemente longo para revisar.`,
        ).join('\n'),
      ),
    /100/,
  );
});
test('source schema accepts text exclusively and resolution updates are limited', () => {
  const base = {
    sourceInstitution: 'UFG',
    sourceYear: 2025,
    examType: 'vestibular',
    subjectMode: 'single',
    primarySubject: 'Física',
    pastedText: PASTED_EXAM_EXAMPLE,
  };
  assert.equal(examImportSchema.safeParse(base).success, true);
  assert.equal(
    examImportSchema.safeParse({
      ...base,
      examPdfUrl: 'https://example.com/prova.pdf',
    }).success,
    false,
  );
  assert.equal(
    examImportSchema.safeParse({ ...base, pastedText: '' }).success,
    false,
  );
  assert.equal(
    candidateUpdateSchema.safeParse({ resolution: '\\m{x^2}' }).success,
    true,
  );
  assert.equal(
    candidateUpdateSchema.safeParse({ resolution: 'a'.repeat(20001) }).success,
    false,
  );
});

test('text batch is persisted atomically for review with no extraction or AI jobs', async () => {
  const { pool } = await import('./db.mjs');
  const { createExamImport } = await import('./exam-imports.mjs');
  const original = pool.connect,
    queries = [];
  pool.connect = async () => ({
    release() {},
    async query(sql, args) {
      queries.push({ sql, args });
      return {
        rowCount: 1,
        rows: sql.includes('INSERT INTO exam_imports')
          ? [{ id: 'import', status: 'uploaded', created_at: 'today' }]
          : [],
      };
    },
  });
  try {
    await createExamImport({
      institutionId: 'school',
      userId: 'teacher',
      role: 'teacher',
      input: {
        sourceInstitution: 'UFG',
        sourceYear: 2025,
        examType: 'vestibular',
        subjectMode: 'single',
        primarySubject: 'Física',
        pastedText: PASTED_EXAM_EXAMPLE,
      },
    });
    const persisted = queries.find((q) =>
      q.sql.includes('extracted_candidates'),
    );
    const [candidate] = JSON.parse(persisted.args[2]);
    assert.equal(candidate.answerStatus, 'suggested');
    assert.equal(candidate.status, 'review');
    assert.match(candidate.resolution, /\\startformula/);
    assert.equal(queries.at(-1).sql, 'COMMIT');
    assert(
      !queries.some((q) =>
        /INSERT INTO (questions|exam_import_jobs|exam_import_documents)/.test(
          q.sql,
        ),
      ),
    );
    await assert.rejects(
      createExamImport({
        institutionId: 'school',
        userId: 'teacher',
        role: 'teacher',
        input: {
          sourceInstitution: 'UFG',
          sourceYear: 2025,
          examType: 'vestibular',
          subjectMode: 'single',
          primarySubject: 'Física',
          rightsStatus: 'authorized',
          pastedText: PASTED_EXAM_EXAMPLE,
        },
      }),
      (e) => e.statusCode === 403,
    );
  } finally {
    pool.connect = original;
  }
});

test('imports HABILIDADE as metadata and keeps it out of alternatives and resolution', () => {
  const text = PASTED_EXAM_EXAMPLE.replace(
    'HABILIDADE:',
    '**HABILIDADE BNCC:** em13mat307',
  );
  const [q] = parsePastedExam(text);
  assert.equal(q.skill, 'EM13MAT307');
  assert.doesNotMatch(q.rawText, /HABILIDADE|EM13MAT307/);
  assert.doesNotMatch(q.resolution, /HABILIDADE/);
  assert.throws(
    () => parsePastedExam(text.replace('em13mat307', 'errado')),
    /inválido/,
  );
  assert.throws(
    () =>
      parsePastedExam(
        text.replace('RESOLUÇÃO:', 'HABILIDADE: EM13MAT307\nRESOLUÇÃO:'),
      ),
    /repetido/,
  );
});

test('server validates skill in the institution discipline catalog and rolls back unknown codes', async () => {
  const { pool } = await import('./db.mjs');
  const { createExamImport } = await import('./exam-imports.mjs');
  const original = pool.connect,
    queries = [];
  let codes = ['EM13MAT307'];
  pool.connect = async () => ({
    release() {},
    async query(sql, args) {
      queries.push({ sql, args });
      if (sql.includes('SELECT DISTINCT skill.code'))
        return { rows: codes.map((code) => ({ code })) };
      return {
        rowCount: 1,
        rows: sql.includes('INSERT INTO exam_imports')
          ? [{ id: 'batch', status: 'uploaded', created_at: 'today' }]
          : [],
      };
    },
  });
  const input = {
    sourceInstitution: 'UFG',
    sourceYear: 2025,
    examType: 'vestibular',
    subjectMode: 'single',
    primarySubject: 'Matemática',
    pastedText: PASTED_EXAM_EXAMPLE.replace(
      'HABILIDADE:',
      'HABILIDADE: EM13MAT307',
    ),
  };
  try {
    await createExamImport({
      institutionId: 'school',
      userId: 'user',
      role: 'teacher',
      input,
    });
    const catalog = queries.find((q) =>
      q.sql.includes('SELECT DISTINCT skill.code'),
    );
    assert.deepEqual(catalog.args, ['school', ['EM13MAT307'], 'Matemática']);
    const write = queries.find((q) => q.sql.includes('extracted_candidates'));
    assert.equal(JSON.parse(write.args[2])[0].skill, 'EM13MAT307');
    codes = [];
    queries.length = 0;
    await assert.rejects(
      createExamImport({
        institutionId: 'school',
        userId: 'user',
        role: 'teacher',
        input,
      }),
      (e) => e.statusCode === 422 && /Questão 1/.test(e.message),
    );
    assert.equal(queries.at(-1).sql, 'ROLLBACK');
    assert(!queries.some((q) => q.sql.includes('INSERT INTO exam_imports')));
  } finally {
    pool.connect = original;
  }
});

test('reads DISCIPLINA, SÉRIE, TÓPICO and SUBTÓPICO as metadata outside the content', () => {
  const text = PASTED_EXAM_EXAMPLE.replace(
    'DISCIPLINA:',
    '**DISCIPLINA:** Química',
  )
    .replace('SÉRIE:', 'Serie: 2º ano')
    .replace('TÓPICO:', 'TOPICO: Estequiometria')
    .replace('SUBTÓPICO:', 'SUBTÓPICO: Cálculo estequiométrico');
  const [q] = parsePastedExam(text);
  assert.equal(q.discipline, 'Química');
  assert.equal(q.grade, '2ª série');
  assert.equal(q.topic, 'Estequiometria');
  assert.equal(q.subtopic, 'Cálculo estequiométrico');
  assert.doesNotMatch(q.rawText, /DISCIPLINA|Estequiometria|SÉRIE/i);
  assert.equal(parsePastedExam(PASTED_EXAM_EXAMPLE)[0].topic, undefined);
  assert.throws(
    () => parsePastedExam(text.replace('2º ano', '6º ano')),
    /Série inválida/,
  );
  assert.throws(
    () => parsePastedExam(text.replace('TOPICO: Estequiometria', 'TOPICO:')),
    /TÓPICO antes do SUBTÓPICO/,
  );
  assert.throws(
    () =>
      parsePastedExam(text.replace('RESOLUÇÃO:', 'TÓPICO: Outro\nRESOLUÇÃO:')),
    /repetido/,
  );
});

test('server maps catalog names to discipline, grade and deepest topic and rejects unknown names', async () => {
  const { pool } = await import('./db.mjs');
  const { createExamImport } = await import('./exam-imports.mjs');
  const original = pool.connect,
    queries = [];
  const discipline = '00000000-0000-4000-8000-000000000001';
  const topics = [
    {
      id: 't1',
      name: 'Estequiometria',
      discipline_id: discipline,
      parent_id: null,
      grade_range: '2º Ano',
    },
    {
      id: 't2',
      name: 'Cálculo estequiométrico',
      discipline_id: discipline,
      parent_id: 't1',
      grade_range: null,
    },
    {
      id: 't3',
      name: 'Estequiometria',
      discipline_id: discipline,
      parent_id: null,
      grade_range: '3ª série',
    },
  ];
  pool.connect = async () => ({
    release() {},
    async query(sql, args) {
      queries.push({ sql, args });
      if (sql.includes('FROM pedagogical_disciplines'))
        return { rows: [{ id: discipline, name: 'Química' }] };
      if (sql.includes('FROM pedagogical_topics')) return { rows: topics };
      return {
        rowCount: 1,
        rows: sql.includes('INSERT INTO exam_imports')
          ? [{ id: 'batch', status: 'uploaded', created_at: 'today' }]
          : [],
      };
    },
  });
  const run = (pastedText, subjectMode = 'multidisciplinary') =>
    createExamImport({
      institutionId: 'school',
      userId: 'user',
      role: 'teacher',
      input: {
        sourceInstitution: 'UFG',
        sourceYear: 2025,
        examType: 'vestibular',
        subjectMode,
        primarySubject: subjectMode === 'single' ? 'Química' : '',
        pastedText,
      },
    });
  const text = PASTED_EXAM_EXAMPLE.replace('DISCIPLINA:', 'DISCIPLINA: quimica')
    .replace('TÓPICO:', 'TÓPICO: Estequiometria')
    .replace('SUBTÓPICO:', 'SUBTÓPICO: calculo estequiometrico');
  try {
    await assert.rejects(
      run(text),
      (e) => e.statusCode === 422 && /mais de uma série/.test(e.message),
    );
    queries.length = 0;
    await run(text.replace('SÉRIE:', 'SÉRIE: 2ª série'));
    const write = queries.find((q) => q.sql.includes('extracted_candidates'));
    const [candidate] = JSON.parse(write.args[2]);
    assert.equal(candidate.pedagogicalDisciplineId, discipline);
    assert.equal(candidate.pedagogicalTopicId, 't2');
    assert.equal(candidate.grade, '2ª série');
    assert.equal(candidate.topic, undefined);
    queries.length = 0;
    await run(
      PASTED_EXAM_EXAMPLE.replace('TÓPICO:', 'TÓPICO: Estequiometria').replace(
        'SÉRIE:',
        'SÉRIE: 3',
      ),
      'single',
    );
    assert.equal(
      JSON.parse(
        queries.find((q) => q.sql.includes('extracted_candidates')).args[2],
      )[0].pedagogicalTopicId,
      't3',
    );
    await assert.rejects(
      run(
        text
          .replace('calculo estequiometrico', 'Balanceamento')
          .replace('SÉRIE:', 'SÉRIE: 2ª série'),
      ),
      (e) =>
        e.statusCode === 422 &&
        /Questão 1: subtópico Balanceamento/.test(e.message),
    );
    await assert.rejects(
      run(text.replace('quimica', 'Física'), 'single'),
      (e) => e.statusCode === 422 && /difere/.test(e.message),
    );
    await assert.rejects(
      run(PASTED_EXAM_EXAMPLE.replace('TÓPICO:', 'TÓPICO: Estequiometria')),
      (e) => e.statusCode === 422 && /informe a DISCIPLINA/.test(e.message),
    );
  } finally {
    pool.connect = original;
  }
});

test('Certo/Errado Markdown keeps NOTE E ADOTE out of the statement and into adoteNote', () => {
  const [withNote, withoutNote] = parsePastedExam(
    [
      '## Bloco 1: Massa molar',
      '**1.** A massa molar do H2SO4 é 98 g/mol.',
      '**NOTE E ADOTE:** Massas molares (g/mol): H = 1; O = 16; S = 32.',
      '**2.** Enunciado suficientemente longo para revisar sem nota.',
      '',
      '## Gabarito',
      '| Questão | Gabarito | Questão | Gabarito |',
      '| --- | --- | --- | --- |',
      '| 1 | C | 2 | E |',
      '',
      '## Comentários',
      '**1. CERTO.** Cálculo da massa molar.',
      '**2. ERRADO.** Sem nota.',
    ].join('\n'),
  );
  assert.equal(withNote.statement, 'A massa molar do H2SO4 é 98 g/mol.');
  assert.equal(
    withNote.adoteNote,
    'Massas molares (g/mol): H = 1; O = 16; S = 32.',
  );
  assert.equal(withNote.correctAnswers[0], 'A');
  assert.equal(withNote.alternatives.B, 'Errado');
  assert.equal(withoutNote.adoteNote, '');
  assert.doesNotMatch(withNote.rawText, /ADOTE/);
  assert.throws(
    () =>
      parsePastedExam(
        [
          '**1.** Enunciado suficientemente longo para revisar a nota.',
          'NOTE E ADOTE: primeira nota.',
          'ADOTE: segunda nota.',
          '',
          '## Gabarito',
          '| 1 | C |',
          '',
          '## Comentários',
          '**1. CERTO.** Comentário.',
        ].join('\n'),
      ),
    /NOTE E ADOTE repetido/,
  );
});
