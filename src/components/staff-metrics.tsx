"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api";
import type { AdminData, User } from "@/lib/models";
import { addCalendarDays, isExpired } from "@/lib/rules";
import { formatDate, Notice } from "./shared";
import { ReviewManagement } from "./review-settings";

const number = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

function Breakdown({ title, values }: { title: string; values: (string | null | undefined)[] }) {
  const counts = new Map<string, number>();
  for (const item of values) {
    const label = item || "Sin dato";
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return <section className="admin-panel">
    <h2>{title}</h2>
    {counts.size ? <dl className="breakdown">{Array.from(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
      .map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{number.format(count)}</dd></div>)}</dl>
      : <p className="muted">Todavía no hay socios registrados.</p>}
  </section>;
}

export function Metrics({ data, refresh, canManageReviews }: { data: AdminData; refresh: () => Promise<void>; canManageReviews: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ages = data.users.map(({ age }) => age).filter(Number.isFinite);
  const average = ages.length ? ages.reduce((total, age) => total + age, 0) / ages.length : null;
  const threshold = addCalendarDays(data.today, 3);

  async function reload() {
    setBusy(true);
    setError("");
    try { await refresh(); } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <>
    <div className="desk-heading">
      <h2>Indicadores del gimnasio</h2>
      <button type="button" className="button button-secondary" disabled={busy}
        onClick={() => void reload()}>{busy ? "Actualizando…" : "Actualizar"}</button>
    </div>
    {error && <Notice>{error}</Notice>}
    <dl className="staff-metrics">
      {[
        ["Asistencias hoy", data.visits.day], ["Asistencias del mes", data.visits.month],
        ["Socios registrados", data.users.length], ["Edad promedio", average],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{typeof value === "number" ? number.format(value) : "—"}</dd></div>)}
    </dl>
    <div className="staff-metrics">
      <Breakdown title="Cuotas" values={data.users.map(({ paymentExpiryDate: expiry }) => {
        if (!expiry) return "Sin cuota";
        if (isExpired(expiry, data.today)) return "Vencida";
        return expiry <= threshold ? "Por vencer" : "Al día";
      })} />
      <Breakdown title="Género" values={data.users.map(({ gender }) => gender)} />
      <Breakdown title="Servicios" values={data.users.map(({ service }) => service)} />
      <Breakdown title="Promociones" values={data.users.map(({ promotion }) => promotion || "Sin promoción")} />
    </div>
    {canManageReviews && <ReviewManagement />}
  </>;
}

export function Roster({ data }: { data: AdminData }) {
  const [search, setSearch] = useState("");
  const filter = search.trim().toLocaleLowerCase("es");
  const members = data.users.filter(({ name }) => name.toLocaleLowerCase("es").includes(filter));

  function membership({ paymentExpiryDate: expiry }: User) {
    if (!expiry) return "Sin cuota";
    return `${isExpired(expiry, data.today) ? "Venció" : "Vence"} el ${formatDate(expiry)}`;
  }

  return <section className="admin-panel">
    <label>Buscar socio<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    {members.length ? <ul className="roster-list">
      {members.map((user) => <li key={user.id}><strong>{user.name}</strong><span>{membership(user)}</span></li>)}
    </ul> : <p className="muted">No hay socios para mostrar.</p>}
  </section>;
}
