import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Mesmo formato e mesmos parâmetros do QR gerado pelo worker de renderização,
// para que o cartão em folha de dois alunos seja lido como o cartão individual.
const PAYLOAD_PATTERN = /^CBS?1:[0-9a-f-]{36}:[0-9a-f]{20}$/;

/** PNG do QR de identificação do cartão, ou null se o aluno não tem payload. */
export async function zintQrPng(payload) {
  const value = String(payload || '');
  if (!value) return null;
  if (!PAYLOAD_PATTERN.test(value))
    throw new Error('Identificador QR inválido.');
  const directory = await mkdtemp(path.join(tmpdir(), 'caderno-qr-'));
  try {
    const output = path.join(directory, 'qr.png');
    await execFileAsync(
      'zint',
      [
        '--barcode=58',
        `--data=${value}`,
        '--scale=3',
        '--border=2',
        `--output=${output}`,
      ],
      { timeout: 30_000 },
    );
    return await readFile(output);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
