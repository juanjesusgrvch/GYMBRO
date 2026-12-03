"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, CalendarCheck, CalendarDays, ChartNoAxesColumnIncreasing, MapPin, UsersRound } from "lucide-react";
import { errorMessage } from "@/lib/api";
import type { AdminData, GymMetrics, TrainingPlan } from "@/lib/models";
import type { ReviewSettings } from "@/lib/reviews";
import { DashboardDialog, cents, money } from "./dashboard-fields";
import { ReviewManagement } from "./review-settings";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";

export function Metrics({ data, refresh, canManageReviews, openMembers }: {
  data: AdminData; refresh: () => Promise<void>; canManageReviews: boolean; openMembers: () => void;
}) {
  const api = useStaffApi();
  const [metrics, setMetrics] = useState<GymMetrics>();
  const [maps, setMaps] = useState("");
  const [error, setError] = useState("");
  const [showPlans, setShowPlans] = useState(false);
  const [showAges, setShowAges] = useState(false);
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
    <section className="metrics-cards" aria-label="Resumen de indicadores">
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
    </section>
    {canManageReviews && <ReviewManagement onSaved={(review) => setMaps(review.mapsUrl)} />}
    {showPlans && <PlansDialog close={() => setShowPlans(false)} />}
    {showAges && metrics && <DashboardDialog title="Análisis de edad" close={() => setShowAges(false)}><AgePyramid ages={metrics.ages} /></DashboardDialog>}
  </>;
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

  return <DashboardDialog title="Planes del gimnasio" close={close}>
    {error && <Notice>{error}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {plans ? <>
      <label>Plan<select value={selected} onChange={(event) => { setSelected(event.target.value); setNotice(""); }} disabled={busy}>
        <option value="">Nuevo plan</option>
        {plans.map(({ id, name, days, priceCents }) => <option key={id} value={id}>
          {name} · {days} días{priceCents === null ? "" : ` · ${money.format(priceCents / 100)}`}
        </option>)}
      </select></label>
      <form className="editor" key={selected} onSubmit={(event) => void save(event)}>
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
