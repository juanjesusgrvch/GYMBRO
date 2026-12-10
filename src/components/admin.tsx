"use client";

import { Bell, ChartNoAxesColumnIncreasing, ClipboardList, Dumbbell, Eye, Plus, Printer, QrCode, UsersRound } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { type StaffRole } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { ExerciseCatalogPanel } from "./exercise-catalog-panel";
import { ExerciseMediaPicker } from "./exercise-media-picker";
import { ExerciseMediaImage } from "./exercise-media-image";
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
import { GradientButtonGroup } from "./ui/gradient-button-group";
import { showPolishedToast } from "./ui/halo-toast";
import { CopyButton } from "./ui/copy-button";
import { ExternalLink } from "lucide-react";
import { HaloSelectField } from "./ui/halo-select-field";
import { HaloTabs, HaloTabsIndicator, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";

export function AdminScreen() {
  const { session } = useSession();
  if (session === undefined) return <Loading />;
  if (!session?.role) return <Login />;
  return <StaffPanel key={session.uid} role={session.role} initialGym={session.gymId} />;
}

function StaffPanel({ role, initialGym }: { role: StaffRole; initialGym: string }) {
  const [selectedGym, setSelectedGym] = useState<string>();
  const [perspective, setPerspective] = useState<StaffRole | "member" | "gif">("dev");
  const [gymName, setGymName] = useState("");
  const [perspectiveOpen, setPerspectiveOpen] = useState(false);
  const gymId = role === "dev" ? selectedGym : initialGym;
  const area = role === "dev" ? "Desarrollo" : role === "admin" ? "Administración" : "Moderación";
  const developerTools = role === "dev" && Boolean(gymId);
  const panelRole: StaffRole = role === "dev" && perspective !== "member" && perspective !== "gif" ? perspective : role;
  return <Shell area={area} title={gymName || undefined} actions={developerTools ? <button className="button button-quiet perspective-trigger" type="button"
    title="Cambiar perspectiva" aria-label="Cambiar perspectiva" onClick={() => setPerspectiveOpen(true)}><Eye size={18} aria-hidden /></button> : undefined}>
    {role === "dev" && (gymId
      ? <button className="button button-secondary dev-back" type="button" onClick={() => setSelectedGym(undefined)}>Volver a gimnasios</button>
      : <DevConsole openGym={(id, view = "dev") => { setSelectedGym(id); setPerspective(view); }} />)}
    {gymId && <StaffGym.Provider key={gymId} value={gymId}>
      {developerTools && perspectiveOpen && <DashboardDialog title="Cambiar perspectiva" close={() => setPerspectiveOpen(false)} leading={<Eye size={20} aria-hidden />}>
        <p className="muted">La sesión y los permisos de desarrollo se mantienen activos.</p>
        <HaloSelectField label="Ver como" value={perspective} onChange={(value) => { setPerspective(value as StaffRole | "member" | "gif"); setPerspectiveOpen(false); }}
          options={[{ value: "dev", label: "Desarrollo" }, { value: "admin", label: "Administrador" },
            { value: "instructor", label: "Moderador" }, { value: "member", label: "Socio" },
            { value: "gif", label: "Catálogo GIF" }]} />
      </DashboardDialog>}
      {developerTools && perspective === "member"
        ? <DeveloperMemberPreview key={gymId} />
        : <AdminPanel key={panelRole + ":" + perspective} role={panelRole} initialTab={perspective === "gif" ? "exercises" : undefined} onGymName={setGymName} />}
    </StaffGym.Provider>}
  </Shell>;
}

const tabs = [
  { id: "desk", label: "Recepción", icon: Bell, accent: "#e8ad51" },
  { id: "metrics", label: "Indicadores", icon: ChartNoAxesColumnIncreasing, accent: "#7cc9a4" },
  { id: "members", label: "Socios", icon: UsersRound, accent: "#8bb7e8" },
  { id: "exercises", label: "Ejercicios", icon: Dumbbell, accent: "#da83b7" },
  { id: "routines", label: "Rutinas", icon: ClipboardList, accent: "#d9e95a" },
  { id: "entry", label: "Ingreso", icon: QrCode, accent: "#9b91e7" },
] as const;

type Tab = typeof tabs[number]["id"];

function AdminPanel({ role, initialTab, onGymName }: { role: StaffRole; initialTab?: Tab; onGymName: (name: string) => void }) {
  const [tab, setTab] = useState<Tab>(initialTab ?? (role === "instructor" ? "desk" : "metrics"));
  const [routineTarget, setRoutineTarget] = useState<string>();
  const api = useStaffApi();
  const feed = useDesk();
  const [data, setData] = useState<AdminData>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const lastArrivalToast = useRef("");

  useEffect(() => {
    const latest = feed.toasts.at(-1);
    if (!latest || latest === lastArrivalToast.current) return;
    lastArrivalToast.current = latest;
    showPolishedToast({ title: `${latest} ingresó`, description: "Se registró el ingreso al gimnasio.", duration: 4200 });
  }, [feed.toasts]);

  async function refresh() {
    setData(await api<AdminData>("admin"));
  }

  useEffect(() => {
    let current = true;
    api<AdminData>("admin").then((result) => { if (current) { setData(result); onGymName(result.gym.name); } })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, attempt]);

  return <>
    <GradientButtonGroup activeId={tab} onChange={(id) => setTab(id as Tab)}
      items={tabs.filter(({ id }) => (id !== "entry" || role === "dev") && (id !== "metrics" || role !== "instructor"))
        .map(({ id, label, icon: Icon, accent }) => ({ id, label: id === "desk" && feed.overflow > 0 ? `${label} +${feed.overflow}` : label,
          icon: <Icon size={19} aria-hidden />, accent }))} />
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
    {role === "dev" && <HaloSelectField label="Guardar cambios en" value={scope} onChange={(value) => void pick(value === "global" ? "global" : "gym")}
      options={[{ value: "gym", label: "Este gimnasio" }, { value: "global", label: "Catálogo general" }]} />}
    {error && <Notice>{error}</Notice>}
    {exercise && scope === "global" && !general && !error && <Loading />}
    {exercise && scope === "global" && general && !target && <p className="muted">Este ejercicio pertenece al gimnasio.</p>}
    {(!exercise || target) && <div className="editor">
      {target && ((role === "dev" && scope === "global" && general) || scope === "gym") &&
        <ExerciseMediaPicker exercise={target} api={api} refresh={scope === "global" ? refreshGlobalCatalog : refresh} scope={scope} />}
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
  const [selectedVariant, setSelectedVariant] = useState(0);

  useEffect(() => {
    if (exercise) { setVariants(exercise.variants.map(({ variantId }) => ({ key: variantId, variantId }))); setSelectedVariant(0); }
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
      videoUrl: form.get("videoUrl") || null,
      variants: variants.map(({ key, variantId }) => ({ variantId, variantName: form.get(`${key}-name`), implement: form.get(`${key}-implement`) })),
    });
  }

  return <form className="editor" onSubmit={submit}>
    <h2>{exercise ? "Editar ejercicio" : "Alta de ejercicio"}</h2>
    {exercise && <div className="exercise-media-current"><ExerciseMediaImage referenceId={exercise.mediaReferenceId} src={exercise.iconUrl} alt="Imagen actual del ejercicio" /></div>}
    <div className="editor-grid">
      <label>Nombre<input name="name" required maxLength={100} defaultValue={exercise?.name} /></label>
      <label>Grupo muscular<input name="muscleGroup" required maxLength={100} defaultValue={exercise?.muscleGroup} /></label>
    </div>
    <label>Recomendación técnica<textarea name="technique" rows={3} maxLength={2000} defaultValue={exercise?.techniqueRecommendation} /></label>
    <label>Enlace de video<input name="videoUrl" type="url" maxLength={2048} placeholder="https://" defaultValue={exercise?.videoUrl ?? ""} /></label>
    <HaloTabs value={String(selectedVariant)} onValueChange={(value) => setSelectedVariant(Number(value))}>
      <HaloTabsList variant="outline" className="exercise-editor-variant-tabs">
        {variants.map(({ key }, index) => <HaloTabsTrigger key={key} value={String(index)}>Variante {index + 1}</HaloTabsTrigger>)}
        <HaloTabsIndicator variant="pill" />
      </HaloTabsList>
    </HaloTabs>
    <fieldset className="exercise-variant-editor">
      {variants.map(({ key, variantId }, index) => {
        const current = exercise?.variants.find((item) => item.variantId === variantId);
        if (index !== selectedVariant) return <div key={key}><input type="hidden" name={`${key}-name`} defaultValue={current?.variantName} /><input type="hidden" name={`${key}-implement`} defaultValue={current?.implement ?? ""} /></div>;
        return <div className="repeating-row" key={key}>
          <label>Variante<input name={`${key}-name`} required maxLength={100} defaultValue={current?.variantName} /></label>
          <label>Implemento<input name={`${key}-implement`} maxLength={100} defaultValue={current?.implement} /></label>
          {!variantId && variants.length > 1 && <button className="button button-secondary" type="button" onClick={() => setVariants((previous) => previous.filter((item) => item.key !== key))}>Quitar</button>}
        </div>;
      })}
      <button className="button button-secondary" type="button" disabled={variants.length >= 20}
        onClick={() => { setVariants([...variants, { key: `new-${nextKey.current++}`, variantId: undefined }]); setSelectedVariant(variants.length); }}><Plus size={18} /> Agregar variante</button>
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

  return <section className="admin-panel print-card">
    <h2>Ingreso a {gym}</h2>
    <label className="entry-tools">URL de asistencia<div className="url-copy-row"><input readOnly value={url} />
      <CopyButton value={url} aria-label="Copiar URL de asistencia" title="Copiar URL" />
      <a className="button button-secondary" href={url} target="_blank" rel="noopener noreferrer" aria-label="Abrir URL de asistencia"><ExternalLink size={17} /></a>
    </div></label>
    {error && <Notice>{error}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {qr && <img className="qr-image" src={qr} height={244} width={244} alt={`Código QR de asistencia de ${gym}`} />}
    <div className="staff-key-actions entry-tools">
      <button className="button button-primary" type="button" disabled={busy} onClick={() => void generate(false)}>Generar QR</button>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => void generate(true)}>Regenerar QR</button>
      {qr && <button className="button button-secondary" type="button" disabled={busy} onClick={() => window.print()}><Printer size={19} /> Imprimir QR</button>}
    </div>
  </section>;
}
