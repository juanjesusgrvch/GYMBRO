"use client";

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { StaffRole } from "@/lib/access";
import type { AdminData, MemberDetail, MemberFilters, MemberRosterPage, MemberRosterRow, Routine, TrainingData, TrainingPlan, WorkoutLog } from "@/lib/models";
import { addCalendarDays } from "@/lib/rules";
import { errorMessage } from "@/lib/api";
import { CompactDialog, DashboardDialog, MemberFields, localDate, money } from "./dashboard-fields";
import { HaloSelectField } from "./ui/halo-select-field";
import { EnrollmentConfirmation, EnrollmentDialog, useEnrollmentDialog } from "./enrollment-dialog";
import { RoutineEditor } from "./routine-editor";
import { RoutineHistory } from "./workout-history";
import { WorkoutRecordDialog } from "./workout-record";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";
import { Filter, Trash2 } from "lucide-react";
import { HaloTabs, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";
import { CopyButton } from "./ui/copy-button";
import { AnalyticsLineChart } from "./ui/analytics-chart";

function expiryLabel(expiry: MemberRosterRow["paymentExpiryDate"], today: AdminData["today"]) {
  if (!expiry) return "Cuota pendiente";
  const date = expiry.split("-").reverse().join("/");
  if (expiry <= today) return `Cuota vencida el ${date}`;
  return expiry < addCalendarDays(today, 3) ? `Próximo a vencer el ${date}` : `Cuota vigente hasta el ${date}`;
}

function expiryProgress(expiry: MemberRosterRow["paymentExpiryDate"], today: AdminData["today"]) {
  if (!expiry || expiry <= today) return "100%";
  const remaining = Math.ceil((Date.parse(`${expiry}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  return `${Math.max(8, Math.min(100, (remaining / 30) * 100))}%`;
}
function historyDate(value: string | null) {
  if (!value) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00-03:00`) : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
const historyShortDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
const historyMonth = new Intl.DateTimeFormat("es-AR", { month: "short", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
function paymentChartData(rows: MemberHistoryResult["rows"]) {
  const dates = rows.flatMap(({ date }) => { const parsed = historyDate(date); return parsed ? [parsed] : []; });
  const last = dates.sort((a, b) => b.getTime() - a.getTime())[0] ?? new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const month = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - (5 - index), 1));
    const key = month.toISOString().slice(0, 7);
    const matching = rows.filter((row) => historyDate(row.date)?.toISOString().slice(0, 7) === key);
    return { date: `${key}-01`, label: historyMonth.format(month), value: matching.reduce((sum, row) => sum + (row.amountCents ?? 0), 0) / 100 };
  });
}
type MemberHistoryResult = { rows: { id: string; date: string | null; plan?: string | null; amountCents?: number | null }[]; page: number; next: boolean; total?: number; heatmap?: { date: string; attended: boolean }[]; weekly?: Record<number, number> };

function AttendanceHeatmap({ cells }: { cells: NonNullable<MemberHistoryResult["heatmap"]> }) {
  const dayLabels = ["L", "M", "X", "J", "V", "S", "D"];
  return <div className="attendance-heatmap" aria-label="Calendario de asistencias de las últimas 16 semanas">
    <div className="attendance-heatmap-days" aria-hidden="true">{dayLabels.map((label) => <span key={label}>{label}</span>)}</div>
    <div className="attendance-heatmap-grid">
      {Array.from({ length: 16 }, (_, week) => <div className="attendance-heatmap-week" key={week}>
        {cells.slice(week * 7, week * 7 + 7).map((cell) => {
          const [year, month, day] = cell.date.split("-");
          const label = `${day}/${month}/${year} · ${cell.attended ? "Asistió" : "Sin asistencia"}`;
          return <button className={`attendance-heatmap-cell${cell.attended ? " is-active" : ""}`} type="button" key={cell.date}
            title={label} aria-label={label} data-tooltip={label} />;
        })}
      </div>)}
    </div>
  </div>;
}

export function MembersPanel({ role, data, refresh, onEnrollmentChanged, onAssignRoutine }: {
  role: StaffRole; data: AdminData; refresh: () => Promise<void>; onEnrollmentChanged: () => void; onAssignRoutine: (uid: string) => void;
}) {
  const api = useStaffApi();
  const enrollment = useEnrollmentDialog();
  const [roster, setRoster] = useState<MemberRosterPage>();
  const [selected, setSelected] = useState<MemberRosterRow>();
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState<{ name?: string; pin?: string }>({});
  const [filters, setFilters] = useState<MemberFilters>({});
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [planError, setPlanError] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [closedPin, setClosedPin] = useState("");
  const [closedHomeCode, setClosedHomeCode] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const value = term.trim();
    const timer = setTimeout(() => {
      setSearch(value
        ? /^\d{4,12}$/.test(value) ? { pin: value } : { name: value }
        : {});
    }, 220);
    return () => clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    let current = true;
    api<TrainingPlan[]>("plans").then((value) => { if (current) setPlans(value); })
      .catch((reason) => { if (current) setPlanError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api]);

  useEffect(() => {
    let current = true;
    setRoster(undefined);
    setError("");
    api<MemberRosterPage>("members", { page, ...search, ...filters }).then((value) => { if (current) setRoster(value); })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, search, filters, page, reload]);

  const filterCount = Object.values(filters).filter(Boolean).length;
  const first = roster ? (roster.page - 1) * 10 + 1 : 1;

  async function refreshRoster() {
    setReload((current) => current + 1);
    await refresh();
  }

  return <section className="admin-panel editor">
    <div className="desk-heading"><h2>Socios dados de alta</h2>
      <button className="button button-primary" type="button" disabled={enrollment.pending} onClick={() => {
        setNotice("");
        setClosedPin("");
        setClosedHomeCode("");
        void enrollment.open();
      }}>Agregar inscripción</button>
    </div>
    <div className="member-directory-search" role="search">
      <label><span className="sr-only">Buscar socio por nombre o PIN</span>
        <input type="search" autoComplete="off" maxLength={100}
          inputMode={/^\d+$/.test(term) && term ? "numeric" : "search"} value={term}
          placeholder="Buscar socio por nombre o PIN" onChange={(event) => { setTerm(event.target.value); setPage(1); }} />
      </label>
      <div className="member-crystal-split-actions">
        <button className="button button-secondary" type="button" onClick={() => setShowFilters(true)}>
          {filterCount ? "Filtros (" + filterCount + ")" : "Filtros"}
        </button>
        {(term || search.name || search.pin) && <button className="button button-quiet" type="button" onClick={() => {
          setTerm(""); setSearch({}); setPage(1);
        }}>Limpiar búsqueda</button>}
      </div>
    </div>
    {(enrollment.error || error || planError) && <Notice>{enrollment.error || error || planError}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {closedPin && <EnrollmentConfirmation pin={closedPin} homeCode={closedHomeCode} hide={() => {
      setClosedPin(""); setClosedHomeCode("");
    }} />}
    {!roster && !error && <Loading />}
    {roster && (roster.rows.length ? <>
      <ol className="member-directory ticket-list" start={first} key={roster.page} aria-label="Listado de socios">
        {roster.rows.map((row) => <li key={row.id}><button className={`button button-secondary member-roster-row${row.paymentExpiryDate && row.paymentExpiryDate <= data.today ? " member-row-expired" : ""}`} type="button" onClick={() => setSelected(row)}>
          <span className="member-roster-identity">{row.photoUrl ? <img className="member-roster-avatar" src={row.photoUrl} alt="" /> : <span className="member-roster-avatar member-roster-avatar-empty"><span>{row.name.slice(0,1).toLocaleUpperCase("es")}</span></span>}<strong>{row.name}</strong></span>
          <span className="member-dues-timeline" title={expiryLabel(row.paymentExpiryDate, data.today)} aria-label={expiryLabel(row.paymentExpiryDate, data.today)}>
            <span className={`member-dues-track${row.paymentExpiryDate && row.paymentExpiryDate <= data.today ? " is-expired" : ""}`} style={{ "--dues-progress": expiryProgress(row.paymentExpiryDate, data.today) } as CSSProperties}><i /></span>
            <small>{row.paymentExpiryDate ? row.paymentExpiryDate.split("-").reverse().join("/") : "Sin vencimiento"}</small>
          </span>
        </button></li>)}
      </ol>
      <nav className="desk-heading member-pagination" aria-label="Páginas de socios">
        <span aria-live="polite">Página {roster.page} de {roster.pageCount} · {roster.total} socios</span>
        <div className="staff-key-actions">
          <button className="button button-secondary" type="button" disabled={roster.page === 1}
            onClick={() => setPage(roster.page - 1)}>Anterior</button>
          <button className="button button-secondary" type="button" disabled={roster.page === roster.pageCount}
            onClick={() => setPage(roster.page + 1)}>Siguiente</button>
        </div>
      </nav>
    </> : <p className="muted">No encontramos socios con esos criterios.</p>)}
    {error && <button className="button button-secondary" type="button" onClick={() => setReload((current) => current + 1)}>Reintentar</button>}
    {showFilters && <MemberFiltersDialog filters={filters} plans={plans} close={() => setShowFilters(false)}
      apply={(next) => { setFilters(next); setPage(1); setShowFilters(false); }} />}
    {enrollment.ticket && <EnrollmentDialog ticket={enrollment.ticket} plans={plans} dismiss={enrollment.dismiss}
      onFailed={onEnrollmentChanged} onClosed={(pin, homeCode) => {
        enrollment.dismiss();
        setClosedPin(pin);
        setClosedHomeCode(homeCode);
        setPage(1);
        onEnrollmentChanged();
        void refreshRoster().catch((reason) => setError(errorMessage(reason)));
      }} />}
    {selected && <MemberDialog key={selected.id} row={selected} role={role} data={data} onAssignRoutine={onAssignRoutine}
      refresh={refreshRoster} close={() => setSelected(undefined)} onDeleted={() => {
        setSelected(undefined);
        setNotice("Socio dado de baja. Su historial se conserva.");
        void refreshRoster().catch((reason) => setError(errorMessage(reason)));
      }} />}
  </section>;
}

function MemberFiltersDialog({ filters, plans, close, apply }: {
  filters: MemberFilters; plans: TrainingPlan[]; close: () => void; apply: (filters: MemberFilters) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const statusRaw = String(fields.get("status") ?? "");
    const genderRaw = String(fields.get("gender") ?? "");
    const planRaw = String(fields.get("planId") ?? "");
    const status = statusRaw === "__all__" ? "" : statusRaw as MemberFilters["status"] | "";
    const gender = genderRaw === "__all__" ? "" : genderRaw as MemberFilters["gender"] | "";
    const planId = planRaw === "__all__" ? "" : planRaw;
    apply({ status: status || undefined, gender: gender || undefined, planId: planId || undefined });
  }
  return <CompactDialog title="Filtrar socios" close={close}>
    <form className="editor compact-filter-form" onSubmit={submit}>
      <div className="compact-filter-grid">
        <HaloSelectField label="Estado de la cuota" name="status" defaultValue={filters.status ?? "__all__"} options={[
          { value: "__all__", label: "Todos" }, { value: "active", label: "Activos" }, { value: "expired", label: "Vencidos" },
          { value: "expiring", label: "Próximos a vencer en menos de 3 días" },
        ]} />
        <HaloSelectField label="Género" name="gender" defaultValue={filters.gender ?? "__all__"} options={[
          { value: "__all__", label: "Todos" }, { value: "M", label: "Masculino" }, { value: "F", label: "Femenino" }, { value: "X", label: "X" },
        ]} />
        <HaloSelectField label="Último plan registrado" name="planId" defaultValue={filters.planId ?? "__all__"} options={[
          { value: "__all__", label: "Todos los planes" }, ...plans.map(({ id, name }) => ({ value: id, label: name })),
        ]} />
      </div>
      <div className="staff-key-actions compact-filter-actions">
        <button className="button button-primary" type="submit">Aplicar filtros</button>
        <button className="button button-quiet" type="button" onClick={() => apply({})}>Quitar filtros</button>
      </div>
    </form>
  </CompactDialog>;
}

function MemberDialog({ row, role, data, refresh, close, onDeleted, onAssignRoutine }: {
  row: MemberRosterRow; role: StaffRole; data: AdminData; refresh: () => Promise<void>; close: () => void; onDeleted: () => void;
  onAssignRoutine: (uid: string) => void;
}) {
  const api = useStaffApi();
  const [detail, setDetail] = useState<MemberDetail>();
  const [page, setPage] = useState(0);
  const [memberTab, setMemberTab] = useState<"routines" | "records" | "info">("routines");
  const [editing, setEditing] = useState<Routine>();
  const [training, setTraining] = useState<Routine>();
  const [routineConflict, setRoutineConflict] = useState<{ active: WorkoutLog; requested: Routine }>();
  const [profileOpen, setProfileOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<"attendance" | "payments">("attendance");
  const [historyFilterOpen, setHistoryFilterOpen] = useState(false);
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [historyPage, setHistoryPage] = useState(0);
  const [historyResult, setHistoryResult] = useState<MemberHistoryResult>();
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [pin, setPin] = useState<string | null>();
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const get = useCallback(() => api<MemberDetail>("member-detail", { uid: row.id, page }), [api, row.id, page]);
  useEffect(() => {
    let active = true;
    get().then((result) => { if (active) setDetail(result); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [get]);

  useEffect(() => {
    if (!historyOpen) return;
    let active = true;
    setHistoryLoading(true); setHistoryError("");
    void api<MemberHistoryResult>("member-history", { uid: row.id, kind: historyTab, page: historyPage,
      ...(historyFrom ? { from: historyFrom } : {}), ...(historyTo ? { to: historyTo } : {}) })
      .then((result) => { if (active) setHistoryResult(result); })
      .catch((reason) => { if (active) setHistoryError(errorMessage(reason)); })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [api, historyFrom, historyOpen, historyPage, historyTab, historyTo, row.id]);

  async function reload() {
    setDetail(await get());
    await refresh();
  }

  async function run(label: string, task: () => Promise<void>) {
    setError("");
    setAction(label);
    try { await task(); } catch (reason) { setError(errorMessage(reason)); }
    finally { setAction(""); }
  }

  function changePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const next = new FormData(form).get("pin");
    void run("pin", async () => {
      await api("member-pin-save", { uid: row.id, pin: next });
      form.reset();
      setPin(String(next));
    });
  }

  function changeProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run("profile", async () => {
      await api("member-profile-save", { uid: row.id, name: fields.get("name"),
        dateOfBirth: fields.get("dateOfBirth"), gender: fields.get("gender") });
      await reload();
      setProfileOpen(false);
    });
  }

  async function openMemberRoutine(routine: Routine) {
    try {
      const active = await api<TrainingData | null>("staff-workout-active", { uid: row.id, routineId: routine.id });
      if (active && active.workout.routineId !== routine.id) setRoutineConflict({ active: active.workout, requested: routine });
      else setTraining(routine);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  return <DashboardDialog variant="crystal" contentClassName="member-crystal-modal" title={detail?.member.name ?? row.name} close={close}
    leading={(detail?.member.photoUrl || row.photoUrl) ? <img className="member-dialog-avatar member-crystal-avatar" src={detail?.member.photoUrl ?? row.photoUrl ?? ""} alt="" /> : undefined}>
    {error && <Notice>{error}</Notice>}
    {!detail && !error && <Loading />}
    {detail && <>
      <section className="member-crystal-membership" aria-label="Estado de la cuota">
        <div><span>Estado de la cuota</span><strong>{expiryLabel(detail.member.paymentExpiryDate, data.today)}</strong></div>
        <div className="member-crystal-progress"><span style={{ width: expiryProgress(detail.member.paymentExpiryDate, data.today) }} /></div>
      </section>
      <button className="button button-secondary member-history-trigger" type="button" onClick={() => { setHistoryPage(0); setHistoryOpen(true); }}>Historial del socio</button>
      <nav className="member-crystal-tabs" aria-label="Secciones de la ficha">
        <button className={memberTab === "routines" ? "is-active" : ""} type="button" onClick={() => setMemberTab("routines")}>Rutinas</button>
        <button className={memberTab === "records" ? "is-active" : ""} type="button" onClick={() => setMemberTab("records")}>Registros</button>
        <button className={memberTab === "info" ? "is-active" : ""} type="button" onClick={() => setMemberTab("info")}>Información</button>
      </nav>
      {memberTab === "info" && <div className="member-crystal-tab-panel">
      <div className="member-crystal-bento">
        <p><strong>Edad</strong> {detail.member.age ?? "Sin dato"}{detail.member.age && !detail.member.birthYear ? " (registro anterior)" : ""}</p>
        <p><strong>Género</strong> {detail.member.gender ?? "Sin dato"}</p>
        <p><strong>Código personal</strong> {detail.member.homeCode ?? "Sin código"}
          {detail.member.homeCode && <CopyButton value={detail.member.homeCode} aria-label="Copiar código personal" title="Copiar código personal" />}</p>
      </div>
      <div className="staff-key-actions">
      <button className="button button-secondary" type="button" disabled={Boolean(action) || !detail.canRevealPin} onClick={() => {
          if (pin !== undefined) setPin(undefined);
          else void run("pin", async () => setPin((await api<{ pin: string | null }>("member-pin", { uid: row.id })).pin));
        }}>{detail.canRevealPin ? (pin === undefined ? "Mostrar PIN" : "Ocultar PIN") : "PIN restringido"}</button>
      </div>
      {pin === null ? <p className="muted">PIN anterior. Administración puede asignar uno nuevo para habilitar la consulta.</p>
        : pin !== undefined && <p>PIN <strong>{pin}</strong></p>}
      {role !== "instructor" && <form className="member-crystal-pin-form" onSubmit={changePin}>
        <label>Nuevo PIN (4 a 12 dígitos)<input name="pin" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4}
          maxLength={12} autoComplete="off" required /></label>
        <button className="button button-secondary" type="submit" disabled={Boolean(action)}>Cambiar PIN</button>
      </form>}
      {role !== "instructor" && <>
        <button className="button button-secondary member-crystal-edit-trigger" type="button" aria-expanded={profileOpen}
          onClick={() => setProfileOpen(!profileOpen)}>Editar datos del socio</button>
        <div className="member-crystal-danger-actions">
          <button className="button button-secondary" type="button" disabled={Boolean(action)} onClick={() => void run("ban", async () => {
            await api("member-ban", { uid: row.id, banned: !detail.member.banned });
            await reload();
          })}>{detail.member.banned ? "Desbanear socio" : "Banear socio"}</button>
          <button className="button button-quiet danger" type="button" disabled={Boolean(action)} onClick={() => {
            if (!window.confirm(`¿Dar de baja a «${detail.member.name}»? Perderá el acceso y se conservará su historial.`)) return;
            void run("archive", async () => {
              await api("member-delete", { uid: row.id });
              onDeleted();
            });
          }}>Eliminar socio</button>
        </div>
        {detail.member.banned && <Notice kind="warning">Socio baneado: no puede consultar rutinas ni ejercicios.</Notice>}
        {profileOpen && <form className="editor member-crystal-profile-form" onSubmit={changeProfile}>
          <MemberFields name={detail.member.name} dateOfBirth={detail.member.dateOfBirth} gender={detail.member.gender} />
          <button className="button button-secondary" type="submit" disabled={Boolean(action)}>Guardar datos</button>
        </form>}
      </>}
      </div>}
      {memberTab === "routines" && !detail.member.banned && <MemberModuleSection title="Rutinas asignadas">
        {!detail.routines.length && <p className="muted">Este socio todavía no tiene rutinas.</p>}
        <ul className="member-routine-cards">{detail.routines.map((routine) => <li key={routine.id} className="member-routine-card">
          <strong className="member-routine-name">{routine.routineName}</strong>
          <div className="member-routine-actions">
            <button className="button button-primary" type="button" onClick={() => void openMemberRoutine(routine)}>Registrar</button>
            <button className="button button-secondary" type="button" onClick={() => setEditing(routine)}>Editar</button>
            {detail.canRevealPin && <button className="button button-quiet" type="button" disabled={Boolean(action)} onClick={() => {
              if (!window.confirm(`¿Eliminar la rutina «${routine.routineName}»?`)) return;
              void run("routine", async () => {
                await api("routine-delete", { id: routine.id, userId: row.id });
                if (editing?.id === routine.id) setEditing(undefined);
                await reload();
              });
            }} aria-label={`Eliminar ${routine.routineName}`} title="Eliminar"><Trash2 size={17} aria-hidden /></button>}
          </div>
        </li>)}</ul>
        {editing && <DashboardDialog title={editing.routineName} close={() => setEditing(undefined)}>
          <RoutineEditor key={editing.id} api={api} data={data} routine={editing} refresh={reload}
            onCancel={() => setEditing(undefined)} onSaved={() => setEditing(undefined)} />
        </DashboardDialog>}
      </MemberModuleSection>}
      {memberTab === "records" && <section className="member-crystal-training-card" aria-label="Registro de entrenamientos">
      <RoutineHistory key={`workout-history-${row.id}`} api={api} staffUid={row.id} users={data.users} revision={detail.routines.length}
        onAssignRoutine={role === "instructor" || role === "admin" || role === "dev" ? () => {
          close();
          onAssignRoutine(row.id);
        } : undefined} />
      </section>}
    </>}
    {routineConflict && <DashboardDialog title="Sesión activa" close={() => setRoutineConflict(undefined)}>
      <p>Ya hay una sesión activa. Elegí si querés continuarla o cerrar la actual para iniciar esta rutina.</p>
      <div className="dialog-actions">
        <button className="button button-primary" type="button" onClick={() => void run("routine", async () => {
          await api("staff-workout-start", { uid: row.id, routineId: routineConflict.requested.id, forceReplace: true });
          setRoutineConflict(undefined); setTraining(routineConflict.requested);
        })}>Cerrar actual e iniciar esta</button>
        <button className="button button-secondary" type="button" onClick={() => {
          const activeRoutine = detail?.routines.find(({ id }) => id === routineConflict.active.routineId);
          setRoutineConflict(undefined); if (activeRoutine) setTraining(activeRoutine);
        }}>Ir a la sesión activa</button>
        <button className="button button-quiet" type="button" onClick={() => setRoutineConflict(undefined)}>Cancelar</button>
      </div>
    </DashboardDialog>}
    {training && <WorkoutRecordDialog key={training.id} api={api} routine={training} catalog={data.exercises}
      staffUid={row.id} close={() => setTraining(undefined)} saved={() => { void reload().catch((reason) => setError(errorMessage(reason))); }} />}
    {historyOpen && <DashboardDialog title="Historial del socio" close={() => setHistoryOpen(false)}>
      <div className="member-history-header">
        <HaloTabs value={historyTab} onValueChange={(value) => { setHistoryTab(String(value) as "attendance" | "payments"); setHistoryPage(0); }}>
          <HaloTabsList variant="pill"><HaloTabsTrigger value="attendance">Asistencias</HaloTabsTrigger><HaloTabsTrigger value="payments">Pagos</HaloTabsTrigger></HaloTabsList>
        </HaloTabs>
        <button className="button button-quiet" type="button" aria-label="Mostrar filtros" aria-expanded={historyFilterOpen}
          onClick={() => setHistoryFilterOpen((value) => !value)}><Filter size={17} /></button>
      </div>
      {historyFilterOpen && <div className="member-history-filters"><label>Desde<input type="date" value={historyFrom} onChange={(event) => { setHistoryFrom(event.target.value); setHistoryPage(0); }} /></label>
        <label>Hasta<input type="date" value={historyTo} onChange={(event) => { setHistoryTo(event.target.value); setHistoryPage(0); }} /></label>
        <button className="button button-quiet" type="button" onClick={() => { setHistoryFrom(""); setHistoryTo(""); setHistoryPage(0); }}>Limpiar</button></div>}
      {historyResult && historyTab === "attendance" && <section className="member-history-visuals member-history-attendance" aria-label="Resumen de asistencias">
        <div className="member-history-kpis">
          <div><span>Total asistencias</span><strong>{historyResult.total ?? historyResult.rows.length}</strong></div>
          <div><span>Promedio semanal</span><strong>{((historyResult.total ?? historyResult.rows.length) / 16).toFixed(1)}</strong></div>
          <div><span>Última visita</span><strong>{historyDate(historyResult.rows[0]?.date) ? historyShortDate.format(historyDate(historyResult.rows[0]?.date)!) : "—"}</strong></div>
        </div>
        <div className="member-history-chart-card attendance-heatmap-card"><h3>Últimas 16 semanas</h3>
          {historyResult.heatmap && <AttendanceHeatmap cells={historyResult.heatmap} />}
        </div>
      </section>}
      {historyResult && historyTab === "payments" && <section className="member-history-visuals member-history-payments" aria-label="Resumen de pagos">
        <div className="member-history-kpis">
          <div><span>Total abonado</span><strong>{money.format(historyResult.rows.reduce((sum, row) => sum + (row.amountCents ?? 0), 0) / 100)}</strong></div>
          <div><span>Pagos registrados</span><strong>{historyResult.rows.length}</strong></div>
          <div><span>Último plan</span><strong>{historyResult.rows[0]?.plan ?? "Sin plan"}</strong></div>
        </div>
        <div className="member-history-chart-card"><h3>Pagos por mes</h3>
          <AnalyticsLineChart valueLabel="$" data={paymentChartData(historyResult.rows)} height={220} />
        </div>
      </section>}
      {historyError && <Notice>{historyError}</Notice>}
      {historyLoading ? <Loading /> : <ul className="roster-list">{(historyResult?.rows ?? []).map((entry) => <li key={entry.id}>
        {historyDate(entry.date) ? localDate.format(historyDate(entry.date)!) : "Fecha de pago sin registrar"}
        {historyTab === "payments" && <> · {entry.plan ?? "Plan sin registrar"}{entry.amountCents != null && ` · ${money.format(entry.amountCents / 100)}`}</>}
      </li>)}</ul>}
      {!historyLoading && !historyError && !historyResult?.rows.length && <p className="muted">No hay registros para ese rango.</p>}
      <div className="staff-key-actions member-history-pagination"><button className="button button-secondary" type="button" disabled={!historyPage || historyLoading}
        onClick={() => setHistoryPage(historyPage - 1)}>Anterior</button>
        <button className="button button-secondary" type="button" disabled={!historyResult?.next || historyLoading}
          onClick={() => setHistoryPage(historyPage + 1)}>Siguiente</button></div>
    </DashboardDialog>}
  </DashboardDialog>;
}

function MemberModuleSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="editor member-dialog-section" aria-label={title}>
    <h3>{title}</h3>
    {children}
  </section>;
}
