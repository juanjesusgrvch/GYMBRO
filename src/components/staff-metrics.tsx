"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, CalendarCheck, CalendarDays, CalendarRange, ChartNoAxesColumnIncreasing, MapPin, MessageSquareText, MessageSquareWarning, Star, UsersRound } from "lucide-react";
import { errorMessage } from "@/lib/api";
import type { AdminData, GymMetrics, NegativeReviewPage, TrainingPlan } from "@/lib/models";
import type { ReviewSettings } from "@/lib/reviews";
import { DashboardDialog, cents, money } from "./dashboard-fields";
import { ReviewManagement } from "./review-settings";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";
import { HaloSelectField } from "./ui/halo-select-field";

export function Metrics({ data, refresh, canManageReviews, openMembers }: {
  data: AdminData; refresh: () => Promise<void>; canManageReviews: boolean; openMembers: () => void;
}) {
  const api = useStaffApi();
  const [metrics, setMetrics] = useState<GymMetrics>();
  const [maps, setMaps] = useState("");
  const [error, setError] = useState("");
  const [showPlans, setShowPlans] = useState(false);
  const [showAges, setShowAges] = useState(false);
  const [showNegativeReviews, setShowNegativeReviews] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([api<GymMetrics>("metrics"), api<ReviewSettings>("review-settings")]).then(([result, review]) => {
      if (active) { setMetrics(result); setMaps(review.mapsUrl); }
    }).catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api, revision]);

  return <>
    <div className="desk-heading metrics-heading"><h2>Indicadores del gimnasio</h2><div className="staff-key-actions">
      <button className="button button-primary" type="button" onClick={() => setShowPlans(true)}>Configurar planes</button>
      <button className="button button-secondary" type="button" onClick={() => {
        setError("");
        setRevision(revision + 1);
        void refresh().catch((reason) => setError(errorMessage(reason)));
      }}>Actualizar</button></div></div>
    {error && <Notice>{error}</Notice>}
    <section className="metrics-cards module-accent-metrics" aria-label="Resumen de indicadores">
      <article className="metric-card"><CalendarCheck aria-hidden /><span>Asistencias hoy</span><strong>{data.visits.day.toLocaleString("es-AR")}</strong></article>
      <article className="metric-card"><CalendarDays aria-hidden /><span>Asistencias del mes</span><strong>{data.visits.month.toLocaleString("es-AR")}</strong></article>
      <button className="metric-card metric-action" type="button" onClick={openMembers}>
        <UsersRound aria-hidden /><span>Socios registrados</span><strong>{metrics?.total.toLocaleString("es-AR") ?? "—"}</strong><ArrowUpRight aria-hidden />
      </button>
      <button className="metric-card metric-action" type="button" disabled={!metrics} onClick={() => setShowAges(true)}>
        <ChartNoAxesColumnIncreasing aria-hidden /><span>Análisis de edad</span><ArrowUpRight aria-hidden />
      </button>
      {maps ? <a className="metric-card metric-action" href={maps} target="_blank" rel="noopener noreferrer">
        <MapPin aria-hidden /><span>Ver reseñas de Google Maps</span><ArrowUpRight aria-hidden />
      </a> : <button className="metric-card metric-action" type="button" disabled>
        <MapPin aria-hidden /><span>Ver reseñas de Google Maps</span>
      </button>}
      <button className="metric-card metric-action" type="button" onClick={() => setShowNegativeReviews(true)}>
        <MessageSquareText aria-hidden /><span>Comentarios privados</span><strong>Ver comentarios</strong><ArrowUpRight aria-hidden />
      </button>
    </section>
    {canManageReviews && <ReviewManagement onSaved={(review) => setMaps(review.mapsUrl)} />}
    {showPlans && <PlansDialog close={() => setShowPlans(false)} />}
    {showAges && metrics && <DashboardDialog title="Análisis de edad" close={() => setShowAges(false)}><AgePyramid ages={metrics.ages} /></DashboardDialog>}
    {showNegativeReviews && <NegativeReviewsDialog api={api} close={() => setShowNegativeReviews(false)} />}
  </>;
}

