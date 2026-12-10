const templatesWithAnswerCardOnLastPage = new Set([
  'basicexam-v1',
  'certo-errado-v1',
  'simulado-v1',
  'caderno-duas-colunas-v1',
]);

export function hasSeparateFinalAnswerCard(templateVersion) {
  return templatesWithAnswerCardOnLastPage.has(
    templateVersion || 'basicexam-v1',
  );
}

// Layouts compactos (A–E e C/E): o cartão fica no topo da primeira página.
const templatesWithAnswerCardOnFirstPage = new Set([
  'compacto-10-v1',
  'compacto-30-v1',
  'compacto-50-v1',
  'certo-errado-10-v1',
]);

/** Página (1..pageCount) que contém o cartão-resposta, ou null se o layout não
 * tiver cartão identificável. */
export function answerCardPageNumber(templateVersion, pageCount) {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) return null;
  if (templatesWithAnswerCardOnFirstPage.has(templateVersion)) return 1;
  if (hasSeparateFinalAnswerCard(templateVersion)) return pageCount;
  return null;
}

/** Últimas páginas da prova sem o cartão-resposta. Nos layouts com cartão
 * na última página, o lote de provas para antes dele (os cartões têm lote
 * próprio). Nos compactos, o cartão divide a primeira página e fica. */
export function examPagesWithoutAnswerCard(templateVersion, pageCount) {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) return null;
  if (
    !templatesWithAnswerCardOnFirstPage.has(templateVersion) &&
    hasSeparateFinalAnswerCard(templateVersion) &&
    pageCount > 1
  )
    return pageCount - 1;
  return pageCount;
}

export function selectFinalAnswerCardPage(fileNames, prefix) {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pagePattern = new RegExp(`^${escapedPrefix}(\\d+)\\.pdf$`);
  const pages = fileNames
    .map((fileName) => ({
      fileName,
      pageNumber: Number(pagePattern.exec(fileName)?.[1]),
    }))
    .filter((page) => Number.isInteger(page.pageNumber) && page.pageNumber > 0)
    .sort((a, b) => b.pageNumber - a.pageNumber);
  return pages[0]?.fileName ?? null;
}

export function parsePdfPageCount(pdfInfoOutput) {
  const match = /^Pages:\s+(\d+)\s*$/m.exec(pdfInfoOutput);
  const pageCount = Number(match?.[1]);
  return Number.isSafeInteger(pageCount) && pageCount > 0 ? pageCount : null;
}
