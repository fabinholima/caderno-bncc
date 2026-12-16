'use client';
import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '@/lib/api-client';
import { isCompactTemplate } from '@/lib/compact-assessment.mjs';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
type Assignment = {
  id: string;
  studentName: string;
  versionCode: string;
  renderStatus?: string;
  status?: string;
  error?: string | null;
};
type BatchKind = 'answer-cards' | 'exams';
type CardLayout = 'uma' | 'duas';
const batchFileNames: Record<BatchKind, string> = {
  exams: 'provas-da-turma.pdf',
  'answer-cards': 'cartoes-resposta-da-turma.pdf',
};
const applicationStatusLabel: Record<string, string> = {
  queued: 'Na fila',
  completed: 'PDF pronto',
  failed: 'Falhou',
};
export function AssessmentApplicationStep({
  apiUrl,
  assessmentId,
}: {
  apiUrl: string;
  assessmentId: string;
}) {
  const [classes, setClasses] = useState<
      Array<{
        id: string;
        name: string;
        grade?: string;
        schoolYear?: number;
        students?: number;
        schoolName?: string | null;
      }>
    >([]),
    [classId, setClassId] = useState('');
  const [students, setStudents] = useState<Array<{ id: string; name: string }>>(
      [],
    ),
    [selected, setSelected] = useState<string[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState('');
  // Prévia do lote: o mesmo PDF que seria baixado, aberto na própria tela.
  const [preview, setPreview] = useState<{
    kind: BatchKind;
    layout: CardLayout;
    url: string;
  } | null>(null);
  // Cartões-resposta: uma folha por aluno, ou duas folhas de alunos por A4 (modelos compactos).
  const [cardLayout, setCardLayout] = useState<CardLayout>('uma');
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  const [application, setApplication] = useState<{
      id: string;
      reused?: boolean;
      template?: string | null;
      assignments: Assignment[];
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useCallback(
    async <T,>(path: string, options?: RequestInit): Promise<T> => {
      const r = await apiFetch(`${apiUrl}/api/${path}`, options);
      const b = (await r.json()) as { data: T; error?: string };
      if (!r.ok)
        throw new Error(b.error || 'Não foi possível concluir a operação.');
      return b.data;
    },
    [apiUrl],
  );
  useEffect(() => {
    let active = true;
    request<typeof classes>('classes')
      .then((data) => {
        if (active) setClasses(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request]);
  useEffect(() => {
    let active = true;
    if (classId)
      request<typeof students>(`classes/${classId}/students`)
        .then((data) => {
          if (active) {
            setStudents(data);
            setSelected(data.map((s: { id: string }) => s.id));
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [classId, request]);
  useEffect(() => {
    if (
      !application ||
      application.assignments.every((a) =>
        ['completed', 'failed'].includes(a.renderStatus || a.status || ''),
      )
    )
      return;
    const timer = setTimeout(
      () =>
        request<typeof application>(`assessment-applications/${application.id}`)
          .then(setApplication)
          .catch((e) => setError(e.message)),
      2000,
    );
    return () => clearTimeout(timer);
  }, [application, request]);
  async function create() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<NonNullable<typeof application>>(
        'assessment-applications',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ assessmentId, classId, studentIds: selected }),
        },
      );
      setApplication(result);
      if (result.reused)
        setNotice(
          'Esta avaliação já estava aplicada a esta turma. Mantivemos a mesma aplicação e retomamos os PDFs pendentes.',
        );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  // Provas completas ou só a página do cartão de cada aluno, num PDF da turma.
  async function fetchBatch(kind: BatchKind, layout: CardLayout = 'uma') {
    if (!application) return null;
    const query =
      kind === 'answer-cards' && layout === 'duas' ? '?layout=duas' : '';
    const r = await apiFetch(
      `${apiUrl}/api/assessment-applications/${application.id}/${kind === 'exams' ? 'pdf' : 'answer-cards.pdf'}${query}`,
    );
    if (!r.ok) {
      const body = (await r.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(body?.error || 'Não foi possível baixar o lote.');
    }
    const file = await r.blob();
    if (!file.size)
      throw new Error('O arquivo do lote veio vazio. Tente novamente.');
    const warning = r.headers.get('x-batch-warning');
    if (warning) setNotice(decodeURIComponent(warning));
    return URL.createObjectURL(file);
  }
  function saveBatch(kind: BatchKind, url: string) {
    const a = document.createElement('a');
    a.href = url;
    a.download = batchFileNames[kind];
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  async function download(kind: BatchKind = 'answer-cards') {
    const layout: CardLayout = kind === 'answer-cards' ? cardLayout : 'uma';
    if (preview?.kind === kind && preview.layout === layout)
      return saveBatch(kind, preview.url);
    setDownloading(true);
    setError('');
    try {
      const url = await fetchBatch(kind, layout);
      if (!url) return;
      saveBatch(kind, url);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(String(e));
    } finally {
      setDownloading(false);
    }
  }
  async function openPreview(kind: BatchKind) {
    const layout: CardLayout = kind === 'answer-cards' ? cardLayout : 'uma';
    setDownloading(true);
    setError('');
    try {
      const url = await fetchBatch(kind, layout);
      if (url) setPreview({ kind, layout, url });
    } catch (e) {
      setError(String(e));
    } finally {
      setDownloading(false);
    }
  }
  return (
    <section className="space-y-4 rounded-xl border bg-white p-5">
      <h2 className="text-xl font-bold">Aplicar à turma</h2>
      <p>
        Os cartões personalizados vinculam cada aluno, aplicação e versão por QR
        code. Use estes arquivos na impressão e na correção pelo celular.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}
      {notice && (
        <output className="block rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          {notice}
        </output>
      )}
      {!application ? (
        <>
          <div className="grid gap-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-[minmax(220px,.8fr)_minmax(0,1.2fr)]">
            <div>
              <label
                className="block text-sm font-semibold text-slate-800"
                htmlFor="application-class"
              >
                Turma e escola
              </label>
              <NativeSelect
                id="application-class"
                aria-label="Turma da aplicação"
                className="mt-2 [&>select]:h-11 w-full"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setStudents([]);
                  setSelected([]);
                  setError('');
                  setNotice('');
                }}
              >
                <option value="">Selecione a turma</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.grade ? ` · ${c.grade}` : ''}
                    {c.schoolYear ? ` · ${c.schoolYear}` : ''}
                    {c.schoolName ? ` · ${c.schoolName}` : ''}
                  </option>
                ))}
              </NativeSelect>
              {classId && (
                <p className="mt-2 text-xs text-slate-500">
                  A lista mostra estudantes ativos matriculados na turma
                  escolhida.
                </p>
              )}
            </div>
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800">
                  Estudantes da aplicação
                </p>
                <span className="text-xs text-slate-500">
                  {selected.length} de {students.length} selecionados
                </span>
              </div>
              {classId ? (
                students.length ? (
                  <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white p-2">
                    <label className="flex cursor-pointer items-center gap-3 rounded-md border-b border-slate-100 px-2 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="size-4 accent-blue-700"
                        checked={selected.length === students.length}
                        ref={(input) => {
                          if (input)
                            input.indeterminate =
                              selected.length > 0 &&
                              selected.length < students.length;
                        }}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked ? students.map((s) => s.id) : [],
                          )
                        }
                      />
                      <span>
                        {selected.length === students.length
                          ? 'Desmarcar todos'
                          : 'Selecionar todos'}
                      </span>
                    </label>
                    {students.map((s) => (
                      <label
                        key={s.id}
                        className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          className="size-4 accent-blue-700"
                          checked={selected.includes(s.id)}
                          onChange={(e) =>
                            setSelected((ids) =>
                              e.target.checked
                                ? [...ids, s.id]
                                : ids.filter((id) => id !== s.id),
                            )
                          }
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {s.name}
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
                    Esta turma ainda não tem estudantes ativos matriculados.
                  </p>
                )
              ) : (
                <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
                  Selecione uma turma para conferir os estudantes.
                </p>
              )}
            </div>
          </div>
          <Button
            disabled={busy || !classId || !selected.length}
            onClick={create}
          >
            {busy
              ? 'Preparando…'
              : `Gerar cartões para ${selected.length} alunos`}
          </Button>
        </>
      ) : (
        <>
          <p>Aplicação criada para a turma.</p>
          {application.assignments.map((a) => (
            <p key={a.id}>
              {a.studentName} · Versão {a.versionCode} ·{' '}
              {applicationStatusLabel[a.renderStatus || a.status || ''] ??
                'Processando'}
              {a.error && (
                <span className="mt-1 block max-h-48 overflow-auto text-xs break-words whitespace-pre-wrap text-rose-700">
                  {a.error}
                </span>
              )}
            </p>
          ))}
          {(() => {
            const ready = application.assignments.every(
              (a) => a.renderStatus === 'completed',
            );
            return (
              <div className="space-y-3">
                {!ready && (
                  <p className="text-xs text-slate-500">
                    Os downloads ficam disponíveis quando todos os PDFs
                    estiverem prontos.
                  </p>
                )}
                {isCompactTemplate(application.template ?? '') && (
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={cardLayout === 'duas'}
                      disabled={downloading}
                      onChange={(event) =>
                        setCardLayout(event.target.checked ? 'duas' : 'uma')
                      }
                    />
                    <span>
                      Duas folhas de alunos por A4 (cartão de cima e de baixo,
                      cada um com nome e QR)
                    </span>
                  </label>
                )}
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>button]:h-auto [&>button]:min-h-10 [&>button]:py-2 [&>button]:whitespace-normal [&>button]:text-center">
                  <Button
                    variant="outline"
                    disabled={downloading || !ready}
                    onClick={() => void openPreview('exams')}
                  >
                    Pré-visualizar provas
                  </Button>
                  <Button
                    disabled={downloading || !ready}
                    onClick={() => void download('exams')}
                  >
                    {downloading ? 'Preparando…' : 'Baixar provas em lote'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={downloading || !ready}
                    onClick={() => void openPreview('answer-cards')}
                  >
                    Pré-visualizar cartões
                  </Button>
                  <Button
                    disabled={downloading || !ready}
                    onClick={() => void download('answer-cards')}
                  >
                    Baixar cartões-resposta em lote
                  </Button>
                </div>
                {preview && (
                  <div className="space-y-2 rounded-lg border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">
                        Prévia:{' '}
                        {preview.kind === 'exams'
                          ? 'provas da turma'
                          : 'cartões-resposta da turma'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={() => saveBatch(preview.kind, preview.url)}
                        >
                          Baixar este PDF
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPreview(null)}
                        >
                          Fechar prévia
                        </Button>
                      </div>
                    </div>
                    <iframe
                      title={
                        preview.kind === 'exams'
                          ? 'Prévia das provas da turma'
                          : 'Prévia dos cartões-resposta da turma'
                      }
                      src={preview.url}
                      className="h-[70vh] min-h-[420px] w-full rounded border"
                    />
                  </div>
                )}
              </div>
            );
          })()}
          <p>
            Abra a área de correção pelo celular e selecione esta aplicação para
            fotografar os cartões.
          </p>
        </>
      )}
    </section>
  );
}
