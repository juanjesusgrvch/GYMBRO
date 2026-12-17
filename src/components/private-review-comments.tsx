"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";

type PrivateReviewItem = { id: string; stars: number; comment: string; createdAt: string };
type PrivateReviewPage = { page: number; pageCount: number; total: number; gymName: string; items: PrivateReviewItem[] };

export function PrivateReviewComments({ gymId, token }: { gymId: string; token: string }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PrivateReviewPage>();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch("/api/review-private-public", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({ gymId, token, page }),
    }).then(async (response) => {
      const data = await response.json().catch(() => undefined);
      if (!response.ok || !data) throw new Error(data?.message ?? "No pudimos cargar los comentarios.");
      setResult(data as PrivateReviewPage);
      setExpanded(new Set());
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "No pudimos cargar los comentarios.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [gymId, token, page]);

  return <section className="mx-auto w-full max-w-3xl">
    <header className="mb-8 text-center">
      <p className="mb-2 text-sm font-medium uppercase tracking-[.18em] text-lime-300">{result?.gymName ?? "Reseñas"}</p>
      <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Comentarios privados</h1>
      <p className="mt-2 text-zinc-400">Comentarios privados (1 a 3 estrellas)</p>
    </header>

    {error ? <div role="alert" className="rounded-2xl border border-red-400/25 bg-red-950/30 p-5 text-center text-red-100">{error}</div>
      : loading && !result ? <p className="py-12 text-center text-zinc-400" aria-live="polite">Cargando comentarios…</p>
      : result?.items.length ? <>
        <ul className="grid gap-3">
          {result.items.map((item) => {
            const isExpanded = expanded.has(item.id);
            const isLong = item.comment.length > 160;
            const date = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.createdAt));
            return <li key={item.id} className="rounded-2xl border border-white/10 bg-white/[.04] p-5 shadow-xl shadow-black/10 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
                  <Star size={18} fill="currentColor" aria-hidden="true" /> {item.stars}/5
                </span>
                <time className="text-sm text-zinc-400" dateTime={item.createdAt}>{date}</time>
              </div>
              <p className="whitespace-pre-wrap break-words leading-relaxed text-zinc-100">
                {isLong && !isExpanded ? `${item.comment.slice(0, 160).trimEnd()}…` : item.comment}
                {isLong && <button type="button" className="ml-2 font-medium text-lime-300 underline underline-offset-4 hover:text-lime-200"
                  onClick={() => setExpanded((current) => {
                    const next = new Set(current);
                    if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                    return next;
                  })}>{isExpanded ? "Ver menos" : "Ver más"}</button>}
              </p>
            </li>;
          })}
        </ul>
        <nav className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[.03] px-4 py-3" aria-label="Paginación de comentarios">
          <button type="button" className="rounded-xl border border-white/10 px-4 py-2 text-sm font-medium hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={loading || result.page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</button>
          <span className="text-center text-sm text-zinc-300">Página {result.page} de {result.pageCount}</span>
          <button type="button" className="rounded-xl border border-white/10 px-4 py-2 text-sm font-medium hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={loading || result.page >= result.pageCount} onClick={() => setPage((current) => current + 1)}>Siguiente</button>
        </nav>
      </> : result ? <p className="rounded-2xl border border-white/10 bg-white/[.04] px-5 py-12 text-center text-zinc-300">Todavía no hay comentarios privados.</p> : null}
    {loading && result && <p className="mt-3 text-center text-sm text-zinc-500" aria-live="polite">Actualizando…</p>}
  </section>;
}
