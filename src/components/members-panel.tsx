"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { StaffRole } from "@/lib/access";
import type { AdminData, MemberDetail, MemberFilters, MemberRosterPage, MemberRosterRow, Routine, TrainingPlan } from "@/lib/models";
import { addCalendarDays } from "@/lib/rules";
import { errorMessage } from "@/lib/api";
import { DashboardDialog, MemberFields, localDate, money } from "./dashboard-fields";
import { HaloSelectField } from "./ui/halo-select-field";
import { EnrollmentConfirmation, EnrollmentDialog, useEnrollmentDialog } from "./enrollment-dialog";
import { RoutineEditor } from "./routine-editor";
import { RoutineHistory } from "./workout-history";
import { WorkoutRecordDialog } from "./workout-record";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";

function expiryLabel(expiry: MemberRosterRow["paymentExpiryDate"], today: AdminData["today"]) {
  if (!expiry) return "Cuota pendiente";
  const date = expiry.split("-").reverse().join("/");
  if (expiry <= today) return `Cuota vencida el ${date}`;
  return expiry < addCalendarDays(today, 3) ? `Próximo a vencer el ${date}` : `Cuota vigente hasta el ${date}`;
}

export function MembersPanel({ role, data, refresh, onEnrollmentChanged, onAssignRoutine }: {
  role: StaffRole; data: AdminData; refresh: () => Promise<void>; onEnrollmentChanged: () => void; onAssignRoutine: (uid: string) => void;
}) {
  const api = useStaffApi();
  const enrollment = useEnrollmentDialog();
  const [roster, setRoster] = useState<MemberRosterPage>();
  const [selected, setSelected] = useState<MemberRosterRow>();
  const [searchMode, setSearchMode] = useState<"name" | "pin">("name");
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

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = term.trim();
    setPage(1);
    setSearch(value ? { [searchMode]: value } : {});
  }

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
    <form className="member-directory-search" role="search" onSubmit={submitSearch}>
      <HaloSelectField label="Buscar por" value={searchMode} options={[{ value: "name", label: "Nombre" }, { value: "pin", label: "PIN" }]} onChange={(value) => {
        setSearchMode(value === "pin" ? "pin" : "name");
        setTerm("");
        setSearch({});
        setPage(1);
      }} />
      <label>{searchMode === "pin" ? "PIN de 4 a 12 dígitos" : "Nombre del socio"}
        <input type={searchMode === "pin" ? "password" : "search"} autoComplete="off"
          maxLength={searchMode === "pin" ? 12 : 100} inputMode={searchMode === "pin" ? "numeric" : "search"}
          pattern={searchMode === "pin" ? "[0-9]{4,12}" : undefined} value={term} onChange={(event) => setTerm(event.target.value)} />
      </label>
      <div className="staff-key-actions">
        <button className="button button-secondary" type="submit">Buscar</button>
        <button className="button button-secondary" type="button" onClick={() => setShowFilters(true)}>
          {filterCount ? `Filtros (${filterCount})` : "Filtros"}
        </button>
        {(term || search.name || search.pin) && <button className="button button-quiet" type="button" onClick={() => {
          setTerm(""); setSearch({}); setPage(1);
        }}>Limpiar búsqueda</button>}
      </div>
    </form>
    {(enrollment.error || error || planError) && <Notice>{enrollment.error || error || planError}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {closedPin && <EnrollmentConfirmation pin={closedPin} homeCode={closedHomeCode} hide={() => {
      setClosedPin(""); setClosedHomeCode("");
    }} />}
    {!roster && !error && <Loading />}
    {roster && (roster.rows.length ? <>
      <ol className="member-directory ticket-list" start={first} key={roster.page} aria-label="Listado de socios">
        {roster.rows.map((row, index) => <li key={row.id}><button className={`button button-secondary${row.paymentExpiryDate && row.paymentExpiryDate <= data.today ? " member-row-expired" : ""}`} type="button" onClick={() => setSelected(row)}>
          <span className="member-row-name"><span aria-hidden="true">{first + index}</span><strong>{row.name}</strong></span>
          <span>{expiryLabel(row.paymentExpiryDate, data.today)}</span>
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
  return <DashboardDialog title="Filtrar socios" close={close}>
    <form className="editor" onSubmit={submit}>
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
      <div className="staff-key-actions">
        <button className="button button-primary" type="submit">Aplicar filtros</button>
        <button className="button button-quiet" type="button" onClick={() => apply({})}>Quitar filtros</button>
      </div>
    </form>
  </DashboardDialog>;
}

function MemberDialog({ row, role, data, refresh, close, onDeleted, onAssignRoutine }: {
  row: MemberRosterRow; role: StaffRole; data: AdminData; refresh: () => Promise<void>; close: () => void; onDeleted: () => void;
  onAssignRoutine: (uid: string) => void;
}) {
  const api = useStaffApi();
  const [detail, setDetail] = useState<MemberDetail>();
  const [page, setPage] = useState(0);
  const [routines, setRoutines] = useState(false);
  const [editing, setEditing] = useState<Routine>();
  const [training, setTraining] = useState<Routine>();
  const [profileOpen, setProfileOpen] = useState(false);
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

  return <DashboardDialog title={detail?.member.name ?? row.name} close={close}>
    {error && <Notice>{error}</Notice>}
    {!detail && !error && <Loading />}
    {detail && <>
      <Notice kind="warning">{expiryLabel(detail.member.paymentExpiryDate, data.today)}</Notice>
      <div className="editor-grid">
        <p><strong>Edad</strong> {detail.member.age ?? "Sin dato"}{detail.member.age && !detail.member.birthYear ? " (registro anterior)" : ""}</p>
        <p><strong>Género</strong> {detail.member.gender ?? "Sin dato"}</p>
      </div>
      <div className="staff-key-actions">
      {detail.member.homeCode && <p><strong>Código personal</strong> {detail.member.homeCode}</p>}
      {detail.canRevealPin && <button className="button button-secondary" type="button" disabled={Boolean(action)} onClick={() => {
          if (pin !== undefined) setPin(undefined);
          else void run("pin", async () => setPin((await api<{ pin: string | null }>("member-pin", { uid: row.id })).pin));
        }}>{pin === undefined ? "Mostrar PIN" : "Ocultar PIN"}</button>}
        <button className="button button-secondary" type="button" aria-expanded={routines} onClick={() => setRoutines(!routines)}>
          Rutinas asignadas
        </button>
      </div>
      {pin === null ? <p className="muted">PIN anterior. Administración puede asignar uno nuevo para habilitar la consulta.</p>
        : pin !== undefined && <p>PIN <strong>{pin}</strong></p>}
      {role !== "instructor" && <form className="editor" onSubmit={changePin}>
        <label>Nuevo PIN (4 a 12 dígitos)<input name="pin" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4}
          maxLength={12} autoComplete="off" required /></label>
        <button className="button button-secondary" type="submit" disabled={Boolean(action)}>Cambiar PIN</button>
      </form>}
      {role !== "instructor" && <>
        <div className="staff-key-actions">
          <button className="button button-secondary" type="button" aria-expanded={profileOpen}
            onClick={() => setProfileOpen(!profileOpen)}>Editar datos del socio</button>
          <button className="button button-quiet" type="button" disabled={Boolean(action)} onClick={() => {
            if (!window.confirm(`¿Dar de baja a «${detail.member.name}»? Perderá el acceso y se conservará su historial.`)) return;
            void run("archive", async () => {
              await api("member-delete", { uid: row.id });
              onDeleted();
            });
          }}>Eliminar socio</button>
        </div>
        {profileOpen && <form className="editor" onSubmit={changeProfile}>
          <MemberFields name={detail.member.name} dateOfBirth={detail.member.dateOfBirth} gender={detail.member.gender} />
          <button className="button button-secondary" type="submit" disabled={Boolean(action)}>Guardar datos</button>
        </form>}
      </>}
      {routines && <MemberModuleSection title="Rutinas asignadas">
        {!detail.routines.length && <p className="muted">Este socio todavía no tiene rutinas.</p>}
        <ul className="roster-list">{detail.routines.map((routine) => <li key={routine.id}>
          <strong>{routine.routineName}</strong>
          <div className="staff-key-actions">
            <button className="button button-primary" type="button" onClick={() => setTraining(routine)}>Registrar entrenamiento</button>
            <button className="button button-secondary" type="button" onClick={() => setEditing(routine)}>Editar</button>
            {detail.canRevealPin && <button className="button button-quiet" type="button" disabled={Boolean(action)} onClick={() => {
              if (!window.confirm(`¿Eliminar la rutina «${routine.routineName}»?`)) return;
              void run("routine", async () => {
                await api("routine-delete", { id: routine.id, userId: row.id });
                if (editing?.id === routine.id) setEditing(undefined);
                await reload();
              });
            }}>Eliminar</button>}
          </div>
        </li>)}</ul>
        {editing && <RoutineEditor key={editing.id} api={api} data={data} routine={editing} refresh={reload}
          onCancel={() => setEditing(undefined)} onSaved={() => setEditing(undefined)} />}
      </MemberModuleSection>}
      <RoutineHistory key={`workout-history-${row.id}`} api={api} staffUid={row.id} users={data.users} revision={detail.routines.length}
        onAssignRoutine={role === "instructor" || role === "admin" || role === "dev" ? () => {
          close();
          onAssignRoutine(row.id);
        } : undefined} />
      {detail.history && <MemberModuleSection title="Historial del socio">
        <div className="editor-grid">
          <section><h4>Asistencias</h4><ul>{detail.history.visits.map((date) => <li key={date}>{localDate.format(new Date(date))}</li>)}</ul>
            {!detail.history.visits.length && <p className="muted">Sin asistencias en esta página.</p>}</section>
          <section><h4>Pagos</h4><ul>{detail.history.payments.map((entry) => <li key={entry.id}>
            {entry.date ? localDate.format(new Date(entry.date)) : "Fecha de pago sin registrar"} · {entry.plan ?? "Plan sin registrar"}
            {entry.amountCents !== null && ` · ${money.format(entry.amountCents / 100)}`}
          </li>)}</ul>{!detail.history.payments.length && <p className="muted">Sin pagos en esta página.</p>}</section>
        </div>
        <div className="staff-key-actions">
          <button className="button button-secondary" type="button" disabled={!page}
            onClick={() => { setDetail(undefined); setPage(page - 1); }}>Anterior</button>
          <button className="button button-secondary" type="button" disabled={detail.history.next === null}
            onClick={() => { setDetail(undefined); setPage(page + 1); }}>Siguiente</button>
        </div>
      </MemberModuleSection>}
    </>}
    {training && <WorkoutRecordDialog key={training.id} api={api} routine={training} catalog={data.exercises}
      staffUid={row.id} close={() => setTraining(undefined)} saved={() => { void reload().catch((reason) => setError(errorMessage(reason))); }} />}
  </DashboardDialog>;
}

function MemberModuleSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="editor member-dialog-section" aria-label={title}>
    <h3>{title}</h3>
    {children}
  </section>;
}
