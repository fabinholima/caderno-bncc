# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Professores e coordenadores de escolas, que montam avaliações alinhadas à BNCC, corrigem cartões-resposta e acompanham turmas. Administradores de escola e de rede têm perfis próprios. Alunos têm acesso separado ao portal.

## Product Purpose
A UFAprova ajuda escolas a montar, aplicar e corrigir avaliações alinhadas à BNCC. O produto organiza um banco de questões reutilizável e gera provas em PDF a partir dele. O sucesso é o professor conseguir criar uma prova completa, aplicá-la e obter a correção sem redigitar questões.

## Positioning
Cada questão é uma unidade reutilizável e versionada: enunciado, alternativas, resposta, explicação, pontos e vínculos curriculares ficam no PostgreSQL. Cada avaliação congela um snapshot JSON dessas questões, então uma prova já aplicada não muda quando a questão é editada depois. A correção por cartão-resposta usa o mesmo banco de questões. Um concorrente que copie a tela não copia esse vínculo entre banco, snapshot e correção.

## Operating Context
- O professor monta a prova a partir do banco de questões e gera o PDF pela fila de renderização (ConTeXt/LuaMetaTeX).
- Provas antigas são importadas de PDF por `pdftotext` e `pdftoppm`; PDFs escaneados passam por Tesseract (português e inglês), com revisão humana antes de salvar a questão.
- Cartões-resposta são corrigidos por OCR (OpenCV) em um serviço Python separado.
- Ambiente de desenvolvimento: PostgreSQL via Docker Compose, com migrações aplicadas pelo serviço `migrate`.

## Capabilities and Constraints
- Banco de questões com versionamento, cadastro estruturado e vínculos curriculares (BNCC).
- Montagem de avaliações com snapshot congelado e geração de PDF (prova do aluno, versão do professor ou folha de respostas).
- Importação de questões a partir de PDF, com confirmação obrigatória ao recortar figuras.
- Correção automática de cartões-resposta.
- Gestão escolar: escolas, turmas e acesso por perfil.
- Restrições técnicas: Node 22.13 ou superior, PostgreSQL, e os binários Poppler, Tesseract, ImageMagick e a distribuição ConTeXt para a renderização.
- Em produção, `DEV_AUTH_BYPASS` deve ficar `false`.
- Termos: "questão", "avaliação", "snapshot", "cartão-resposta", "turma".

## Brand Commitments
- Nome público: UFAprova. O nome do repositório (`Caderno — Avaliações BNCC`) é técnico e pode ser diferente do nome exibido ao usuário.

## Evidence on Hand
- `samples/assessment-snapshot.json`: exemplo completo do contrato de snapshot.
- `docs/`: documentação de API, fluxo de avaliação, autenticação, relatórios e publicação.
- `database/`: modelo PostgreSQL com migrações e dados mínimos de desenvolvimento.
- Não há depoimentos, casos de uso ou métricas de clientes documentados. Não invente esses dados.

## Product Principles
- A questão é a unidade reutilizável: editar uma questão não altera provas já aplicadas.
- A avaliação é um snapshot congelado, para que o que foi aplicado seja reproduzível.
- A correção parte do mesmo banco de questões que montou a prova.
- Importação de conteúdo sempre passa por revisão humana antes de ser salva.

## Accessibility & Inclusion
Decisão em aberto: não há compromisso de acessibilidade confirmado (por exemplo, WCAG 2.1 AA). Não defina um padrão sem confirmação do responsável pelo produto.
