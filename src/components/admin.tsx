"use client";

import { Bell, ChartNoAxesColumnIncreasing, CalendarPlus, ClipboardList, Dumbbell, Plus, Printer, QrCode, UsersRound } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { type StaffRole } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import type { AdminData, Exercise, RenewalDays, Routine, User } from "@/lib/models";
import { isExpired } from "@/lib/rules";
import { Login } from "./login";
import { DeskPanel, useDesk } from "./desk";
import { DevConsole } from "./dev-console";
import { StaffGym, useStaffApi } from "./staff-access";
import { Metrics, Roster } from "./staff-metrics";
import { formatDate, Loading, Notice, Shell, useSession } from "./shared";

export function AdminScreen() {
  const { session, configurationError } = useSession();
  if (session === undefined) return <Loading />;
  if (!session?.role) return <Login configurationError={configurationError} />;
  return <StaffPanel key={session.uid} role={session.role} initialGym={session.gymId} />;
}

function StaffPanel({ role, initialGym }: { role: StaffRole; initialGym: string }) {
  const [selectedGym, setSelectedGym] = useState<string>();
  const gymId = role === "dev" ? selectedGym : initialGym;
  const area = role === "dev" ? "Desarrollo" : role === "admin" ? "Administración" : "Moderación";
  return <Shell area={area}>
    {role === "dev" && (gymId
      ? <button className="button button-secondary dev-back" type="button" onClick={() => setSelectedGym(undefined)}>Volver a gimnasios</button>
      : <DevConsole openGym={setSelectedGym} />)}
    {gymId && <StaffGym.Provider key={gymId} value={gymId}>
      <AdminPanel role={role} />
    </StaffGym.Provider>}
  </Shell>;
}

const tabs = [
  { id: "desk", label: "Recepción", icon: Bell },
  { id: "metrics", label: "Indicadores", icon: ChartNoAxesColumnIncreasing },
  { id: "members", label: "Socios", icon: UsersRound },
  { id: "exercises", label: "Ejercicios", icon: Dumbbell },
  { id: "routines", label: "Rutinas", icon: ClipboardList },
  { id: "qr", label: "QR", icon: QrCode },
] as const;

type Tab = typeof tabs[number]["id"];

function AdminPanel({ role }: { role: StaffRole }) {
  const [tab, setTab] = useState<Tab>(role === "instructor" ? "desk" : "metrics");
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
      {tabs.filter(({ id }) => role !== "instructor" || id !== "exercises").map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>
        <Icon size={19} aria-hidden /> {label}{id === "desk" && feed.overflow > 0 && <small>+{feed.overflow}</small>}
      </button>)}
    </nav>
    <div className="desk-toasts" aria-live="polite" aria-atomic="true">
      {feed.toasts.map((name, index) => <div key={index} className="notice notice-success">{name} ingresó.</div>)}
    </div>
    {error ? <><Notice>{error}</Notice><button className="button button-secondary" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Reintentar</button></>
      : !data ? <Loading /> : <>
        {tab === "desk" && <DeskPanel feed={feed} members={data.users} refreshMembers={refresh} />}
        {tab === "metrics" && <Metrics data={data} refresh={refresh} canManageReviews={role !== "instructor"} />}
        {tab === "members" && (role === "instructor" ? <Roster data={data} /> : <Members data={data} refresh={refresh} onRenew={(id, paymentExpiryDate) =>
          setData((current) => current && { ...current, users: current.users.map((user) => user.id === id ? { ...user, paymentExpiryDate } : user) })} />)}
        {tab === "exercises" && <Exercises data={data} refresh={refresh} />}
        {tab === "routines" && <Routines data={data} refresh={refresh} />}
        {tab === "qr" && <GymQr url={data.checkInUrl} />}
      </>}
  </>;
}

function Picker({ title, create, options, selected, onSelect, children }: {
  title: string; create: string; options: { id: string; name: string }[];
  selected: string; onSelect: (id: string) => void; children: ReactNode;
}) {
  return <section className="admin-panel">
    <div className="picker">
      <label>{title}<select value={selected} onChange={(event) => onSelect(event.target.value)}>
        <option value="">{create}</option>
        {options.map((option) => <option value={option.id} key={option.id}>{option.name}</option>)}
      </select></label>
      <button className="button button-secondary" type="button" onClick={() => onSelect("")}><Plus size={18} /> {create}</button>
    </div>
    {children}
  </section>;
}

