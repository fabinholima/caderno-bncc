-- Arquivar turma: sai das listas (archived_at) e pode voltar.
-- Excluir turma com provas ou redações: também sai da lista de arquivadas
-- (deleted_at), mas a linha continua no banco para preservar notas e respostas.
ALTER TABLE classes ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_deleted_archived_check;
ALTER TABLE classes ADD CONSTRAINT classes_deleted_archived_check
  CHECK (deleted_at IS NULL OR archived_at IS NOT NULL);

-- O nome fica livre para uma nova turma no mesmo ano.
CREATE UNIQUE INDEX IF NOT EXISTS classes_institution_name_year_active_idx
  ON classes(institution_id, name, school_year) WHERE archived_at IS NULL;
ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_institution_id_name_school_year_key;
