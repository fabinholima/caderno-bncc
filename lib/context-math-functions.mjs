// Funções trigonométricas na grafia brasileira para o ConTeXt/LuaMetaTeX.
// Com \mainlanguage[pt] o ConTeXt já escreve \sin como "sen", mas \tan sai
// "tan"; aqui ele passa a "tg" (e cotg, cossec, arcsen, arctg). Também cria
// \sen, \tg etc. e um \operatorname compatível com o LaTeX, que o ConTeXt não
// define: sem ele, \operatorname{sen} interrompe a compilação da prova.
export const portugueseMathFunctions = String.raw`\setupmathlabeltext[pt][tan=tg,cot=cotg,csc=cossec,arcsin=arcsen,arctan=arctg]
\definemathfunction[sen]
\definemathfunction[tg]
\definemathfunction[cotg]
\definemathfunction[cossec]
\definemathfunction[arcsen]
\definemathfunction[arctg]
\setupmathlabeltext[pt][sen=sen,tg=tg,cotg=cotg,cossec=cossec,arcsen=arcsen,arctg=arctg]
\ifdefined\operatorname\else
  \protected\def\CadernoOperatorName#1{\mathop{\mathrm{#1}}\nolimits}
  \protected\def\operatorname#1#{\CadernoOperatorName}
\fi`;

export const portugueseMathFunctionCommands = [
  'operatorname',
  'sen',
  'tg',
  'cotg',
  'cossec',
  'arcsen',
  'arctg',
  'cot',
  'csc',
  'sec',
  'arcsin',
  'arccos',
  'arctan',
];