function useEditor(action: string, refresh: () => Promise<void>, onSaved: (id: string) => void) {
  const api = useStaffApi();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string }>();
  const lock = useRef(false);
  async function save(payload: object) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      const { id } = await api<{ id: string }>(action, payload);
      onSaved(id);
      try {
        await refresh();
        setMessage({ error: false, text: "Cambios guardados." });
      } catch {
        setMessage({ error: true, text: "Los cambios se guardaron. Recargá el panel para verlos." });
      }
    } catch (error) {
      setMessage({ error: true, text: errorMessage(error) });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return { save, busy, message };
}

function EditorStatus({ busy, message }: { busy: boolean; message?: { error: boolean; text: string } }) {
  return <>
    {message && <Notice kind={message.error ? "error" : "success"}>{message.text}</Notice>}
    <button className="button button-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button>
  </>;
}

function Members({ data, refresh, onRenew }: { data: AdminData; refresh: () => Promise<void>; onRenew: (id: string, expiry: User["paymentExpiryDate"]) => void }) {
  const [selected, setSelected] = useState("");
  const user = data.users.find((member) => member.id === selected);
  return <Picker title="Socio" create="Nuevo socio" selected={selected} options={data.users} onSelect={setSelected}>
    {user && <Renewals key={user.id} user={user} today={data.today} onRenew={onRenew} />}
    <MemberEditor key={user?.id ?? "new"} user={user} refresh={refresh} onSaved={setSelected} />
  </Picker>;
}

function Renewals({ user, today, onRenew }: { user: User; today: AdminData["today"]; onRenew: (id: string, expiry: User["paymentExpiryDate"]) => void }) {
  const expiry = user.paymentExpiryDate;
  const api = useStaffApi();
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const [retryDays, setRetryDays] = useState<RenewalDays>();
  const pending = useRef<{ operationId: string; days: RenewalDays }>(undefined);
  const lock = useRef(false);

  const storageKey = `gympro-renewal-${user.id}`;

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(storageKey);
      if (!stored) return;
      const operation: { operationId: string; days: RenewalDays } = JSON.parse(stored);
      pending.current = operation;
      setRetryDays(operation.days);
    } catch { /* The in-memory operation also supports retries. */ }
  }, [storageKey]);

  async function renew(days: RenewalDays) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFeedback(undefined);
    const operation = pending.current ?? { operationId: crypto.randomUUID(), days };
    pending.current = operation;
    try { sessionStorage.setItem(storageKey, JSON.stringify(operation)); } catch { /* Storage is optional. */ }
    try {
      const result = await api<{ paymentExpiryDate: User["paymentExpiryDate"] }>("renew", { userId: user.id, ...operation });
      onRenew(user.id, result.paymentExpiryDate);
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
      setFeedback({ error: false, text: "Cuota renovada." });
      pending.current = undefined;
      setRetryDays(undefined);
    } catch (error) {
      setRetryDays(operation.days);
      setFeedback({ error: true, text: errorMessage(error) });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return <div className="renewals">
    <div className="renewal-title"><CalendarPlus size={25} aria-hidden /><div><h2>Cuota</h2>
      <p>{expiry ? `${isExpired(expiry, today) ? "Venció" : "Vence"} el ${formatDate(expiry)}` : "Sin vencimiento registrado"}</p></div></div>
    <div className="renewal-buttons">
      {([[1, "1 Día"], [7, "1 Semana"], [30, "1 Mes"]] as const).map(([days, label]) => <button key={days} type="button"
        className="button button-secondary" disabled={busy || (retryDays !== undefined && retryDays !== days)}
        onClick={() => void renew(days)}>{retryDays === days ? "Reintentar" : "Renovar"} {label}</button>)}
    </div>
    {feedback && <Notice kind={feedback.error ? "error" : "success"}>{feedback.text}</Notice>}
  </div>;
}

