"use client";

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, Receipt, Search, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import type { AdminData, DateOnly, ReceptionDay, RenewalMember, TrainingPlan } from "@/lib/models";
import { addCalendarDays, gymDate, isExpired } from "@/lib/rules";
import { DashboardDialog, PlanFields, cents, localDate, localTime, money } from "./dashboard-fields";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";

export function DayRecords({ date, revision, compact = false }: { date: DateOnly; revision?: unknown; compact?: boolean }) {
  const api = useStaffApi();
  const [data, setData] = useState<ReceptionDay>();
  const [error, setError] = useState("");
  const [incomeOpen, setIncomeOpen] = useState(false);
  useEffect(() => {
    let active = true;
    api<ReceptionDay>("desk-day", { date }).then((result) => {
      if (active) { setData(result); setError(""); }
    }).catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api, date, revision]);
  if (error) return <Notice>{error}</Notice>;
  if (!data || data.date !== date) return <Loading />;
  const collected = (data.receivedTotalCents % 100 === 0
    ? new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 })
    : money).format(data.receivedTotalCents / 100);
  if (compact) return <>
    <dl className="calendar-summary income-summary-grid">
      <div><dt><UsersRound size={15} aria-hidden />Asistencias registradas</dt><dd>{data.visits.length}</dd></div>
      <div><dt><Receipt size={15} aria-hidden />Cobros del día</dt><dd>{collected}</dd></div>
    </dl>
    <section className="income-day-accordion" aria-label="Ingresos del día">
      <button className="income-day-trigger" type="button" aria-expanded={incomeOpen} onClick={() => setIncomeOpen((open) => !open)}>
        <span><Receipt size={16} aria-hidden />Ingresos del día <small>{data.visits.length}</small></span>
        <ChevronDown size={18} aria-hidden className={incomeOpen ? "is-open" : ""} />
      </button>
      {incomeOpen && <div className="income-day-list">
        {data.visits.length ? data.visits.map((visit) => <article className="income-day-row" key={visit.id}>
          <span className="income-member-initials" aria-hidden>{visit.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
          <strong>{visit.name}</strong>
          <span className="income-time"><Clock size={14} aria-hidden />{localTime.format(new Date(visit.date))}</span>
        </article>) : <p className="income-empty">No hubo ingresos registrados este día.</p>}
      </div>}
    </section>
  </>;
  return <div className="editor-grid">
    <section className="admin-panel">
      <h3>Ingresos registrados · {data.visits.length}</h3>
      {data.visits.length ? <ul className="roster-list">{data.visits.map((visit) => <li key={visit.id}>
        <strong>{visit.name}</strong><span>{localTime.format(new Date(visit.date))}</span>
      </li>)}</ul> : <p className="muted">Sin ingresos registrados.</p>}
    </section>
    <section className="admin-panel">
      <h3>Cuotas recibidas hoy</h3>
      <p>{collected}</p>
      {data.payments.length ? <ul className="roster-list">{data.payments.map((payment) => <li key={payment.id}>
        <strong>{payment.name}{payment.plan && ` · ${payment.plan}`}</strong>
        <span>{payment.amountCents === null ? "Importe sin registrar" : money.format(payment.amountCents / 100)}</span>
      </li>)}</ul> : <p className="muted">Sin cobros registrados.</p>}
    </section>
  </div>;
}

const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

