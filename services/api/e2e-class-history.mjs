#!/usr/bin/env node
// Cria, para a conta dos testes de tela, uma turma com prova corrigida e nota
// publicada e outra com redação aplicada. Só roda contra bancos locais.
// Imprime em JSON os nomes criados.
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Defina DATABASE_URL.');
const host = new URL(databaseUrl).hostname;
if (!['localhost', '127.0.0.1', 'postgres'].includes(host))
  throw new Error(
    `O seed dos testes só roda em banco local (recebido: ${host}).`,
  );

const tag = randomUUID().slice(0, 8);
const names = {
  examClass: `Com prova ${tag}`,
  exam: `Prova ${tag}`,
  essayClass: `Com redação ${tag}`,
  essay: `Tema ${tag}`,
  student: `Ana ${tag}`,
};
const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
const one = async (sql, values) => (await client.query(sql, values)).rows[0];
try {
  await client.query('BEGIN');
  const { user_id: user, institution_id: institution } = await one(
    `SELECT m.user_id,m.institution_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE lower(u.email)=$1 LIMIT 1`,
    [process.env.E2E_EMAIL || 'e2e@local.dev'],
  );
  const student = await one(
    `INSERT INTO students(institution_id,name,registration,teacher_id) VALUES($1,$2,$3,$4) RETURNING id`,
    [institution, names.student, tag, user],
  );
  const newClass = async (name) => {
    const klass = await one(
      `INSERT INTO classes(institution_id,name,grade,school_year,created_by) VALUES($1,$2,'Ensino Médio',2026,$3) RETURNING id`,
      [institution, name, user],
    );
    await client.query(
      'INSERT INTO class_enrollments(class_id,student_id,number) VALUES($1,$2,1)',
      [klass.id, student.id],
    );
    return klass.id;
  };

  // A página Alunos só mostra a busca quando sobra alguma turma.
  await client.query(
    `INSERT INTO classes(institution_id,name,grade,school_year,created_by) VALUES($1,$2,'Ensino Médio',2026,$3)`,
    [institution, `Continua ${tag}`, user],
  );
  const examClass = await newClass(names.examClass);
  const assessment = await one(
    `INSERT INTO assessments(institution_id,title,subject,grade,created_by) VALUES($1,$2,'Química','Ensino Médio',$3) RETURNING id`,
    [institution, names.exam, user],
  );
  const version = await one(
    `INSERT INTO assessment_versions(assessment_id,code,seed,snapshot,answer_key) VALUES($1,'A',1,'{"questions":[]}','{}') RETURNING id`,
    [assessment.id],
  );
  const application = await one(
    `INSERT INTO assessment_applications(institution_id,assessment_id,class_id,created_by) VALUES($1,$2,$3,$4) RETURNING id`,
    [institution, assessment.id, examClass, user],
  );
  const assignment = await one(
    `INSERT INTO application_students(application_id,student_id,assessment_version_id,qr_payload) VALUES($1,$2,$3,$4) RETURNING id`,
    [application.id, student.id, version.id, randomUUID()],
  );
  const submission = await one(
    `INSERT INTO assessment_submissions(assessment_version_id,responses,result,score,max_score) VALUES($1,'[]','{}',1,1) RETURNING id`,
    [version.id],
  );
  const scan = await one(
    `INSERT INTO card_scans(institution_id,uploaded_by,mime_type,image_data,status,application_student_id,submission_id,completed_at) VALUES($1,$2,'image/png','\\x','completed',$3,$4,now()) RETURNING id`,
    [institution, user, assignment.id, submission.id],
  );
  const result = await one(
    `INSERT INTO assessment_results(institution_id,application_student_id,processing_status) VALUES($1,$2,'ready') RETURNING id`,
    [institution, assignment.id],
  );
  const resultVersion = await one(
    `INSERT INTO assessment_result_versions(result_id,version_number,source,card_scan_id,submission_id,assessment_version_id,answer_key_sha256,scoring_rule,items,score,max_score,percent,question_count,valid_count,correct_count,incorrect_count,blank_count,invalid_count,review_pending_count)
     VALUES($1,1,'omr',$2,$3,$4,repeat('a',64),'{}','[]',1,1,100,1,1,1,0,0,0,0) RETURNING id`,
    [result.id, scan.id, submission.id, version.id],
  );
  await client.query(
    `INSERT INTO assessment_result_publications(result_id,result_version_id,authorized_by,authorizer_name) VALUES($1,$2,$3,'Prof E2E')`,
    [result.id, resultVersion.id, user],
  );
  await client.query(
    `UPDATE assessment_results SET current_version_id=$2,published_version_id=$2,publication_status='published' WHERE id=$1`,
    [result.id, resultVersion.id],
  );

  const essayClass = await newClass(names.essayClass);
  const prompt = await one(
    `INSERT INTO essay_prompts(institution_id,created_by,title,theme,status) VALUES($1,$2,$3,$3,'published') RETURNING id`,
    [institution, user, names.essay],
  );
  const essayApplication = await one(
    `INSERT INTO essay_applications(institution_id,prompt_id,class_id,created_by,applied_on,status,prompt_snapshot,prompt_revision)
     VALUES($1,$2,$3,$4,current_date,'open',jsonb_build_object('title',$5::text,'theme',$5::text),1) RETURNING id`,
    [institution, prompt.id, essayClass, user, names.essay],
  );
  await client.query(
    'INSERT INTO essay_application_students(application_id,student_id,student_number) VALUES($1,$2,1)',
    [essayApplication.id, student.id],
  );
  await client.query('COMMIT');
  console.log(JSON.stringify(names));
} finally {
  await client.end();
}
