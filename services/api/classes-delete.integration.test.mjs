import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

// Banco com todas as migrações aplicadas (node migrate.mjs).
const url = process.env.CLASS_DELETE_TEST_DATABASE_URL;

test(
  'exclui turma: apaga a vazia e preserva o histórico da que tem prova',
  { skip: !url },
  async (t) => {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = 'test';
    const admin = new pg.Pool({ connectionString: url });
    const { pool } = await import('./db.mjs');
    const { deleteClass, listClasses, setClassArchived, listStudents } =
      await import('./academic.mjs');
    const { assertOwnership } = await import('./ownership.mjs');
    const { myActivities } = await import('./class-invites.mjs');
    const one = async (sql, values) => (await admin.query(sql, values)).rows[0];
    const tag = randomUUID().slice(0, 8);

    const institution = await one(
      `INSERT INTO institutions(name,slug) VALUES('Escola D',$1) RETURNING id`,
      [`del-${tag}`],
    );
    const teacher = await one(
      `INSERT INTO users(email,display_name) VALUES($1,'Prof') RETURNING id`,
      [`del-prof-${tag}@teste.local`],
    );
    const account = await one(
      `INSERT INTO users(email,display_name) VALUES($1,'Ana') RETURNING id`,
      [`del-aluna-${tag}@teste.local`],
    );
    const waiting = await one(
      `INSERT INTO users(email,display_name) VALUES($1,'Bia') RETURNING id`,
      [`del-espera-${tag}@teste.local`],
    );
    const student = await one(
      `INSERT INTO students(institution_id,name,registration) VALUES($1,'Ana','1') RETURNING id`,
      [institution.id],
    );
    const base = { institutionId: institution.id, userId: teacher.id };
    const identity = { ...base, role: 'teacher' };
    const newClass = async (name) => {
      const klass = await one(
        `INSERT INTO classes(institution_id,name,grade,school_year,created_by) VALUES($1,$2,'1º ano',2026,$3) RETURNING id`,
        [institution.id, name, teacher.id],
      );
      await admin.query(
        'INSERT INTO class_enrollments(class_id,student_id) VALUES($1,$2)',
        [klass.id, student.id],
      );
      return klass.id;
    };
    const listed = async () =>
      (await listClasses({ institutionId: institution.id })).map(
        (item) => item.id,
      );

    try {
      await t.test('turma sem prova é apagada e o aluno continua', async () => {
        const classId = await newClass('Vazia');
        assert.deepEqual(await deleteClass({ ...base, classId }), {
          id: classId,
          deleted: true,
          historyKept: false,
        });
        assert.equal(
          await one('SELECT 1 FROM classes WHERE id=$1', [classId]),
          undefined,
        );
        assert.ok(
          await one('SELECT 1 FROM students WHERE id=$1', [student.id]),
        );
        await assert.rejects(deleteClass({ ...base, classId }), {
          statusCode: 404,
        });
      });

      await t.test(
        'turma com prova sai das listas sem perder a prova do aluno',
        async () => {
          const classId = await newClass('1º A');
          const assessment = await one(
            `INSERT INTO assessments(institution_id,title,subject,grade,created_by) VALUES($1,'Prova D','Química','1º ano',$2) RETURNING id`,
            [institution.id, teacher.id],
          );
          const version = await one(
            `INSERT INTO assessment_versions(assessment_id,code,seed,snapshot,answer_key) VALUES($1,'A',1,'{"questions":[]}'::jsonb,'{}') RETURNING id`,
            [assessment.id],
          );
          const application = await one(
            `INSERT INTO assessment_applications(institution_id,assessment_id,class_id,created_by) VALUES($1,$2,$3,$4) RETURNING id`,
            [institution.id, assessment.id, classId, teacher.id],
          );
          const aps = await one(
            `INSERT INTO application_students(application_id,student_id,assessment_version_id,qr_payload) VALUES($1,$2,$3,$4) RETURNING id`,
            [application.id, student.id, version.id, randomUUID()],
          );
          await admin.query(
            `INSERT INTO assessment_results(institution_id,application_student_id,processing_status) VALUES($1,$2,'ready')`,
            [institution.id, aps.id],
          );
          const school = await one(
            `INSERT INTO educator_schools(user_id,name,school_type,city,state) VALUES($1,'Escola D','publica','Campo Grande','MS') RETURNING id`,
            [teacher.id],
          );
          const invite = await one(
            `INSERT INTO class_invites(class_id,institution_id,code_hash,code_hint,created_by,school_id) VALUES($1,$2,$3,'ABCD-EFGH',$4,$5) RETURNING id`,
            [
              classId,
              institution.id,
              randomUUID().replaceAll('-', '').repeat(2),
              teacher.id,
              school.id,
            ],
          );
          await admin.query(
            'INSERT INTO student_account_links(institution_id,student_id,user_id,linked_by) VALUES($1,$2,$3,$4)',
            [institution.id, student.id, account.id, teacher.id],
          );
          await admin.query(
            `INSERT INTO class_join_requests(class_id,invite_id,institution_id,user_id,student_id,status) VALUES($1,$2,$3,$4,$5,'approved'),($1,$2,$3,$6,NULL,'pending')`,
            [
              classId,
              invite.id,
              institution.id,
              account.id,
              student.id,
              waiting.id,
            ],
          );

          // Outra instituição não alcança a turma.
          await assert.rejects(
            deleteClass({ ...base, institutionId: randomUUID(), classId }),
            { statusCode: 404 },
          );
          assert.deepEqual(await deleteClass({ ...base, classId }), {
            id: classId,
            deleted: true,
            historyKept: true,
          });

          assert.ok(!(await listed()).includes(classId));
          const [ana] = await listStudents({ institutionId: institution.id });
          assert.deepEqual(ana.enrollments, []);
          await assert.rejects(assertOwnership(identity, 'class', classId), {
            statusCode: 404,
          });
          await assert.rejects(deleteClass({ ...base, classId }), {
            statusCode: 404,
          });
          // Prova e nota seguem no banco, abertas ao professor e visíveis ao aluno.
          await assertOwnership(identity, 'application', application.id);
          assert.ok(
            await one(
              'SELECT 1 FROM assessment_results WHERE application_student_id=$1',
              [aps.id],
            ),
          );
          assert.deepEqual(
            (await myActivities({ role: 'student', userId: account.id })).map(
              (item) => item.title,
            ),
            ['Prova D'],
          );

          assert.equal(
            (
              await one('SELECT active FROM class_invites WHERE id=$1', [
                invite.id,
              ])
            ).active,
            false,
          );
          assert.equal(
            (
              await one(
                'SELECT status FROM class_join_requests WHERE user_id=$1',
                [waiting.id],
              )
            ).status,
            'rejected',
          );
          assert.equal(
            (
              await one(
                'SELECT status FROM student_enrollments WHERE class_id=$1',
                [classId],
              )
            ).status,
            'cancelled',
          );
          const log = await one(
            `SELECT user_id,before_data FROM audit_log WHERE action='class.delete' AND entity_id=$1`,
            [classId],
          );
          assert.equal(log.user_id, teacher.id);
          assert.equal(log.before_data.historyKept, true);

          // O nome fica livre, mas duas turmas ativas iguais continuam proibidas.
          const again = await newClass('1º A');
          assert.ok((await listed()).includes(again));
          await assert.rejects(newClass('1º A'), { code: '23505' });
        },
      );

      await t.test(
        'arquivar tira das listas e desarquivar devolve tudo',
        async () => {
          const classId = await newClass('Arquivo');
          const archivedIds = async () =>
            (
              await listClasses({
                institutionId: institution.id,
                archived: true,
              })
            ).map((item) => item.id);
          await setClassArchived({ ...base, classId, archived: true });
          assert.ok(!(await listed()).includes(classId));
          assert.deepEqual(await archivedIds(), [classId]);
          // Consulta liberada; receber prova ou aluno, não.
          await assertOwnership(identity, 'class', classId);
          await assert.rejects(
            assertOwnership(identity, 'openClass', classId),
            { statusCode: 404 },
          );
          assert.equal(
            (
              await one(
                'SELECT status FROM student_enrollments WHERE class_id=$1',
                [classId],
              )
            ).status,
            'active',
          );

          const twin = await newClass('Arquivo');
          await assert.rejects(
            setClassArchived({ ...base, classId, archived: false }),
            { statusCode: 409 },
          );
          await deleteClass({ ...base, classId: twin });
          await setClassArchived({ ...base, classId, archived: false });
          assert.ok((await listed()).includes(classId));
          assert.deepEqual(await archivedIds(), []);
          assert.equal(
            (await one('SELECT status FROM classes WHERE id=$1', [classId]))
              .status,
            'active',
          );
        },
      );

      await t.test(
        'turma só com redação aplicada também é excluída',
        async () => {
          const classId = await newClass('Redação');
          const prompt = await one(
            `INSERT INTO essay_prompts(institution_id,created_by,title,theme) VALUES($1,$2,'Tema','Tema') RETURNING id`,
            [institution.id, teacher.id],
          );
          await admin.query(
            `INSERT INTO essay_applications(institution_id,prompt_id,class_id,created_by,applied_on,prompt_snapshot,prompt_revision) VALUES($1,$2,$3,$4,current_date,'{}',1)`,
            [institution.id, prompt.id, classId, teacher.id],
          );
          assert.equal(
            (await deleteClass({ ...base, classId })).historyKept,
            true,
          );
          assert.ok(!(await listed()).includes(classId));
        },
      );
    } finally {
      await pool.end();
      const client = await admin.connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL ufaprova.allow_history_purge='on'");
        for (const table of [
          'assessment_results',
          'assessment_applications',
          'assessments',
          'essay_applications',
          'essay_prompts',
          'class_join_requests',
          'class_invites',
          'student_account_links',
        ])
          await client.query(`DELETE FROM ${table} WHERE institution_id=$1`, [
            institution.id,
          ]);
        await client.query(
          'DELETE FROM class_enrollments WHERE class_id IN (SELECT id FROM classes WHERE institution_id=$1)',
          [institution.id],
        );
        for (const table of [
          'academic_events',
          'student_enrollments',
          'classes',
          'academic_years',
          'audit_log',
          'students',
        ])
          await client.query(`DELETE FROM ${table} WHERE institution_id=$1`, [
            institution.id,
          ]);
        await client.query('DELETE FROM institutions WHERE id=$1', [
          institution.id,
        ]);
        await client.query('DELETE FROM users WHERE id=ANY($1)', [
          [teacher.id, account.id, waiting.id],
        ]);
        await client.query('COMMIT');
      } finally {
        client.release();
        await admin.end();
      }
    }
  },
);