function NegativeReviewsDialog({ api, close }: { api: ReturnType<typeof useStaffApi>; close: () => void }) {
  const [page, setPage] = useState<NegativeReviewPage>();
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<(string | undefined)[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setPage(undefined); setError("");
    void api<NegativeReviewPage>("negative-reviews", { cursor }).then((result) => {
      if (active) setPage(result);
    }).catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api, attempt, cursor]);
  return <DashboardDialog title="Comentarios privados" contentClassName="private-reviews-dialog" leading={<span className="dialog-leading-badge"><MessageSquareWarning size={19} aria-hidden /></span>} close={close}>
    <p className="muted">Opiniones de 1 a 3 estrellas recibidas en la página de reseñas.</p>
    {error && <Notice>{error}</Notice>}
    {!page && !error && <Loading />}
    {page && (page.rows.length ? <ul className="negative-review-list">
      {page.rows.map((item) => <li key={item.id}>
        <div><strong className="private-review-rating"><Star size={15} fill="currentColor" aria-hidden /> {item.rating}/5</strong>
          <time dateTime={item.createdAt}>{new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.createdAt))}</time></div>
        <p>{item.comment}</p>
      </li>)}
    </ul> : <div className="private-reviews-empty"><MessageSquareText size={24} aria-hidden /><strong>Todavía no hay comentarios recibidos</strong><p>Las opiniones de 1 a 3 estrellas aparecerán aquí.</p></div>)}
    <div className="staff-key-actions">
      {error && <button className="button button-secondary" type="button" onClick={() => setAttempt((value) => value + 1)}>Reintentar</button>}
      {history.length > 0 && <button className="button button-secondary" type="button" disabled={!page} onClick={() => {
        setCursor(history.at(-1)); setHistory((items) => items.slice(0, -1));
      }}>Anterior</button>}
      {page?.nextCursor && <button className="button button-secondary" type="button" onClick={() => {
        setHistory((items) => [...items, cursor]); setCursor(page.nextCursor ?? undefined);
      }}>Siguiente</button>}
    </div>
  </DashboardDialog>;
}

function AgePyramid({ ages }: { ages: GymMetrics["ages"] }) {
  const max = Math.max(1, ...ages.flatMap(({ m, f }) => [m, f]));
  const [selected, setSelected] = useState("");
  return <section className="age-analysis editor" aria-label="Pirámide de edades">
    <div className="age-pyramid">
      <div className="pyramid-row pyramid-legend"><strong>Masculino</strong><span>Edad</span><strong>Femenino</strong></div>
      {[...ages].reverse().map(({ from, to, m, f }) => {
        const range = to === null ? `${from}+` : `${from}–${to}`;
        const male = `M · ${range} años · ${m} socios`;
        const female = `F · ${range} años · ${f} socias`;
        return <div className="pyramid-row" key={from}>
          <button className="pyramid-side pyramid-m" type="button" aria-label={male} title={male}
            onFocus={() => setSelected(male)} onPointerEnter={() => setSelected(male)} onClick={() => setSelected(male)}>
            <i style={{ width: `${100 * m / max}%` }} /><span>{m}</span>
          </button>
          <span>{range}</span>
          <button className="pyramid-side pyramid-f" type="button" aria-label={female} title={female}
            onFocus={() => setSelected(female)} onPointerEnter={() => setSelected(female)} onClick={() => setSelected(female)}>
            <i style={{ width: `${100 * f / max}%` }} /><span>{f}</span>
          </button>
        </div>;
      })}
    </div>
    <p className="muted pyramid-detail" aria-live="polite">{selected || "Seleccioná un rango para ver el recuento."}</p>
  </section>;
}

function PlansDialog({ close }: { close: () => void }) {
  const request = useStaffApi();
  const [plans, setPlans] = useState<TrainingPlan[]>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    request<TrainingPlan[]>("plans").then((value) => { if (active) setPlans(value); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [request]);
  const plan = plans?.find(({ id }) => id === selected);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const stored = await request<TrainingPlan>("plan-save", {
        id: plan?.id ?? crypto.randomUUID(), name: form.get("name"), days: Number(form.get("days")),
        priceCents: String(form.get("price") ?? "").trim() ? cents(form.get("price")) : null,
      });
      setPlans((current) => current?.some(({ id }) => id === stored.id)
        ? current.map((item) => item.id === stored.id ? stored : item) : [...(current ?? []), stored]);
      setSelected(stored.id);
      setNotice("Plan guardado.");
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <DashboardDialog title="Planes del gimnasio" contentClassName="gym-plans-dialog" leading={<span className="dialog-leading-badge"><CalendarRange size={19} aria-hidden /></span>} close={close}>
    {error && <Notice>{error}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {plans ? <>
      <HaloSelectField label="Plan" value={selected || "__new__"} selectedLabel={selected ? (plan ? `${plan.name} · ${plan.days} días${plan.priceCents === null ? "" : ` · ${money.format(plan.priceCents / 100)}`}` : undefined) : "Nuevo plan"} disabled={busy} onChange={(value) => {
        setSelected(value === "__new__" ? "" : value); setNotice("");
      }} options={[{ value: "__new__", label: "Nuevo plan" }, ...plans.map(({ id, name, days, priceCents }) => ({ value: id,
        label: `${name} · ${days} días${priceCents === null ? "" : ` · ${money.format(priceCents / 100)}`}` }))]} />
      <form className="editor gym-plan-form" key={selected} onSubmit={(event) => void save(event)}>
        <label>Nombre<input name="name" defaultValue={plan?.name} required maxLength={100} /></label>
        <div className="editor-grid">
          <label>Vigencia en días<input name="days" type="number" min={1} max={3650} defaultValue={plan?.days} required /></label>
          <label>Precio ($)<input name="price" inputMode="decimal" defaultValue={plan?.priceCents ? String(plan.priceCents / 100) : ""} /></label>
        </div>
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar plan"}</button>
      </form>
    </> : !error && <Loading />}
  </DashboardDialog>;
}
