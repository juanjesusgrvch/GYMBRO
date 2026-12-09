"use client";

import { Bell, ChartNoAxesColumnIncreasing, ClipboardList, Dumbbell, Plus, Printer, QrCode, UsersRound } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { type StaffRole } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { ExerciseCatalogPanel } from "./exercise-catalog-panel";
import { ExerciseMediaPicker } from "./exercise-media-picker";
import { DashboardDialog } from "./dashboard-fields";
import type { AdminData, CatalogExercise } from "@/lib/models";
import { Login } from "./login";
import { DeskPanel, useDesk } from "./desk";
import { DevConsole } from "./dev-console";
import { EditorStatus, useEditor } from "./routine-editor";
import { RoutineWorkspace } from "./routine-workspace";
import { MembersPanel } from "./members-panel";
import { StaffGym, useStaffApi } from "./staff-access";
import { Metrics } from "./staff-metrics";
import { DeveloperMemberPreview } from "./developer-member-preview";
import { Loading, Notice, Shell, useSession } from "./shared";

export function AdminScreen() {
  const { session } = useSession();
  if (session === undefined) return <Loading />;
  if (!session?.role) return <Login />;
  return <StaffPanel key={session.uid} role={session.role} initialGym={session.gymId} />;
}

function StaffPanel({ role, initialGym }: { role: StaffRole; initialGym: string }) {
  const [selectedGym, setSelectedGym] = useState<string>();
  const [perspective, setPerspective] = useState<StaffRole | "member">("dev");
  const gymId = role === "dev" ? selectedGym : initialGym;
  const area = role === "dev" ? "Desarrollo" : role === "admin" ? "Administración" : "Moderación";
  const localDeveloperPreview = role === "dev" && process.env.NODE_ENV === "development" && Boolean(gymId);
  const panelRole: StaffRole = role === "dev" && perspective !== "member" ? perspective : role;
  return <Shell area={area}>
    {role === "dev" && (gymId
      ? <button className="button button-secondary dev-back" type="button" onClick={() => setSelectedGym(undefined)}>Volver a gimnasios</button>
      : <DevConsole openGym={setSelectedGym} />)}
    {gymId && <StaffGym.Provider key={gymId} value={gymId}>
      {localDeveloperPreview && <div className="developer-preview-bar">
        <div><strong>Control de perspectiva local</strong><small>Solo cambia la vista; la sesión mantiene los permisos reales de Desarrollo.</small></div>
        <label>Ver como<select value={perspective} onChange={(event) => setPerspective(event.target.value as StaffRole | "member")}>
          <option value="dev">Desarrollo</option><option value="admin">Administrador</option>
          <option value="instructor">Instructor</option><option value="member">Socio</option>
        </select></label>
      </div>}
      {localDeveloperPreview && perspective === "member"
        ? <DeveloperMemberPreview key={gymId} />
        : <AdminPanel key={panelRole} role={panelRole} />}
    </StaffGym.Provider>}
  </Shell>;
}

const tabs = [
  { id: "desk", label: "Recepción", icon: Bell },
  { id: "metrics", label: "Indicadores", icon: ChartNoAxesColumnIncreasing },
  { id: "members", label: "Socios", icon: UsersRound },
  { id: "exercises", label: "Ejercicios", icon: Dumbbell },
  { id: "routines", label: "Rutinas", icon: ClipboardList },
  { id: "entry", label: "Ingreso", icon: QrCode },
] as const;

type Tab = typeof tabs[number]["id"];

function AdminPanel({ role }: { role: StaffRole }) {
  const [tab, setTab] = useState<Tab>(role === "instructor" ? "desk" : "metrics");
  const [routineTarget, setRoutineTarget] = useState<string>();
  const api = useStaffApi();
  const feed = useDesk();
  const [data, setData] = useState<AdminData>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  async function refresh() {
    setData(await api<AdminData>("admin"));
  }

  useEffect(() => {
    let current = true;
    api<AdminData>("admin").then((result) => { if (current) setData(result); })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, attempt]);

  return <>
    <section className="hero compact"><div><h1>{data?.gym.name ?? "Gestión del gimnasio"}</h1></div>
      <div className="hero-icon"><UsersRound size={52} strokeWidth={1.25} aria-hidden /></div>
    </section>
    <nav className="admin-tabs" aria-label="Secciones de administración">
      {tabs.filter(({ id }) => (id !== "entry" || role === "dev") && (id !== "metrics" || role !== "instructor")).map(({ id, label, icon: Icon }) => <button className={`admin-tab admin-tab-${id}`} type="button" key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>
        <Icon size={19} aria-hidden /> {label}{id === "desk" && feed.overflow > 0 && <small>+{feed.overflow}</small>}
      </button>)}
    </nav>
    <div className="desk-toasts" aria-live="polite" aria-atomic="true">
      {feed.toasts.map((name, index) => <div key={index} className="notice notice-success">{name} ingresó.</div>)}
    </div>
    {error ? <><Notice>{error}</Notice><button className="button button-secondary" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Reintentar</button></>
      : !data ? <Loading /> : <>
        {tab === "desk" && <DeskPanel feed={feed} members={data.users} refreshMembers={refresh} canManageLinks={role !== "instructor"} />}
        {tab === "metrics" && <Metrics data={data} refresh={refresh} canManageReviews={role === "dev"} openMembers={() => setTab("members")} />}
        {tab === "members" && <MembersPanel role={role} data={data} refresh={refresh} onEnrollmentChanged={() => void feed.refresh()}
          onAssignRoutine={(uid) => { setRoutineTarget(uid); setTab("routines"); }} />}
        {tab === "exercises" && <Exercises role={role} data={data} refresh={refresh} />}
        {tab === "routines" && <Routines data={data} refresh={refresh} initialTargetId={routineTarget}
          onInitialTargetHandled={() => setRoutineTarget(undefined)} />}
        {tab === "entry" && role === "dev" && data.checkInUrl && <GymQr gym={data.gym.name} url={data.checkInUrl}
          onRotate={(url) => setData((previous) => previous && { ...previous, checkInUrl: url })} />}
      </>}
  </>;
}