function MemberEditor({ user, refresh, onSaved }: { user?: User; refresh: () => Promise<void>; onSaved: (id: string) => void }) {
  const { save, busy, message } = useEditor("member", refresh, onSaved);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({
      id: user?.id, loginId: form.get("loginId"), pin: form.get("pin") || undefined, name: form.get("name"),
      gender: form.get("gender") || null, age: Number(form.get("age")),
      currentWeight: form.get("currentWeight") ? Number(form.get("currentWeight")) : null,
      service: form.get("service") || undefined, promotion: form.get("promotion") || null,
    });
  }
  return <form className="editor" onSubmit={submit} autoComplete="off">
    <h2>{user ? "Perfil del socio" : "Alta de socio"}</h2>
    <div className="editor-grid">
      <label>Nombre<input name="name" required maxLength={100} defaultValue={user?.name} /></label>
      <label>Identificador<input name="loginId" required pattern="[A-Za-z0-9\-]{3,32}" maxLength={32} readOnly={!!user}
        autoCapitalize="none" defaultValue={user?.loginId} /></label>
      <label>Género<input name="gender" maxLength={100} defaultValue={user?.gender ?? undefined} /></label>
      <label>Edad<input name="age" type="number" min={1} max={125} required defaultValue={user?.age} /></label>
      <label>Peso actual (kg)<input name="currentWeight" type="number" inputMode="decimal" min={0.1} max={700} step="any"
        defaultValue={user?.currentWeight ?? undefined} /></label>
      <label>Tipo de servicio<input name="service" maxLength={100} defaultValue={user?.service} /></label>
      <label>Promoción<input name="promotion" maxLength={100} defaultValue={user?.promotion ?? undefined} /></label>
      <label>{user ? "Cambiar PIN" : "PIN"}<input name="pin" type="password" inputMode="numeric" autoComplete="new-password"
        pattern="[0-9]{4}" maxLength={4} required={!user} placeholder={user ? "Dejá vacío para conservarlo" : "4 dígitos"} /></label>
    </div>
    <EditorStatus busy={busy} message={message} />
  </form>;
}

function Exercises({ data, refresh }: { data: AdminData; refresh: () => Promise<void> }) {
  const [selected, setSelected] = useState("");
  const exercise = data.exercises.find((item) => item.id === selected);
  return <Picker title="Ejercicio" create="Nuevo ejercicio" selected={selected} options={data.exercises} onSelect={setSelected}>
    <ExerciseEditor key={exercise?.id ?? "new"} exercise={exercise} refresh={refresh} onSaved={setSelected} />
  </Picker>;
}

