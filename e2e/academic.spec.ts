import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const databaseUrl =
  process.env.DATABASE_URL ||
  'postgresql://caderno:caderno_test@localhost:5432/caderno_test';

// Gestão Acadêmica: painel de indicadores e ciclo de vida do ano letivo,
// contra a API e o banco locais (sem dados simulados no frontend).
test.describe('gestão acadêmica', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/portal');
    await expect(page.getByRole('heading', { name: /^Olá/ })).toBeVisible();
    await page
      .locator('aside')
      .getByRole('button', { name: /^Turmas e alunos/ })
      .click();
  });

  test('painel mostra indicadores reais e as pendências', async ({ page }) => {
    await page.getByRole('tab', { name: 'Painel' }).click();
    await expect(page.getByRole('tab', { name: 'Painel' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(
      page.getByRole('heading', { name: 'Turmas e alunos', level: 1 }),
    ).toBeVisible();
    await expect(page.getByText('Matrículas ativas')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Pendências acadêmicas' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Matrículas por ano letivo' }),
    ).toBeVisible();
  });

  test('cadastra, ativa, arquiva, reabre e exclui um ano letivo', async ({
    page,
  }) => {
    await page.getByRole('tab', { name: 'Anos letivos' }).click();
    const year = String(2090 + Math.floor(Math.random() * 9));
    await page.getByLabel('Ano', { exact: true }).first().fill(year);
    await page.getByRole('button', { name: 'Cadastrar', exact: true }).click();
    await expect(
      page.getByText(`Ano letivo ${year} cadastrado em planejamento.`),
    ).toBeVisible();

    const card = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: year }) });
    await expect(card.getByText('Planejamento')).toBeVisible();
    await card.getByRole('button', { name: 'Ativar' }).click();
    await expect(card.getByText('Ativo', { exact: true })).toBeVisible();

    // Filtro por situação esconde o ano ativo.
    await page.locator('#years-filter-status').selectOption('archived');
    await expect(card).toHaveCount(0);
    await page.getByRole('button', { name: 'Limpar filtros' }).click();

    page.once('dialog', (dialog) => dialog.accept('Teste automatizado'));
    await card.getByRole('button', { name: 'Arquivar' }).click();
    await expect(card.getByText('Arquivado', { exact: true })).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept('Reabertura de teste'));
    await card.getByRole('button', { name: 'Reabrir' }).click();
    await expect(card.getByText('Ativo', { exact: true })).toBeVisible();

    // A exclusão pede confirmação na janela do próprio app.
    await card.getByRole('button', { name: 'Excluir' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Excluir' })
      .click();
    await expect(page.getByText(`Ano letivo ${year} excluído.`)).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('arquiva, desarquiva e exclui uma turma', async ({ page }) => {
    await page.getByRole('tab', { name: 'Turmas', exact: true }).click();
    const name = `Turma ${Date.now()}`;
    await page.getByRole('button', { name: 'Nova turma' }).click();
    await page.getByLabel('Nome da turma').fill(name);
    await page.getByLabel('Etapa de ensino').fill('Ensino Médio');
    await page.getByRole('button', { name: 'Criar turma' }).click();
    const card = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name }) });
    const confirm = (label: string) =>
      page
        .getByRole('alertdialog')
        .getByRole('button', { name: label })
        .click();

    await card.getByRole('button', { name: 'Arquivar turma' }).click();
    await confirm('Arquivar');
    await expect(card).toHaveCount(0);
    await page.getByRole('button', { name: /^Arquivadas/ }).click();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Desarquivar turma' }).click();
    await expect(card).toHaveCount(0);

    await page.getByRole('button', { name: 'Ver turmas ativas' }).click();
    await card.getByRole('button', { name: 'Excluir turma' }).click();
    await confirm('Excluir');
    await expect(page.getByText(`A turma ${name} foi excluída.`)).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('exclui turmas com prova e com redação sem perder o histórico', async ({
    page,
  }) => {
    const names = JSON.parse(
      execFileSync('node', ['services/api/e2e-class-history.mjs'], {
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: databaseUrl },
      }),
    ) as Record<
      'examClass' | 'exam' | 'essayClass' | 'essay' | 'student',
      string
    >;
    await page.reload();
    const sidebar = page.locator('aside');
    const openClasses = async () => {
      await sidebar.getByRole('button', { name: /^Turmas e alunos/ }).click();
      await page.getByRole('tab', { name: 'Turmas', exact: true }).click();
    };
    await openClasses();
    for (const name of [names.examClass, names.essayClass]) {
      const card = page
        .locator('article')
        .filter({ has: page.getByRole('heading', { name }) });
      await expect(card.getByText('1 alunos')).toBeVisible();
      await card.getByRole('button', { name: 'Excluir turma' }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('continuam guardadas');
      await dialog.getByRole('button', { name: 'Excluir' }).click();
      await expect(
        page.getByText(
          `A turma ${name} foi excluída. As provas, notas e os cadastros dos alunos foram preservados.`,
        ),
      ).toBeVisible();
      await expect(card).toHaveCount(0);
    }

    // Continuam fora das listas depois de recarregar, inclusive das arquivadas.
    await page.reload();
    await openClasses();
    await page.getByRole('button', { name: /^Arquivadas/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Turmas arquivadas' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: names.examClass }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: names.essayClass }),
    ).toHaveCount(0);

    // O aluno, a prova corrigida com a nota e a redação continuam acessíveis.
    await page.getByRole('tab', { name: 'Alunos', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Buscar aluno em todas as turmas' })
      .fill(names.student);
    await expect(
      page.getByRole('list', { name: 'Alunos encontrados' }),
    ).toContainText(`${names.student}sem turma`);
    await sidebar.getByRole('button', { name: 'Diagnosticar' }).click();
    const exam = page.getByRole('button', {
      name: `${names.exam}, ${names.examClass}: corrigida, 1 de 1 corrigidos`,
    });
    await exam.click();
    await page.getByRole('tab', { name: 'Alunos (1)' }).click();
    await expect(
      page.getByRole('row').filter({ hasText: names.student }).first(),
    ).toContainText('100%');
    const history = sidebar.getByRole('button', { name: 'Histórico' });
    if (!(await history.isVisible()))
      await sidebar
        .getByRole('button', { name: 'Redação', exact: true })
        .click();
    await history.click();
    await page.getByRole('button', { name: new RegExp(names.essay) }).click();
    await expect(page.getByText(names.student).first()).toBeVisible();
  });
});
