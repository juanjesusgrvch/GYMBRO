"use client";

import { Star, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

export function ReviewStars({ gymId, mapsUrl }: { gymId: string; mapsUrl: string }) {
  const [selected, setSelected] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [website, setWebsite] = useState("");
  const openedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const element = dialog.current;
    if (dialogOpen && element && !element.open) element.showModal();
    else if (!dialogOpen && element?.open) element.close();
  }, [dialogOpen]);

  function choose(value: number, button: HTMLButtonElement) {
    setSelected(value);
    clearTimeout(timer.current);
    if (value <= 3) {
      openedAt.current = Date.now();
      setComment(""); setWebsite(""); setSubmitted(false); setError(""); setDialogOpen(true);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.location.assign(mapsUrl);
      return;
    }
    button.animate?.(
      [{ transform: "scale(1)" }, { transform: "scale(1.22)", offset: .55 }, { transform: "scale(1)" }],
      { duration: 250, easing: "ease-out" },
    );
    timer.current = setTimeout(() => window.location.assign(mapsUrl), 260);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitted) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/review-negative-submit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gymId, rating: selected, comment, website, openedAt: openedAt.current }),
      });
      const result = await response.json().catch(() => undefined);
      if (!response.ok) throw new Error(result?.message ?? "No pudimos recibir tu comentario. IntentÃ¡ otra vez.");
      setSubmitted(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No pudimos recibir tu comentario. IntentÃ¡ otra vez.");
    } finally { setBusy(false); }
  }

  function closeDialog() {
    if (busy) return;
    setDialogOpen(false);
  }

  return <>
    <section className="review-glass" aria-label="InvitaciÃ³n a dejar una reseÃ±a">
      <div className="review-stars" role="group" aria-label="CalificaciÃ³n del gimnasio">
        {[1, 2, 3, 4, 5].map((star) => <button key={star} className="review-star" data-lit={star <= selected}
          type="button" aria-label={`${star} ${star === 1 ? "estrella" : "estrellas"}`} aria-pressed={selected === star}
          onClick={(event) => choose(star, event.currentTarget)}>
          <Star aria-hidden size={39} strokeWidth={1.6} />
        </button>)}
      </div>
      {selected > 0 && selected <= 3
        ? <span className="review-maps review-maps-muted">Gracias por contarnos tu experiencia</span>
        : <a className="review-maps" href={mapsUrl} referrerPolicy="no-referrer">DejÃ¡ tu reseÃ±a en Google Maps</a>}
    </section>
    <dialog ref={dialog} className="review-feedback-dialog" aria-labelledby="review-feedback-title"
      onClose={() => setDialogOpen(false)} onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <div className="review-feedback-card">
        <header><div><p className="review-feedback-rating">Tu calificaciÃ³n Â· {selected} de 5 estrellas</p>
          <h2 id="review-feedback-title">{submitted ? "Gracias por ayudarnos" : "Queremos escucharte"}</h2></div>
          <button className="review-feedback-close" type="button" aria-label="Cerrar" disabled={busy} onClick={closeDialog}><X size={20} /></button>
        </header>
        {submitted ? <div className="review-feedback-success" role="status">
          <p>Gracias por tu texto; estaremos mejorando.</p>
          <button className="review-feedback-submit" type="button" onClick={closeDialog}>Cerrar</button>
        </div> : <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="review-feedback-comment">¿Qué podríamos mejorar?</label>
          <textarea id="review-feedback-comment" value={comment} onChange={(event) => setComment(event.target.value)}
            minLength={8} maxLength={1200} rows={5} required disabled={busy}
            placeholder="Contanos cómo fue tu experiencia…" />
          <span className="review-feedback-count">{comment.length}/1200</span>
          <label className="review-honeypot" aria-hidden="true">Dejá este campo vacío
            <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
          </label>
          {error && <p className="review-feedback-error" role="alert">{error}</p>}
          <p className="review-feedback-privacy">Tu comentario se envía de forma privada al gimnasio.</p>
          <button className="review-feedback-submit" type="submit" disabled={busy}>
            {busy ? "Enviando…" : "Enviar comentario"}
          </button>
        </form>}
      </div>
    </dialog>
  </>;
}
