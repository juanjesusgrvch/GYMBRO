"use client";

import { Bell, ChartNoAxesColumnIncreasing, ClipboardList, Dumbbell, Pencil, Plus, Printer, QrCode, Trash2, UsersRound } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { type StaffRole } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { ExerciseCatalogPanel } from "./exercise-catalog-panel";
import { ExerciseGeneralEditor } from "./exercise-general-editor";
import { ExerciseMediaPicker } from "./exercise-media-picker";
import { ExerciseMediaImage } from "./exercise-media-image";
import { DashboardDialog } from "./dashboard-fields";
import type { AdminData, CatalogExercise, GymMachine, MachineExerciseItem } from "@/lib/models";
import { Login } from "./login";
import { DeskPanel, useDesk } from "./desk";
import { DevConsole } from "./dev-console";
import { EditorStatus, useEditor } from "./routine-editor";
import { RoutineWorkspace } from "./routine-workspace";
import { MembersPanel } from "./members-panel";
import { StaffGym, useStaffApi } from "./staff-access";
import { Metrics } from "./staff-metrics";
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
  const [gymName, setGymName] = useState("");
  const [gymLogoUrl, setGymLogoUrl] = useState<string | null>(null);
  const gymId = role === "dev" ? selectedGym : initialGym;
  const area = role === "dev" ? "Desarrollo" : role === "admin" ? "Administración" : "Moderación";
  return <Shell area={area} title={gymName || undefined} logoUrl={gymLogoUrl}>
    {role === "dev" && (gymId
      ? <button className="button button-secondary dev-back" type="button" onClick={() => setSelectedGym(undefined)}>Volver a gimnasios</button>
      : <DevConsole openGym={(id) => setSelectedGym(id)} />)}
    {gymId && <StaffGym.Provider key={gymId} value={gymId}>
      {/* El panel respeta siempre el rol real de la sesión. */}
      <AdminPanel key={gymId} role={role} onGym={(gym) => { setGymName(gym.name); setGymLogoUrl(gym.logoUrl ?? null); }} />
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

function AdminPanel({ role, initialTab, onGym }: { role: StaffRole; initialTab?: Tab; onGym: (gym: AdminData["gym"]) => void }) {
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
    api<AdminData>("admin").then((result) => { if (current) { setData(result); onGym(result.gym); } })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, attempt]);

  return <>
    <GradientButtonGroup activeId={tab} onChange={(id) => setTab(id as Tab)}
      items={tabs.filter(({ id }) => (id !== "metrics" || role !== "instructor"))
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
        {tab === "entry" && (role === "dev" || role === "admin") && data.checkInUrl && <GymQr gym={data.gym.name} url={data.checkInUrl} />}
        {tab === "entry" && <MachinesPanelV2 role={role} exercises={data.exercises} />}
      </>}
  </>;
}