function ExerciseEditor({ exercise, refresh, onSaved }: { exercise?: Exercise; refresh: () => Promise<void>; onSaved: (id: string) => void }) {
  const { save, busy, message } = useEditor("exercise", refresh, onSaved);
  const [variants, setVariants] = useState<{ key: string; variantId?: string }[]>(() => exercise?.variants.map(({ variantId }) => ({ key: variantId, variantId }))
    ?? [{ key: "new-0", variantId: undefined }]);
  const nextKey = useRef(1);

  useEffect(() => {
    if (exercise) setVariants(exercise.variants.map(({ variantId }) => ({ key: variantId, variantId })));
  }, [exercise]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({
      id: exercise?.id, name: form.get("name"), muscleGroup: form.get("muscleGroup"),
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
    <EditorStatus busy={busy} message={message} />
  </form>;
}

function Routines({ data, refresh }: { data: AdminData; refresh: () => Promise<void> }) {
  const [selected, setSelected] = useState("");
  if (!data.users.length || !data.exercises.length) return <p className="empty">Cargá al menos un socio y un ejercicio para crear una rutina.</p>;
  const routine = data.routines.find((item) => item.id === selected);
  return <Picker title="Rutina" create="Nueva rutina" selected={selected} onSelect={setSelected}
    options={data.routines.map((item) => ({ id: item.id, name: `${item.routineName} · ${data.users.find((user) => user.id === item.userId)?.name ?? "Socio"}` }))}>
    <RoutineEditor key={routine?.id ?? "new"} data={data} routine={routine} refresh={refresh} onSaved={setSelected} />
  </Picker>;
}

function RoutineEditor({ data, routine, refresh, onSaved }: {
  data: AdminData; routine?: Routine; refresh: () => Promise<void>; onSaved: (id: string) => void;
}) {
  const { save, busy, message } = useEditor("routine", refresh, onSaved);
  const [items, setItems] = useState(() => routine?.exercises.map((item, key) => ({ key, ...item }))
    ?? [{ key: 0, baseExerciseId: "", defaultVariantId: "", targetSets: 3, nameSnapshot: "" }]);
  const nextKey = useRef(items.length);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ id: routine?.id, userId: routine?.userId ?? form.get("member"), routineName: form.get("name"), exercises: items });
  }

  function update(key: number, fields: Partial<(typeof items)[number]>) {
    setItems((previous) => previous.map((item) => item.key === key ? { ...item, ...fields } : item));
  }

  return <form className="editor" onSubmit={submit}>
    <h2>{routine ? "Editar rutina" : "Asignar rutina"}</h2>
    <div className="editor-grid">
      <label>Nombre de la rutina<input name="name" required maxLength={100} defaultValue={routine?.routineName} /></label>
      <label>Socio<select name="member" required disabled={!!routine} defaultValue={routine?.userId ?? ""}>
        <option value="" disabled>Seleccioná un socio</option>
        {data.users.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select></label>
    </div>
    <fieldset className="repeat-fields"><legend>Ejercicios de la rutina</legend>
      {items.map((item, index) => {
        const exercise = data.exercises.find((entry) => entry.id === item.baseExerciseId);
        return <div className="routine-editor-row" key={item.key}>
          <label>Ejercicio {index + 1}<select required value={item.baseExerciseId} onChange={(event) => {
            const choice = data.exercises.find((entry) => entry.id === event.target.value);
            update(item.key, { baseExerciseId: choice?.id ?? "", defaultVariantId: choice?.variants[0].variantId ?? "" });
          }}>
            <option value="" disabled>Seleccioná un ejercicio</option>
            {data.exercises.map((entry) => <option key={entry.id} value={entry.id} disabled={items.some((other) => other.key !== item.key && other.baseExerciseId === entry.id)}>{entry.name}</option>)}
          </select></label>
          <label>Variante inicial<select required value={item.defaultVariantId} onChange={(event) => update(item.key, { defaultVariantId: event.target.value })}>
            {!exercise && <option value="" disabled>Elegí un ejercicio</option>}
            {exercise?.variants.map((variant) => <option key={variant.variantId} value={variant.variantId}>{variant.variantName}</option>)}
          </select></label>
          <label>Series<input type="number" min={1} max={20} required value={item.targetSets || ""}
            onChange={(event) => update(item.key, { targetSets: Number(event.target.value) })} /></label>
          {items.length > 1 && <button className="button button-secondary" type="button"
            onClick={() => setItems(items.filter((other) => other.key !== item.key))}>Quitar</button>}
        </div>;
      })}
      <button className="button button-secondary" type="button" disabled={items.length >= Math.min(30, data.exercises.length)}
        onClick={() => setItems([...items, { key: nextKey.current++, baseExerciseId: "", defaultVariantId: "", targetSets: 3, nameSnapshot: "" }])}><Plus size={18} /> Agregar ejercicio</button>
    </fieldset>
    <EditorStatus busy={busy} message={message} />
  </form>;
}

function GymQr({ url }: { url: string }) {
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(url, { width: 512, margin: 3 }).then((value) => { if (current) setQr(value); })
      .catch(() => { if (current) setError("No se pudo generar el código QR."); });
    return () => { current = false; };
  }, [url]);

  return <section className="admin-panel print-card">
    <h2>QR de asistencia</h2>
    <p className="muted">Imprimilo y colocalo en la entrada del gimnasio.</p>
    {error ? <Notice>{error}</Notice> : qr ? <img className="qr-image" src={qr} height={244} width={244} alt="Código QR de asistencia de GYMPRO" /> : <Loading />}
    <a className="qr-url" href={url}>{url}</a>
    <button className="button button-primary print-button" type="button" disabled={!qr} onClick={() => window.print()}><Printer size={19} /> Imprimir QR</button>
  </section>;
}
