// Identificação do aluno no cartão-resposta: o nome, em maiúsculas, vem do
// cadastro da turma (cartões gerados pela aplicação, com QR individual) e o
// aluno só preenche a assinatura. Sem aluno vinculado (PDF da versão), o
// cartão avisa que não está ligado a ninguém em vez de abrir um campo de nome.
// candidatePhoto: null (sem foto) ou { fileName } quando a prova pediu a foto;
// fileName vazio = aluno sem foto cadastrada (fica o espaço "sem foto").
function photoBox(candidatePhoto) {
  if (!candidatePhoto) return '';
  const content = candidatePhoto.fileName
    ? `\\externalfigure[${candidatePhoto.fileName}][width=14mm,height=18.5mm,factor=fit]`
    : '{\\switchtobodyfont[6pt]\\color[darkgray]{sem foto}}';
  return `\\framed[width=15mm,height=19.5mm,offset=.5mm,align={middle,lohi},rulethickness=.4pt]{${content}}\\hskip 4mm`;
}

export function renderAnswerCardStudent({
  candidateName,
  candidatePhoto = null,
}) {
  // Exemplo:   [foto]  FABIO DE SOUZA
  //                    Assinatura: ______________________________
  const photo = candidateName ? photoBox(candidatePhoto) : '';
  const student = candidateName
    ? `{\\tfx\\bold{\\WORD{${candidateName}}}}`
    : `{\\tfx\\color[darkgray]{Cartão sem aluno vinculado. Os cartões com o nome de cada aluno são gerados na aplicação da turma.}}`;
  const lines = `\\dontleavehmode\\hbox to \\hsize{${student}\\hss}\\par
\\blank[3mm]
\\dontleavehmode\\hbox to \\hsize{{\\tfx\\bold{Assinatura:}}\\hskip 2mm\\leaders\\hrule height .4pt\\hfill}`;
  if (!photo)
    return `\\framed[width=\\textwidth,frame=on,rulethickness=.6pt,offset=2.5mm,align=normal]{%
${lines}}`;
  // Com foto: foto à esquerda; nome e assinatura ao lado, centralizados na altura.
  return `\\framed[width=\\textwidth,frame=on,rulethickness=.6pt,offset=2.5mm,align=normal]{%
\\dontleavehmode\\hbox to \\hsize{${photo}\\vbox to 19.5mm{\\hsize=\\dimexpr\\textwidth-29mm\\relax\\vfil
${lines}
\\vfil}\\hss}}`;
}

// QR do cartão: mesmo tamanho em todos os modelos de cartão (simulado, prova
// básica e certo/errado), para o leitor encontrar o código sempre no mesmo lugar.
const ANSWER_CARD_QR_MM = 24;

export function renderAnswerCardHeader({
  institution,
  title,
  grade,
  candidateName,
  candidatePhoto = null,
  qrFileName = '',
}) {
  const qr = qrFileName
    ? `\\externalfigure[${qrFileName}][width=${ANSWER_CARD_QR_MM}mm,height=${ANSWER_CARD_QR_MM}mm]`
    : '';
  return `\\dontleavehmode\\hbox to \\hsize{
\\framed[width=\\dimexpr\\textwidth-28mm\\relax,height=26mm,frame=off,align={middle,lohi}]{
  {\\tfa\\bold{CARTÃO-RESPOSTA}}\\par
  \\blank[.5mm]
  {\\tfx\\bold{${institution}}}\\par
  \\blank[.5mm]
  {\\switchtobodyfont[8pt]${title} · ${grade}}
}\\hfill
\\framed[width=26mm,height=26mm,frame=off,align={middle,lohi}]{${qr}}}
\\blank[small]
${renderAnswerCardStudent({ candidateName, candidatePhoto })}`;
}
