export type RichTextNode =
  | { type: 'paragraph'; text: string }
  | { type: 'romanList'; items: string[] }
  | { type: 'math'; tex: string }
  | { type: 'contextFormula'; code: string }
  | { type: 'contextInline'; code: string }
  | { type: 'chemical'; formula: string }
  | {
      type: 'thermochemicalEquation';
      equation: string;
      temperature: string;
      enthalpy: string;
    }
  | {
      type: 'chemicalStructure';
      preset: 'benzene' | 'cyclohexane';
      caption?: string;
    }
  | {
      type: 'chemicalStructure';
      smiles: string;
      caption?: string;
      approved: boolean;
      originalDataUrl?: string;
      svgDataUrl?: string;
      fileName?: string;
    }
  | {
      type: 'image';
      dataUrl?: string;
      fileName?: string;
      alt: string;
      caption?: string;
    }
  | { type: 'metapost'; code: string };

export type AssessmentQuestionSnapshot = {
  id: string;
  sourceQuestionId: string;
  sourceRevision: number;
  number: number;
  type:
    | 'single_choice'
    | 'multiple_choice'
    | 'true_false'
    | 'short_answer'
    | 'essay';
  source: { institution: string; year: number };
  difficulty: 'easy' | 'medium' | 'hard';
  /** Texto-base impresso uma vez antes do grupo (ver `sharedTexts`). */
  sharedTextId?: string;
  statement: RichTextNode[];
  alternatives: Array<{
    stableKey: string;
    label: string;
    content: RichTextNode[];
  }>;
  answer: { correctStableKeys: string[]; explanation?: RichTextNode[] };
  points: number;
  skills: Array<{ code: string; primary: boolean }>;
  saebDescriptors?: Array<{
    code: string;
    description: string;
    topic: string;
    primary: boolean;
  }>;
};

export type AssessmentRenderContract = {
  schemaVersion: '1.0';
  assessment: {
    id: string;
    title: string;
    subject: string;
    grade: string;
    instructions: string[];
    header?: {
      institutionName: string;
      teacherName: string;
      className: string;
      term: string;
      date: string;
      transcriptionPhrase?: string;
    };
  };
  institution: {
    id: string;
    name: string;
    logoAssetId?: string;
    logoDataUrl?: string;
    logoFileName?: string;
  };
  version: { id: string; code: string; seed: number; generatedAt: string };
  candidateFields: Array<'name' | 'class' | 'number' | 'date'>;
  sections: Array<{
    id: string;
    title: string;
    subject: string;
    columns: 1 | 2;
    startOnNewPage: boolean;
    questions: AssessmentQuestionSnapshot[];
  }>;
  questions: AssessmentQuestionSnapshot[];
  sharedTexts?: Array<{
    id: string;
    title: string;
    source: string;
    content: RichTextNode[];
    /** Cada linha cadastrada vira uma linha impressa (\startlines). */
    keepLineBreaks?: boolean;
    /** Linhas numeradas; o texto sai em largura total. */
    lineNumbering?: boolean;
    /** Largura total nas seções de duas colunas (cadastro ou montagem). */
    fullWidth?: boolean;
  }>;
  totals: { points: number; questions: number };
  render: {
    locale: 'pt-BR';
    paper: 'A4' | 'A5';
    mode: 'student' | 'answer-key';
    template: string;
    font:
      | 'plex'
      | 'heros'
      | 'bonum'
      | 'schola'
      | 'libertinus'
      | 'dejavu'
      | 'termes'
      | 'pagella'
      | 'adventor'
      | 'latinmodern';
    fontSize: number;
    showBnccSkills?: boolean;
    showSaebDescriptors?: boolean;
    showStudentPhoto?: boolean;
    gabaritoDuplo?: boolean;
    includePeriodicTable?: boolean;
    includePhysicalConstants?: boolean;
  };
};
