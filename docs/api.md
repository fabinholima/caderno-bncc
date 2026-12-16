# API do Caderno BNCC

A API usa sessão HTTP-only e resolve usuário, papel e instituição em cada requisição. As rotas de dados recusam chamadas sem sessão e todas as consultas permanecem limitadas à instituição autenticada.

Autenticação: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/forgot-password` e `POST /api/auth/reset-password`. Administração: `POST /api/invitations`, `POST /api/invitations/accept` e `GET /api/subscription`.

Respostas de sucesso usam `{ "data": ... }`. Erros usam `{ "error": "..." }`; falhas de validação também incluem `issues`.

## Currículo

### Matrizes e descritores do SAEB — Ensino Fundamental

- `GET /api/curriculum/saeb/matrices`
  - filtros opcionais: `subject`, `gradeRange`
- `GET /api/curriculum/saeb/descriptors`
  - filtros opcionais: `matrixId`, `subject`, `gradeRange`

Os descritores do SAEB são armazenados em catálogo próprio e não são tratados
como habilidades curriculares da BNCC. A carga oficial de Língua Portuguesa e
Matemática (5º e 9º anos do Ensino Fundamental e 3ª série do Ensino Médio) pode
ser refeita com `pnpm --filter @caderno/api
import:saeb` após disponibilizar os PDFs do Inep em `work/saeb`.

## Relatório estatístico da turma

- `GET /api/assessment-applications/:id/report`
- `GET /api/assessment-applications/:id/report.csv`
- `GET /api/assessment-applications/:id/report.xlsx`
  - devolve estatísticas atualizadas por aluno, questão, habilidade BNCC,
    competência, descritor SAEB e tópico pedagógico, além de uma lista
    determinística de prioridades abaixo de 60% com quantidade de evidências.
    A análise por questão inclui acertos, erros, respostas em branco e a
    distribuição das marcações A--E. Com ao menos quatro correções, também
    compara os grupos superior e inferior e informa o índice de discriminação
    do item; sem amostra suficiente, o campo permanece explicitamente vazio.
    A questão recebe sinal de revisão quando houver taxa de acerto inferior a
    20%, discriminação negativa, ao menos 25% de respostas em branco ou 60% das
    respostas válidas concentradas em um distrator.
- `POST /api/assessment-applications/:id/report-renders`
  - congela um snapshot JSON versionado e enfileira o PDF ConTeXt.
- `GET /api/report-render-jobs/:id`
  - consulta o andamento da composição.
- `GET /api/report-render-jobs/:id/pdf`
  - baixa o relatório concluído com tabelas e gráficos MetaPost.

## Relatório individual do aluno

- `GET /api/assessment-applications/:applicationId/students/:studentId/report`
  - devolve nota, acertos, erros, respostas em branco, comparação com a média
    da turma e desempenho por habilidade BNCC e descritor SAEB.
- `POST /api/assessment-applications/:applicationId/students/:studentId/report-renders`
  - congela o resultado individual em um snapshot JSON versionado e enfileira
    o PDF ConTeXt. O andamento e o download usam as mesmas rotas de trabalhos
    de relatório listadas acima.
- `GET /api/students/:studentId/progress`
  - consolida todas as aplicações corrigidas do aluno em ordem cronológica,
    calcula média, melhor resultado, resultado atual e evolução em pontos
    percentuais, além do desempenho acumulado por habilidade, competência,
    descritor SAEB e tópico/subtópico pedagógico. Os conteúdos com menor
    percentual aparecem primeiro para orientar a intervenção do professor.

## Estruturas químicas vetoriais

- `POST /api/chemistry/structures/preview`
  - recebe `{ "smiles": "CCO" }`, valida a molécula com RDKit e devolve o
    SMILES canônico e uma prévia SVG monocromática.

O editor mantém lado a lado o recorte PNG/JPEG original e o SVG redesenhado.
O SVG só substitui o original após confirmação explícita do professor. Ao
salvar uma revisão, a API ignora qualquer SVG enviado pelo cliente e o regenera
a partir do SMILES validado. O snapshot da questão conserva o original, o
SMILES canônico, o SVG e o estado de aprovação; o worker materializa somente o
arquivo aprovado dentro da pasta isolada do trabalho ConTeXt. Estruturas ainda
não aprovadas continuam usando a imagem original.

## Importação editorial de provas

O catálogo do ITA pode ser validado sem downloads antes de entrar na fila:

```sh
pnpm --filter @caderno/api import:ita caminho/catalogo.xlsx
```

Para importar, baixar os PDFs e adicionar as extrações à fila, acrescente
`--execute`. O parâmetro `--limit=N` permite iniciar com um lote pequeno. O
importador associa prova e gabarito por ano e fase e ignora URLs já cadastradas.

- `GET /api/exam-imports`
  - lista os trabalhos de importação e os metadados dos PDFs, sem devolver o
    conteúdo binário.
- `POST /api/exam-imports`
  - cadastra instituição, ano, tipo, organização por disciplina, URL de origem,
    situação dos direitos e os documentos `exam` e `answer_key`.

Cada PDF pode ter até 15 MB. A API valida o MIME, a assinatura `%PDF-`, calcula
SHA-256, registra o consumo de armazenamento e conserva os documentos na área
editorial. O estado inicial é `uploaded`; nenhuma questão é criada ou publicada
nesta etapa. Professores só podem marcar direitos como pendentes ou uso interno;
coordenação e administração controlam as decisões de autorização.

- `GET /api/curriculum?subject=Matemática`: árvore de disciplinas, objetos de conhecimento e habilidades. Uma habilidade pode aparecer sob mais de um objeto, conforme a relação oficial da BNCC.
- `GET /api/curriculum/high-school?area=em-area-cnt`: área, competências específicas e habilidades do Ensino Médio. Ciências da Natureza possui 3 competências e 26 habilidades oficiais, sem seriação e sem objetos de conhecimento artificiais.
- `GET /api/curriculum/pedagogical-disciplines`: lista as disciplinas pedagógicas da instituição e suas habilidades selecionadas.
- `GET /api/curriculum/pedagogical-topics?disciplineId=:id`: lista objetos e subtópicos pedagógicos em árvore. Em Química, o catálogo inicial inclui Termoquímica e Eletroquímica com seus respectivos subtópicos.
- `POST /api/curriculum/pedagogical-disciplines`: ativa uma disciplina, por exemplo `{ "name": "Química", "areaSourceKey": "em-area-cnt" }`.
- `PUT /api/curriculum/pedagogical-disciplines/:id/skills`: substitui de forma atômica a seleção de habilidades com `{ "skillIds": ["uuid", "uuid"] }`. A API rejeita habilidades externas à área oficial vinculada.
- `POST /api/curriculum/subjects`: cadastra ou reutiliza disciplina e etapa.
- `POST /api/curriculum/knowledge-objects`: cadastra ou atualiza um objeto.
- `POST /api/curriculum/skills`: cadastra ou atualiza uma habilidade BNCC.

O importador do Ensino Médio confere o catálogo contra a estrutura do PDF oficial:
Linguagens (7 competências, 82 habilidades incluindo `EM13LGG` e `EM13LP`),
Matemática (5 e 43), Ciências da Natureza (3 e 26) e Ciências Humanas e
Sociais Aplicadas (6 e 32). A importação é recusada se os 21 registros de
competências ou os 183 códigos únicos de habilidades estiverem incompletos.

## Questões

- `GET /api/questions`: consulta o banco da instituição. Aceita filtros
  combináveis `q`, `subject`, `knowledgeObjectId`, `sourceInstitution`,
  `sourceYear` e `difficulty` (`easy`, `medium` ou `hard`).
- `GET /api/question-filters`: lista instituições/bancas, anos e níveis
  existentes no acervo da instituição.
- `GET /api/questions/:id`: entrega a revisão atual completa, incluindo alternativas e gabarito.
- `POST /api/questions`: cria a questão e sua revisão 1.
- `POST /api/questions/:id/revisions`: cria uma revisão imutável e passa a apontar a questão para ela.
- `PATCH /api/questions/:id/status`: altera o fluxo editorial entre `draft`, `review`, `approved` e `archived`.
- `DELETE /api/questions/:id`: retira a questão do acervo por arquivamento, preservando revisões já congeladas em provas.
- `POST /api/questions/preview`: compila uma prévia PDF temporária pelo ConTeXt sem gravar a questão.

A prévia permite uma compilação ativa por usuário e respeita o limite global
`PREVIEW_CONCURRENCY` (padrão 2). Quando o limite é alcançado, a API responde
`429` com `Retry-After`, protegendo o servidor contra picos de LuaMetaTeX.

Criar uma nova revisão usa o mesmo corpo de `POST /api/questions`. Avaliações já congeladas preservam o conteúdo anterior em seu snapshot.

## Turmas, alunos e aplicações

- `GET /api/classes` e `POST /api/classes`: lista e cria turmas da instituição.
- `POST /api/students`: cadastra um aluno por matrícula institucional.
- `POST /api/classes/:id/enrollments`: matricula o aluno na turma.
- `POST /api/assessment-applications`: agenda uma avaliação para uma turma.
- `GET /api/assessment-applications/:id`: detalha alunos, versões, estado e downloads individuais.
- `POST /api/assessment-applications/:id/retry`: recoloca somente PDFs com falha na fila.
- `POST /api/assessment-applications/:id/cancel`: cancela uma aplicação ainda agendada e sem cartões enviados.
- `GET /api/assessment-applications/:id/pdf`: reúne, em ordem de chamada, todas as provas individualizadas concluídas em um único PDF para impressão.

Cada versão nova recebe um identificador assinado por `QR_SIGNING_SECRET`. O QR aparece na prova e no cartão-resposta A–E anexado ao PDF, sem expor o nome do aluno.

## Redação

Tabelas na migração `database/106_essay_prompts.sql`. Os PDFs são compilados pelo ConTeXt (texto e vetores, sem rasterizar a página), a partir de `services/renderer/essay-sheet.mjs`.

- `GET /api/essay-prompts`: banco de temas. Filtros: `scope=bank|mine`, `q`, `keyword`, `category`, `institution`, `year`, `status`, `archived=1`.
- `GET /api/essay-prompts/filters`: valores disponíveis para os filtros.
- `POST /api/essay-prompts` e `GET|PUT /api/essay-prompts/:id`: cria, lê e edita um tema com os textos motivadores. O `PUT` exige a `revision` atual e responde 409 se outra pessoa salvou antes.
- `POST /api/essay-prompts/:id/duplicate`: cria uma cópia em rascunho.
- `POST /api/essay-prompts/:id/status`: publica, volta para rascunho ou arquiva.
- `POST /api/essay-sheets/pdf`: gera proposta, folha (`enem-30-v1` ou `linhas-do-tema-v1`) e critérios ENEM opcionais, a partir de um `promptId` ou de um rascunho não salvo. Com `?download=1`, o PDF vem como anexo.
- `GET|POST /api/essay-applications` e `GET|PATCH /api/essay-applications/:id`: aplica um tema a uma turma, congela uma cópia do tema e registra os alunos matriculados.
- `GET /api/essay-applications/:id/sheets.pdf`: a proposta uma vez e uma folha nominal por aluno. Com `studentId`, gera a folha de um aluno só.
- `GET /api/student/essays` e `GET /api/student/essays/:id/proposal.pdf`: propostas liberadas para as turmas do aluno.

Só o autor, a coordenação e a administração alteram um tema. Rascunhos não aparecem para outros professores, e alunos não acessam as rotas de gestão. As colunas de envio, notas por competência e devolutiva em `essay_application_students` ficam reservadas para a correção.

Em desenvolvimento, aponte `CONTEXT_MTXRUN_BIN` e `CONTEXT_SCRIPT` para o `mtxrun` e o `mtx-context.lua` instalados. O teste de integração roda com `ESSAY_TEST_DATABASE_URL`, e `ESSAY_TEST_CONTEXT=1` inclui a compilação dos PDFs.

## Avaliações e PDF

- `GET /api/render-templates`: layouts ConTeXt permitidos.
- `GET /api/assessment-presets`: favoritos do professor autenticado.
- `POST /api/assessment-presets`: cria ou atualiza um favorito pelo nome.
- `DELETE /api/assessment-presets/:id`: exclui um favorito do professor.
- `GET /api/assessments`: avaliações, quantidades de versões, PDFs e correções.
- `GET /api/assessments/:id`: detalhes, snapshots e estado da composição de cada versão.
- `POST /api/assessments`: congela as questões, gera versões e enfileira os PDFs.
- `GET /api/render-jobs/:id`: acompanha a composição.
- `GET /api/render-jobs/:id/prova`: baixa a prova concluída.
- `GET /api/render-jobs/:id/gabarito`: baixa o gabarito concluído.
- `GET /api/render-jobs/:id/gabarito-duplo`: baixa a folha A4 com dois cartões-resposta de alunos (um em cima e outro embaixo). Existe somente quando a montagem usou `gabaritoDuplo: true` em um modelo compacto; em outros casos responde 404.

O corpo de `POST /api/assessments` pode incluir um cabeçalho congelado junto
com a avaliação. O logotipo deve ser PNG ou JPEG, codificado como data URL, e
ter no máximo 400 KB:

```json
{
  "header": {
    "institutionName": "Escola Municipal Paulo Freire",
    "teacherName": "Ana Souza",
    "className": "7º A",
    "term": "2º bimestre",
    "date": "15/09/2026",
    "logoDataUrl": "data:image/png;base64,..."
  }
}
```

A composição aceita somente `plex` (padrão), `heros`, `bonum`, `schola`,
`libertinus`, `dejavu`, `termes`, `pagella`, `adventor` e `latinmodern`. `fontSize` deve ser um número inteiro entre 10 e 16. Esses valores
também ficam congelados no snapshot e são aplicados como
`\\setupbodyfont[fonte,tamanhopt]`.

## Correção automática

`POST /api/card-scans` recebe `imageDataUrl` PNG/JPEG ou PDF de até 6 MB e coloca o arquivo na fila OMR. Todas as páginas de um PDF são processadas de forma independente, permitindo um cartão por página. O frontend também seleciona até 20 arquivos simultaneamente e cria um envio para cada arquivo. `GET /api/card-scans` lista cada página, o aluno identificado pelo QR e as marcações que exigem conferência.

`GET /api/card-scans/:id` abre os dados de revisão e os possíveis alunos. `GET /api/card-scans/:id/image` entrega a página normalizada para conferência. `POST /api/card-scans/:id/retry` repete o OMR e `POST /api/card-scans/:id/confirm` grava o aluno e as respostas confirmadas, recalcula a nota e atualiza os relatórios.

Quando todas as marcações são inequívocas, o worker cria automaticamente uma submissão corrigida contra o gabarito imutável da versão individual. A listagem do cartão passa a informar `submissionId`, `score` e `maxScore`; cartões em revisão não geram nota até a confirmação humana.

`GET /api/assessment-applications/:id/report` consolida a aplicação por aluno, habilidade e competência BNCC. O resumo informa quantidade corrigida, pendente, em revisão e média percentual da turma.

Os sufixos `report.csv` e `report.xlsx` exportam o mesmo retrato estatístico. O CSV usa UTF-8, separador por ponto e vírgula e linhas normalizadas. A pasta de trabalho Excel separa resumo, alunos, questões, habilidades, descritores SAEB, tópicos, competências e prioridades em abas próprias; percentuais são armazenados como números, e questões que exigem revisão recebem destaque.

Questões do Ensino Médio podem informar `pedagogicalTopicId`. A API valida se o subtópico pertence à disciplina e à instituição autenticada e também congela o caminho legível em `knowledgeTopic`, por exemplo `Termoquímica > Lei de Hess`. Esse catálogo permanece separado das competências e habilidades oficiais da BNCC e pode ser usado no filtro `knowledgeTopic` de `GET /api/questions`.

Envie as letras exatamente como aparecem na versão impressa:

```json
POST /api/assessment-versions/:versionId/submissions
{
  "candidate": {
    "name": "Ana Souza",
    "class": "3º A",
    "number": "12"
  },
  "responses": [
    { "questionNumber": 1, "selectedLabels": ["B"] },
    { "questionNumber": 2, "selectedLabels": ["A", "C"] },
    { "questionNumber": 3, "text": "Resposta discursiva" }
  ]
}
```

Questões objetivas recebem pontuação integral apenas quando o conjunto marcado coincide com o gabarito da versão. Discursivas ficam como `pending_manual_review`. Consulte uma correção com `GET /api/submissions/:id` ou liste a turma com `GET /api/assessment-versions/:versionId/submissions`.

## Banco local

Em uma base já criada, aplique as migrações novas em ordem. Para esta etapa:

```bash
psql "$DATABASE_URL" -f database/007_assessment_presets.sql
psql "$DATABASE_URL" -f database/008_bncc_catalog.sql
psql "$DATABASE_URL" -f database/009_high_school_curriculum.sql
psql "$DATABASE_URL" -f database/010_pedagogical_disciplines.sql
psql "$DATABASE_URL" -f database/011_academic_roster.sql
psql "$DATABASE_URL" -f database/012_individual_assessment_applications.sql
psql "$DATABASE_URL" -f database/013_card_scans.sql
psql "$DATABASE_URL" -f database/014_pdf_card_scans.sql
psql "$DATABASE_URL" -f database/015_scan_submissions.sql
psql "$DATABASE_URL" -f database/016_multipage_card_scans.sql
psql "$DATABASE_URL" -f database/017_question_knowledge_topics.sql
psql "$DATABASE_URL" -f database/020_pedagogical_topics.sql
psql "$DATABASE_URL" -f database/012_individual_assessment_applications.sql
```

Numa base nova, `docker compose run --rm migrate` aplica todas as migrações pendentes e as registra em `schema_migrations`.

### Habilidades BNCC do Ensino Médio

Depois de criar as disciplinas pedagógicas, importe o catálogo verificado de
Matemática (`EM13MAT`) e Ciências da Natureza (`EM13CNT`):

```bash
pnpm --filter @caderno/api import:bncc:api
```

O comando valida as contagens oficiais (43 habilidades de Matemática e 26 de
Ciências da Natureza), atualiza competências e habilidades sem duplicação e
vincula `EM13MAT` a Matemática e `EM13CNT` a Física. O vínculo de Física é uma
classificação pedagógica institucional, pois a BNCC organiza essas habilidades
na área integrada de Ciências da Natureza e suas Tecnologias.

### Processador de objetos e subtópicos pedagógicos

Os objetos e subtópicos usados nos filtros são uma camada institucional: o
processador não inventa conteúdo nem altera a árvore normativa da BNCC. Ele
recebe um JSON revisado pela equipe, confere a área oficial (`em-area-*`) e
faz upsert transacional da hierarquia, sem apagar registros que não estejam no
arquivo.

Execute informando o arquivo, a instituição e o usuário responsável:

```bash
pnpm --filter @caderno/api import:pedagogical-topics \
  ./dados/objetos-subtopicos.json <institutionId> <userId>
```

O formato aceito é `version`, seguido de `subjects`; cada disciplina informa
`name`, `stage`, `areaSourceKey` e uma árvore `topics` com `name`, `gradeRange`
e `subtopics`. A série é herdada pelos subtópicos, as chaves são únicas no
arquivo e a área precisa existir no catálogo oficial. A operação é idempotente,
preserva as posições e relações pai/filho e não remove registros existentes.