export function AttendanceCalendar({ close }: { close: () => void }) {
  const api = useStaffApi();
  const [day, setDay] = useState(gymDate);
  const [month, setMonth] = useState(() => gymDate().slice(0, 7));
  const [counts, setCounts] = useState<{ month: string; counts: Record<string, number> }>();
  const [error, setError] = useState("");
  const first = `${month}-01` as DateOnly;
  const [year, number] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, number - 1, 1));
  const blanks = (start.getUTCDay() + 6) % 7;
  const size = new Date(Date.UTC(year, number, 0)).getUTCDate();

  useEffect(() => {
    let active = true;
    api<Record<string, number>>("desk-month", { month }).then((value) => {
      if (active) { setCounts({ month, counts: value }); setError(""); }
    }).catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api, month]);

  function switchMonth(next: string) {
    if (!next || next < "1900-01" || next > gymDate().slice(0, 7)) return;
    setMonth(next);
    setDay(`${next}-01` as DateOnly);
  }

  const monthInput = useRef<HTMLInputElement>(null);
  const monthFormatted = monthLabel.format(start);
  const monthText = monthFormatted.charAt(0).toLocaleUpperCase("es-AR") + monthFormatted.slice(1);
  return <DashboardDialog variant="crystal" contentClassName="income-calendar-crystal" title="Historial de ingresos" close={close}>
    <div className="calendar-toolbar">
      <button className="button button-quiet calendar-month-nav" type="button" aria-label="Mes anterior" disabled={month === "1900-01"}
        onClick={() => switchMonth(addCalendarDays(first, -1).slice(0, 7))}><ChevronLeft size={18} aria-hidden /></button>
      <button className="calendar-month-pill" type="button" aria-label={`Elegir mes, ${monthText}`} onClick={() => {
        const input = monthInput.current as (HTMLInputElement & { showPicker?: () => void }) | null;
        if (input?.showPicker) input.showPicker(); else input?.focus();
      }}><CalendarDays size={17} aria-hidden /><strong aria-live="polite">{monthText}</strong></button>
      <button className="button button-quiet calendar-month-nav" type="button" aria-label="Mes siguiente" disabled={month === gymDate().slice(0, 7)}
        onClick={() => switchMonth(addCalendarDays(first, size).slice(0, 7))}><ChevronRight size={18} aria-hidden /></button>
      <input ref={monthInput} className="calendar-month-input" aria-label="Mes y año" type="month" value={month} min="1900-01" max={gymDate().slice(0, 7)}
        onChange={(event) => switchMonth(event.target.value)} />
    </div>
    {error && <Notice>{error}</Notice>}
    <div className="calendar-grid calendar-reveal" key={month}>
      {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((label) => <span key={label}>{label}</span>)}
      {Array.from({ length: blanks }, (_, index) => <span aria-hidden key={`empty-${index}`} />)}
      {Array.from({ length: size }, (_, i) => {
        const date = addCalendarDays(first, i);
        const total = counts?.month === month ? counts.counts[date] ?? 0 : null;
        return <button key={date} className="calendar-day" type="button" aria-pressed={day === date} disabled={date > gymDate()}
          aria-label={`${date.split("-").reverse().join("/")}${total === null ? "" : `, ${total} ingresos`}`} onClick={() => setDay(date)}>
          <strong>{i + 1}</strong>{total !== null && <small className={total > 0 ? "has-income" : "no-income"}>{total > 0 ? total : ""}</small>}
        </button>;
      })}
    </div>
    <section className="admin-panel editor calendar-reveal" key={day}>
      <h3>Actividad del {day.split("-").reverse().join("/")}</h3>
      <DayRecords date={day} compact />
    </section>
  </DashboardDialog>;
}

