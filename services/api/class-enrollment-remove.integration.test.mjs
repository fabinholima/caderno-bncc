import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const databaseUrl = process.env.CLASS_ENROLLMENT_REMOVE_TEST_DATABASE_URL;

test(
  'remove o aluno da turma com prova aplicada sem apagar o aluno e bloqueia ano encerrado',
  { skip: !databaseUrl },
  async () => {
    const { default: pg } = await import('pg');
    const control = new pg.Pool({ connectionString: databaseUrl });
    const schema = `enrollment_remove_${randomUUID().replaceAll('-', '')}`;
    await control.query(`CREATE SCHEMA ${schema}`);
    const isolatedUrl = new URL(databaseUrl);
    isolatedUrl.searchParams.set('options', `-c search_path=${schema}`);
    process.env.DATABASE_URL = isolatedUrl.href;
    process.env.NODE_ENV = 'test';
    const { pool } = await import('./db.mjs');
    const { removeStudentFromClass } = await import('./academic.mjs');

    try {
      await pool.query(`
        CREATE TABLE academic_years(id uuid PRIMARY KEY,status text NOT NULL);
        CREATE TABLE classes(id uuid PRIMARY KEY,institution_id uuid NOT NULL,academic_year_id uuid);
        CREATE TABLE students(id uuid PRIMARY KEY,institution_id uuid NOT NULL);
        CREATE TABLE class_enrollments(
          class_id uuid NOT NULL REFERENCES classes(id),
          student_id uuid NOT NULL REFERENCES students(id),
          PRIMARY KEY(class_id,student_id)
        );
        CREATE TABLE assessment_applications(id uuid PRIMARY KEY,class_id uuid REFERENCES classes(id));
      `);
      const institutionId = randomUUID();
      const openYear = randomUUID();
      const closedYear = randomUUID();
      const classId = randomUUID();
      const closedClassId = randomUUID();
      const studentId = randomUUID();
      await pool.query(
        `INSERT INTO academic_years VALUES($1,'active'),($2,'closed')`,
        [openYear, closedYear],
      );
      await pool.query('INSERT INTO classes VALUES($1,$3,$4),($2,$3,$5)', [
        classId,
        closedClassId,
        institutionId,
        openYear,
        closedYear,
      ]);
      await pool.query('INSERT INTO students VALUES($1,$2)', [
        studentId,
        institutionId,
      ]);
      await pool.query('INSERT INTO class_enrollments VALUES($1,$3),($2,$3)', [
        classId,
        closedClassId,
        studentId,
      ]);
      await pool.query('INSERT INTO assessment_applications VALUES($1,$2)', [
        randomUUID(),
        classId,
      ]);

      // Outra instituição não enxerga a turma.
      await assert.rejects(
        removeStudentFromClass({
          institutionId: randomUUID(),
          classId,
          studentId,
        }),
        { statusCode: 404 },
      );
      assert.deepEqual(
        await removeStudentFromClass({ institutionId, classId, studentId }),
        { classId, studentId, removed: true },
      );
      assert.equal(
        (
          await pool.query(
            'SELECT 1 FROM class_enrollments WHERE class_id=$1',
            [classId],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (await pool.query('SELECT 1 FROM students WHERE id=$1', [studentId]))
          .rowCount,
        1,
      );
      await assert.rejects(
        removeStudentFromClass({ institutionId, classId, studentId }),
        { statusCode: 404 },
      );
      await assert.rejects(
        removeStudentFromClass({
          institutionId,
          classId: closedClassId,
          studentId,
        }),
        { statusCode: 409 },
      );
      assert.equal(
        (
          await pool.query(
            'SELECT 1 FROM class_enrollments WHERE class_id=$1',
            [closedClassId],
          )
        ).rowCount,
        1,
      );
    } finally {
      await pool.end();
      await control.query(`DROP SCHEMA ${schema} CASCADE`);
      await control.end();
    }
  },
);
