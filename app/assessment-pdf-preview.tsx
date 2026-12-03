'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
export function AssessmentPdfPreview({
  apiUrl,
  jobId,
  code,
}: {
  apiUrl: string;
  jobId: string;
  code: string;
}) {
  const [urls, setUrls] = useState<string[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const created: string[] = [];
    Promise.all(
      ['prova', 'gabarito'].map(async (kind) => {
        const r = await apiFetch(`${apiUrl}/api/render-jobs/${jobId}/${kind}`);
        if (!r.ok) throw new Error('Falha ao carregar a prévia.');
        const blob = await r.blob();
        if (!active) return '';
        const url = URL.createObjectURL(blob);
        created.push(url);
        return url;
      }),
    )
      .then((result) => {
        if (active) setUrls(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [apiUrl, jobId]);
  return (
    <article className="space-y-3 rounded-xl border bg-white p-4">
      <h3 className="font-bold">Versão {code}</h3>
      {error && <p role="alert">{error}</p>}
      {urls.length > 0 && (
        <ul className="flex flex-wrap gap-3 text-sm">
          {urls.map((url, index) => (
            <li key={url}>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center rounded-md border border-blue-200 px-3 py-2 font-semibold text-blue-700 hover:bg-blue-50"
              >
                Abrir {index ? 'gabarito' : 'prova'} (PDF)
              </a>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