export function RenewalForm({ members, plans, onSaved, close }: {
  members: AdminData["users"]; plans: TrainingPlan[]; onSaved: () => void; close: () => void;
}) {
  const api = useStaffApi();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<RenewalMember>();
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selectVersion = useRef(0);
  const operations = useRef(new Map<string, string>());
  const saving = useRef(false);
  const pinMode = /^\d{4}$/.test(query.trim());
  const normalize = (value: string) => value.trim().toLocaleLowerCase("es").normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const visible = pinMode ? [] : members.filter(({ name }) => normalize(name).includes(normalize(query)));

  async function select(lookup: { uid: string } | { pin: string }) {
    const version = ++selectVersion.current;
    setSearching(true);
    setSelected(undefined);
    setError("");
    try {
      const member = await api<RenewalMember>("renewal-member", lookup);
      if (version === selectVersion.current) setSelected(member);
    } catch (reason) {
      if (version === selectVersion.current) setError(errorMessage(reason));
    } finally {
      if (version === selectVersion.current) setSearching(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || !selected) return;
    const fields = new FormData(event.currentTarget);
    saving.current = true;
    setError("");
    setBusy(true);
    try {
      const amountCents = cents(fields.get("amount"));
      const operationId = operations.current.get(selected.id) ?? crypto.randomUUID();
      operations.current.set(selected.id, operationId);
      await api("renew", { userId: selected.id, planId: fields.get("planId"), amountCents, operationId });
      onSaved();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { saving.current = false; setBusy(false); }
  }

  const expiry = selected?.paymentExpiryDate;
  const valid = expiry && !isExpired(expiry, gymDate());
  const last = selected?.lastPayment;
  return <DashboardDialog title="Renovar cuota" close={close} variant="crystal" contentClassName="renewal-crystal-modal">
    <form className="renewal-search" role="search" onSubmit={(event) => {
      event.preventDefault();
      if (pinMode && !busy) void select({ pin: query.trim() });
    }}>
      <label className="renewal-search-label">Buscar por nombre o PIN
        <span className="renewal-search-input"><Search size={18} aria-hidden /><input type="search" placeholder="Buscar socio por nombre o PIN..." value={query} autoComplete="off" disabled={busy}
        onChange={(event) => {
          selectVersion.current++;
          setQuery(event.target.value);
          setSearching(false);
          setSelected(undefined);
          setError("");
        }} /></span></label>
      {pinMode && <button className="button button-secondary" type="submit" disabled={searching || busy}>Buscar PIN</button>}
    </form>
    {!pinMode && (visible.length ? <ul className="renewal-list ticket-list">
      {visible.map(({ id, name }) => <li key={id}><button className="renewal-member-option" type="button"
        aria-pressed={selected?.id === id} disabled={busy} onClick={() => void select({ uid: id })}>
        <span className="renewal-member-avatar" aria-hidden>{name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
        <strong>{name}</strong><span className="renewal-member-badge">Ver cuota</span><ChevronRight size={18} aria-hidden />
      </button></li>)}
    </ul> : <p className="muted">No encontramos socios con ese nombre.</p>)}
    {searching && <Loading label="Buscando socio…" />}
    {error && <Notice>{error}</Notice>}
    {selected && <section className="renewal-selected-card" aria-label="Detalle de renovación">
      <div className="renewal-selected-heading"><div><h3>{selected.name}</h3>
      <p>{expiry ? `${valid ? "Cuota vigente hasta el" : "Cuota vencida el"} ${expiry.split("-").reverse().join("/")}` : "Cuota pendiente"}</p>
      </div><button className="button button-quiet" type="button" disabled={busy} onClick={() => { setSelected(undefined); setQuery(""); }}>Cambiar</button></div>
      <p>{last ? <>Último pago: {last.date ? localDate.format(new Date(last.date)) : "fecha sin registrar"}
        {` · ${last.plan ?? "plan sin registrar"} · ${last.amountCents === null ? "importe sin registrar" : money.format(last.amountCents / 100)}`}</> : "Sin pagos anteriores."}</p>
      <p className="renewal-expiry-note">{valid ? "El plan se suma a los días que quedan de la cuota actual." : "La nueva vigencia empieza hoy."}</p>
      {plans.length ? <form className="editor" key={selected.id} onSubmit={(event) => void save(event)}>
        <PlanFields plans={plans} />
        <button className="button button-primary renewal-submit" type="submit" disabled={busy}>{busy ? "Guardando…" : "Confirmar renovación"}</button>
      </form> : <Loading label="Cargando planes…" />}
    </section>}
  </DashboardDialog>;
}