function Exercises({ role, data, refresh }: { role: StaffRole; data: AdminData; refresh: () => Promise<void> }) {
  const api = useStaffApi();
  const [creating, setCreating] = useState(false);
  return <>
    <ExerciseCatalogPanel api={api} exercises={data.exercises} users={data.users}
      actions={<button className="button button-primary" type="button" onClick={() => setCreating(true)}><Plus size={18} /> Nuevo ejercicio</button>}
      edit={(exercise) => <ExerciseEditOptions role={role} exercise={exercise} refresh={refresh} />} />
    {creating && <DashboardDialog title="Nuevo ejercicio" close={() => setCreating(false)}>
      <ExerciseEditOptions role={role} refresh={refresh} onSaved={() => setCreating(false)} />
    </DashboardDialog>}
  </>;
}

function ExerciseEditOptions({ role, exercise, refresh, onSaved }: {
  role: StaffRole; exercise?: CatalogExercise; refresh: () => Promise<void>; onSaved?: () => void;
}) {
  const api = useStaffApi();
  const [editing, setEditing] = useState(!exercise);
  const defaultGlobal = role === "dev" && (exercise?.scope === "global" || exercise?.id.startsWith("base-"));
  const [scope, setScope] = useState<"gym" | "global">(defaultGlobal ? "global" : "gym");
  const [general, setGeneral] = useState<CatalogExercise[]>();
  const [error, setError] = useState("");
  const target = scope === "gym" ? exercise : general?.find(({ id }) => id === exercise?.id);

  async function loadGlobalCatalog() {
    setGeneral(undefined);
    setError("");
    try {
      setGeneral(await api<CatalogExercise[]>("exercise-global-catalog"));
    } catch (reason) { setError(errorMessage(reason)); }
  }

  async function refreshGlobalCatalog() {
    await refresh();
    await loadGlobalCatalog();
  }

  async function pick(next: "gym" | "global") {
    setScope(next);
    setError("");
    if (next === "global" && exercise) await loadGlobalCatalog();
  }

  if (!editing) return <button className="button button-secondary" type="button" onClick={() => {
    setEditing(true);
    if (defaultGlobal) void loadGlobalCatalog();
  }}>Editar ejercicio</button>;
  return <div className="editor">
    {role === "dev" && <label>Guardar cambios en<select value={scope} onChange={(event) => void pick(event.target.value === "global" ? "global" : "gym")}>
      <option value="gym">Este gimnasio</option><option value="global">Catálogo general</option>
    </select></label>}
    {error && <Notice>{error}</Notice>}
    {exercise && scope === "global" && !general && !error && <Loading />}
    {exercise && scope === "global" && general && !target && <p className="muted">Este ejercicio pertenece al gimnasio.</p>}
    {(!exercise || target) && <div className="editor">
      {role === "dev" && scope === "global" && target && general &&
        <ExerciseMediaPicker exercise={target} api={api} refresh={refreshGlobalCatalog} />}
      <ExerciseEditor key={scope} exercise={target} scope={scope} refresh={refresh}
        canDelete={role === "dev" && Boolean(target?.createdBy) && (scope === "global" || target?.scope === "gym")}
        onSaved={() => { setEditing(false); onSaved?.(); }} />
    </div>}
  </div>;
}