function Exercises({ role, data, refresh }: { role: StaffRole; data: AdminData; refresh: () => Promise<void> }) {
  const api = useStaffApi();
  const [generalEditor, setGeneralEditor] = useState(false);
  if (generalEditor) return <ExerciseGeneralEditor api={api} exercises={data.exercises} role={role} refresh={refresh} back={() => setGeneralEditor(false)} />;
  return <>
    <ExerciseCatalogPanel api={api} exercises={data.exercises} users={data.users}
      actions={<button className="button button-primary" type="button" onClick={() => setGeneralEditor(true)}>Editor general de ejercicios</button>}
      edit={(exercise) => <ExerciseEditOptions role={role} exercise={exercise} refresh={refresh} />} />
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

  if (!editing) return <button className="button button-secondary exercise-edit-trigger" type="button" aria-label="Editar ejercicio" title="Editar ejercicio" onClick={() => {
    setEditing(true);
    if (defaultGlobal) void loadGlobalCatalog();
  }}><Pencil size={17} aria-hidden /></button>;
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

function GymQr({ gym, url }: { gym: string; url: string }) {
  const locked = useRef(false);
  const [image, setImage] = useState<{ url: string; data: string }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const qr = image?.url === url ? image.data : "";

  async function generate() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const current = url;
        setNotice("Enlace actualizado. Reemplazá el QR de la entrada.");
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
      <button className="button button-primary" type="button" disabled={busy} onClick={() => void generate()}>Generar QR</button>
      {qr && <button className="button button-secondary" type="button" disabled={busy} onClick={() => window.print()}><Printer size={19} /> Imprimir QR</button>}
    </div>
  </section>;
}

function MachinesPanelV2({ role, exercises }: { role: StaffRole; exercises: CatalogExercise[] }) {
  const api = useStaffApi();
  const [machines, setMachines] = useState<GymMachine[]>();
  const [selected, setSelected] = useState<GymMachine>();
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<MachineExerciseItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  useEffect(() => { void api<GymMachine[]>("machines-list").then(setMachines).catch((reason) => setMessage(errorMessage(reason))); }, [api]);
  function select(machine: GymMachine) {
    const items = machine.items?.length ? machine.items : machine.exerciseIds.flatMap((exerciseId) => exercises.find((item) => item.id === exerciseId)?.variants.map((variant) => ({ exerciseId, variantId: variant.variantId })) ?? []);
    setSelected(machine); setDraft(items); setQuery(""); setMessage("");
  }
  async function save() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const result = await api<{ items: MachineExerciseItem[]; exerciseIds: string[] }>("machine-exercises-save", { id: selected.id, items: draft, exerciseIds: [] });
      setMachines((items) => items?.map((item) => item.id === selected.id ? { ...item, items: result.items, exerciseIds: result.exerciseIds } : item));
      setSelected((item) => item ? { ...item, items: result.items, exerciseIds: result.exerciseIds } : item);
      setMessage("Ejercicios guardados.");
    } catch (reason) { setMessage(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  const term = normalize(query.trim());
  const available = exercises.flatMap((exercise) => exercise.variants.flatMap((variant) => {
    if (draft.some((item) => item.exerciseId === exercise.id && item.variantId === variant.variantId)) return [];
    const text = normalize([exercise.name, exercise.muscleGroup, variant.variantName, variant.implement].filter(Boolean).join(" "));
    return !term || text.includes(term) ? [{ exercise, variant }] : [];
  }));
  return <section className="admin-panel machine-admin-panel"><div className="desk-heading"><h2>Máquinas NFC / QR</h2>{role === "dev" && <div className="machine-create-row"><input value={name} placeholder="Nombre de máquina" onChange={(event) => setName(event.target.value)} /><button className="button button-primary" type="button" disabled={busy || !name.trim()} onClick={async () => { setBusy(true); try { const machine = await api<GymMachine>("machine-create", { name: name.trim() }); setMachines((items) => [...(items ?? []), machine]); setName(""); setMessage("Máquina creada."); } catch (reason) { setMessage(errorMessage(reason)); } finally { setBusy(false); } }}><Plus size={17} /> Crear</button></div>}</div>
    {message && <Notice kind={message.includes("guardados") || message.includes("creada") ? "success" : "error"}>{message}</Notice>}
    {!machines ? <Loading /> : <div className="machine-admin-list">{machines.map((machine) => <article className={`machine-admin-card${selected?.id === machine.id ? " is-selected" : ""}`} key={machine.id}><button type="button" className="machine-admin-select" onClick={() => select(machine)}><strong>{machine.name}</strong><small>{machine.items?.length || machine.exerciseIds.length} variantes</small></button><div className="machine-admin-actions"><CopyButton value={machine.url ?? ""} aria-label="Copiar enlace de máquina" title="Copiar enlace" /><a className="button button-secondary" href={machine.url} target="_blank" rel="noreferrer" aria-label="Abrir máquina">↗</a></div></article>)}</div>}
    {selected && <div className="machine-exercise-editor"><h3>Ejercicios de {selected.name}</h3><input type="search" value={query} placeholder="Buscar ejercicio, variante o implemento" onChange={(event) => setQuery(event.target.value)} /><div className="machine-exercise-pills">{draft.map((item) => { const exercise = exercises.find((entry) => entry.id === item.exerciseId); const variant = exercise?.variants.find((entry) => entry.variantId === item.variantId); return <button className="button button-secondary" type="button" key={`${item.exerciseId}:${item.variantId}`} onClick={() => setDraft((items) => items.filter((entry) => entry.exerciseId !== item.exerciseId || entry.variantId !== item.variantId))}>{exercise?.name ?? item.exerciseId} · {variant?.variantName ?? item.variantId}{variant?.implement ? ` · ${variant.implement}` : ""} ×</button>; })}</div><div className="machine-exercise-options">{available.slice(0, 24).map(({ exercise, variant }) => <button className="button button-quiet" type="button" key={`${exercise.id}:${variant.variantId}`} onClick={() => setDraft((items) => [...items, { exerciseId: exercise.id, variantId: variant.variantId }])}><Plus size={15} /> {exercise.name} · {variant.variantName}{variant.implement ? ` · ${variant.implement}` : ""}</button>)}</div><button className="button button-primary" type="button" disabled={busy} onClick={() => void save()}>Guardar ejercicios</button></div>}
  </section>;
}

function MachinesPanelLegacy({ role, exercises }: { role: StaffRole; exercises: CatalogExercise[] }) {
  const api = useStaffApi();
  const [machines, setMachines] = useState<GymMachine[]>();
  const [selected, setSelected] = useState<GymMachine>();
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { void api<GymMachine[]>("machines-list").then(setMachines).catch((reason) => setMessage(errorMessage(reason))); }, [api]);
  function select(machine: GymMachine) {
    setSelected(machine);
    const legacy = machine.items?.length ? machine.items : machine.exerciseIds.flatMap((exerciseId) => {
      const exercise = exercises.find((item) => item.id === exerciseId);
      return exercise?.variants.map((variant) => ({ exerciseId, variantId: variant.variantId })) ?? [];
    });
    setDraft(legacy); setQuery(""); setMessage("");
  }
  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true); try { const machine = await api<GymMachine>("machine-create", { name: name.trim() }); setMachines((items) => [...(items ?? []), machine].sort((a, b) => a.name.localeCompare(b.name, "es"))); setName(""); setMessage("Máquina creada."); } catch (reason) { setMessage(errorMessage(reason)); } finally { setBusy(false); }
  }
  async function save() {
    if (!selected || busy) return;
    setBusy(true); try { const result = await api<{ items: MachineExerciseItem[]; exerciseIds: string[] }>("machine-exercises-save", { id: selected.id, items: draft, exerciseIds: [] }); setMachines((items) => items?.map((item) => item.id === selected.id ? { ...item, items: result.items, exerciseIds: result.exerciseIds } : item)); setMessage("Ejercicios guardados."); } catch (reason) { setMessage(errorMessage(reason)); } finally { setBusy(false); }
  }
  async function remove(machine: GymMachine) {
    if (role !== "dev" || !window.confirm(`¿Eliminar ${machine.name}?`)) return;
    setBusy(true); try { await api("machine-delete", { id: machine.id }); setMachines((items) => items?.filter((item) => item.id !== machine.id)); if (selected?.id === machine.id) setSelected(undefined); } catch (reason) { setMessage(errorMessage(reason)); } finally { setBusy(false); }
  }
  const available = exercises.filter((exercise) => !draft.includes(exercise.id) && (!query.trim() || exercise.name.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es"))));
  return <section className="admin-panel machine-admin-panel"><div className="desk-heading"><h2>Máquinas NFC / QR</h2>{role === "dev" && <div className="machine-create-row"><input value={name} placeholder="Nombre de máquina" onChange={(event) => setName(event.target.value)} /><button className="button button-primary" type="button" disabled={busy || !name.trim()} onClick={() => void create()}><Plus size={17} /> Crear</button></div>}</div>
    {message && <Notice kind={message.includes("guardados") || message.includes("creada") ? "success" : "error"}>{message}</Notice>}
    {!machines ? <Loading /> : <div className="machine-admin-list">{machines.map((machine) => <article className={`machine-admin-card${selected?.id === machine.id ? " is-selected" : ""}`} key={machine.id}><button type="button" className="machine-admin-select" onClick={() => select(machine)}><strong>{machine.name}</strong><small>{machine.exerciseIds.length} ejercicios</small></button><div className="machine-admin-actions"><CopyButton value={machine.url ?? ""} aria-label="Copiar enlace de máquina" title="Copiar enlace" /><a className="button button-secondary" href={machine.url} target="_blank" rel="noreferrer" aria-label="Abrir máquina">↗</a>{role === "dev" && <button className="button button-quiet" type="button" onClick={() => void remove(machine)} aria-label="Eliminar máquina"><Trash2 size={16} /></button>}</div></article>)}</div>}
    {selected && <div className="machine-exercise-editor"><h3>Ejercicios de {selected.name}</h3><input type="search" value={query} placeholder="Buscar ejercicio" onChange={(event) => setQuery(event.target.value)} /><div className="machine-exercise-pills">{draft.map((id) => { const exercise = exercises.find((item) => item.id === id); return <button className="button button-secondary" type="button" key={id} onClick={() => setDraft((items) => items.filter((item) => item !== id))}>{exercise?.name ?? id} ×</button>; })}</div><div className="machine-exercise-options">{available.slice(0, 12).map((exercise) => <button className="button button-quiet" type="button" key={exercise.id} onClick={() => setDraft((items) => [...items, exercise.id])}><Plus size={15} /> {exercise.name}</button>)}</div><button className="button button-primary" type="button" disabled={busy} onClick={() => void save()}>Guardar ejercicios</button></div>}
  </section>;
}