function ExerciseEditor({ exercise, scope, refresh, onSaved, canDelete }: {
  exercise?: CatalogExercise; scope: "gym" | "global"; refresh: () => Promise<void>; onSaved: (id: string) => void; canDelete: boolean;
}) {
  const api = useStaffApi();
  const { save, busy, message } = useEditor(api, "exercise", refresh, onSaved);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteLock = useRef(false);
  const [variants, setVariants] = useState<{ key: string; variantId?: string }[]>(() => exercise?.variants.map(({ variantId }) => ({ key: variantId, variantId }))
    ?? [{ key: "new-0", variantId: undefined }]);
  const nextKey = useRef(1);

  useEffect(() => {
    if (exercise) setVariants(exercise.variants.map(({ variantId }) => ({ key: variantId, variantId })));
  }, [exercise]);

  async function remove() {
    if (!canDelete || !exercise || busy || deleteLock.current || !window.confirm(`¿Eliminar "${exercise.name}" del catálogo?`)) return;
    deleteLock.current = true;
    setDeleting(true);
    setDeleteError("");
    try {
      await api("exercise-delete", { id: exercise.id, scope });
      await refresh();
      onSaved("");
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      deleteLock.current = false;
      setDeleting(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleteLock.current) return;
    const form = new FormData(event.currentTarget);
    void save({
      id: exercise?.id, scope, name: form.get("name"), muscleGroup: form.get("muscleGroup"),
      techniqueRecommendation: form.get("technique"),
      variants: variants.map(({ key, variantId }) => ({ variantId, variantName: form.get(key) })),
    });
  }

  return <form className="editor" onSubmit={submit}>
    <h2>{exercise ? "Editar ejercicio" : "Alta de ejercicio"}</h2>
    <div className="editor-grid">
      <label>Nombre<input name="name" required maxLength={100} defaultValue={exercise?.name} /></label>
      <label>Grupo muscular<input name="muscleGroup" required maxLength={100} defaultValue={exercise?.muscleGroup} /></label>
    </div>
    <label>Recomendación técnica<textarea name="technique" required rows={3} maxLength={2000} defaultValue={exercise?.techniqueRecommendation} /></label>
    <fieldset className="repeat-fields"><legend>Variantes</legend>
      {variants.map(({ key, variantId }, index) => <div className="repeating-row" key={key}>
        <label>Variante {index + 1}<input name={key} required maxLength={100}
          defaultValue={exercise?.variants.find((item) => item.variantId === variantId)?.variantName} /></label>
        {!variantId && variants.length > 1 && <button className="button button-secondary" type="button"
          onClick={() => setVariants((previous) => previous.filter((item) => item.key !== key))}>Quitar</button>}
      </div>)}
      <button className="button button-secondary" type="button" disabled={variants.length >= 20}
        onClick={() => setVariants([...variants, { key: `new-${nextKey.current++}`, variantId: undefined }])}><Plus size={18} /> Agregar variante</button>
    </fieldset>
    {deleteError && <Notice>{deleteError}</Notice>}
    <EditorStatus busy={busy || deleting} message={message} />
    {exercise && canDelete && <button className="button button-secondary" type="button" disabled={busy || deleting}
      onClick={() => void remove()}>{deleting ? "Eliminando…" : "Eliminar"}</button>}
  </form>;
}

function Routines({ data, refresh, initialTargetId, onInitialTargetHandled }: {
  data: AdminData; refresh: () => Promise<void>; initialTargetId?: string; onInitialTargetHandled: () => void;
}) {
  const api = useStaffApi();
  return <RoutineWorkspace api={api} data={data} refresh={refresh} initialTargetId={initialTargetId}
    onInitialTargetHandled={onInitialTargetHandled} />;
}

function GymQr({ gym, url, onRotate }: { gym: string; url: string; onRotate: (url: string) => void }) {
  const api = useStaffApi();
  const input = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const [image, setImage] = useState<{ url: string; data: string }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const qr = image?.url === url ? image.data : "";

  async function generate(rotate: boolean) {
    if (locked.current) return;
    if (rotate && !window.confirm("¿Regenerar el QR? El código anterior dejará de registrar ingresos.")) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let current = url;
      if (rotate) {
        const previous = new URL(url).searchParams.get("qr");
        current = (await api<{ url: string }>("gym-qr-rotate", { previous })).url;
        onRotate(current);
        setNotice("Enlace actualizado. Reemplazá el QR de la entrada.");
      }
      setImage({ url: current, data: await QRCode.toDataURL(current, { width: 512, margin: 3 }) });
    } catch (reason) { setError(errorMessage(reason)); }
    finally { locked.current = false; setBusy(false); }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(url); setNotice("URL copiada."); }
    catch { input.current?.focus(); input.current?.select(); }
  }

  return <section className="admin-panel print-card">
    <h2>Ingreso a {gym}</h2>
    <label className="entry-tools">URL de asistencia<input readOnly value={url} ref={input} /></label>
    {error && <Notice>{error}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {qr && <img className="qr-image" src={qr} height={244} width={244} alt={`Código QR de asistencia de ${gym}`} />}
    <div className="staff-key-actions entry-tools">
      <button className="button button-primary" type="button" disabled={busy} onClick={() => void generate(false)}>Generar QR</button>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => void generate(true)}>Regenerar QR</button>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => void copy()}>Copiar URL</button>
      {qr && <button className="button button-secondary" type="button" disabled={busy} onClick={() => window.print()}><Printer size={19} /> Imprimir QR</button>}
    </div>
  </section>;
}
