"use client";

import { Dumbbell, Minus, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage, openWorkoutLiveStream, type api as request } from "@/lib/api";
import { variantLabel } from "@/lib/exercise-search";
import type { CatalogExercise, RecordedSet, Routine, RoutineExercise, TrainingData, WorkoutLog, WorkoutSet } from "@/lib/models";
import { seriesUnit } from "@/lib/routine-options";
import { allowsWeight } from "@/lib/workout-sets";
import { DashboardDialog, localDate } from "./dashboard-fields";
import { ExerciseOptions } from "./exercise-options";
import { ExerciseMediaImage } from "./exercise-media-image";
import { formatWeight, Loading, Notice } from "./shared";
import { RoutineIconDisplay } from "./routine-icons";
import { showPolishedToast } from "./ui/halo-toast";

type DraftSet = { weight: string; reps: string; variantId: string };
type Draft = Record<string, DraftSet[]>;
const slotKey = (item: RoutineExercise) => item.slotId ?? item.baseExerciseId;
function repsTone(reps: number, goal?: string) {
  const target = Number(String(goal ?? "").match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(",", "."));
  if (!Number.isFinite(target)) return "";
  return reps < target ? " reps-under" : reps === target ? " reps-match" : " reps-over";
}

export function setLabel(set: WorkoutSet) {
  const quantity = `${set.reps} ${set.unit ?? "rep."}`;
  return set.weight ? `${formatWeight(set.weight)} kg × ${quantity}` : quantity;
}

export function WorkoutRecordDialog({ api, routine, catalog, record, staffUid, close, saved, cancelled, conflict }: {
  api: typeof request; routine?: Routine; catalog?: CatalogExercise[]; record?: string; staffUid?: string;
  close: () => void; saved: () => void; cancelled?: () => void; conflict?: (activeWorkout: WorkoutLog) => void;
}) {
  const [data, setData] = useState<TrainingData>();
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [exercisePreview, setExercisePreview] = useState<{ exercise: CatalogExercise; variantId: string }>();
  const pending = useRef(false);
  const routineId = routine?.id;

  useEffect(() => {
    let current = true;
    const action = record ? staffUid ? "staff-workout-record" : "workout-record"
      : staffUid ? "staff-workout-active" : "workout-active";
    void api<TrainingData | null>(action, record ? { workoutId: record, uid: staffUid } : { routineId, uid: staffUid })
      .then((result) => {
        if (!current) return;
        if (result) { setData(result); setEditing(!result.workout.finished); }
      }).catch((reason) => { if (current) setError(errorMessage(reason)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [api, record, routineId, staffUid, attempt]);

  useEffect(() => {
    // El moderador puede abrir la ficha antes de que el socio empiece; en ese caso
    // seguimos consultando hasta que aparezca la instancia online.
    if (record || editing || (data?.workout.finished ?? false) || (!staffUid && !data)) return;
    let active = true;
    const timer = setInterval(() => {
      void api<TrainingData | null>(staffUid ? "staff-workout-active" : "workout-active", staffUid ? { routineId, uid: staffUid } : { routineId })
        .then((next) => { if (!active) return; if (!next) { if (data) { showPolishedToast({ title: "SesiÃ³n finalizada", description: "El entrenamiento activo fue cerrado.", duration: 4200 }); close(); } return; } setData((current) => current ? { ...current, live: next.live, workout: { ...current.workout, series: next.workout.series, exercises: next.workout.exercises, revision: next.workout.revision, updatedAt: next.workout.updatedAt, finished: next.workout.finished } } : next); setLoading(false); setError(""); }).catch(() => {});
    }, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [api, close, data?.workout.finished, editing, record, routineId, staffUid]);

  useEffect(() => {
    if (!staffUid || !data || data.workout.finished) return;
    let active = true;
    let stop = () => {};
    void openWorkoutLiveStream(staffUid, (next) => {
      if (active) {
        const live = next as TrainingData;
        if (live.workout.finished) {
          showPolishedToast({ title: "Entrenamiento finalizado y guardado", description: "La sesión fue cerrada desde otra vista.", duration: 4200 });
          close();
        } else setData((current) => current ? { ...current, live: live.live, workout: { ...current.workout, series: live.workout.series, exercises: live.workout.exercises, revision: live.workout.revision, updatedAt: live.workout.updatedAt } } : live);
      }
    }, () => {}).then((cleanup) => {
      if (active) stop = cleanup;
      else cleanup();
    }).catch(() => {});
    return () => { active = false; stop(); };
  }, [data?.workout.finished, data?.workout.id, staffUid]);

  async function start() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const started = await api<TrainingData | { conflict: true; activeWorkout: WorkoutLog }>(staffUid ? "staff-workout-start" : "start", { routineId, uid: staffUid });
      if ("conflict" in started) { conflict?.(started.activeWorkout); return; }
      setData(started);
      setEditing(!started.workout.finished);
    } catch (reason) {
      if (staffUid && (reason as { status?: number })?.status === 409) {
        const live = await api<TrainingData | null>("staff-workout-active", { routineId, uid: staffUid }).catch(() => null);
        if (live) { setData(live); setEditing(true); setError(""); }
        else setError(errorMessage(reason));
      } else setError(errorMessage(reason));
    }
    finally { pending.current = false; setBusy(false); }
  }

  async function cancelActive() {
    if (!data || !window.confirm("Se eliminarán los datos y repeticiones cargados en esta instancia. ¿Querés cerrar el entrenamiento sin guardar?")) return;
    setBusy(true); setError("");
    try {
      await api("workout-cancel", { routineId: data.workout.routineId });
      setData(undefined); setEditing(false); cancelled?.(); close();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  const plan = data?.routine ?? routine;
  const exercises = data?.exercises ?? catalog ?? [];
  const recoverableConflict = !staffUid && !record && !data && error.includes("no es compatible");
  async function recoverConflict() {
    if (!routineId || busy) return;
    setBusy(true); setError("");
    try { await api("workout-cancel", { routineId }); setLoading(true); setAttempt((value) => value + 1); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <>
  <DashboardDialog title={plan?.routineName ?? "Registro de entrenamiento"}
    leading={plan?.icon ? <RoutineIconDisplay icon={plan.icon} /> : <Dumbbell size={20} aria-hidden />}
    headerAction={plan && !loading && !error && !editing && !(staffUid && !record && data && !data.workout.finished)
      ? <button className="button button-primary" type="button" disabled={busy} onClick={() => record ? setEditing(true) : void start()}>
        {busy ? "Abriendo…" : record ? "Editar registro" : "Registrar entrenamiento"}
      </button> : staffUid && !record && data && !data.workout.finished
        ? <p className="workout-live-status" role="status">Entrenamiento activo · viendo cambios en vivo</p> : undefined}
    close={() => { if (!busy) close(); }}>
    {loading && <Loading />}
    {error && <Notice>{error}</Notice>}
    {staffUid && data?.live?.alreadyActive && <div className="workout-live-banner" role="status">
      <strong>En vivo · edición colaborativa</strong><span>Los cambios del socio y del instructor se sincronizan automáticamente.</span>
    </div>}
    {error && !data && <button className="button button-secondary" type="button" onClick={() => {
      setError(""); setLoading(true); setAttempt(attempt + 1);
    }}>Reintentar</button>}
    {recoverableConflict && <button className="button button-secondary" type="button" disabled={busy} onClick={() => void recoverConflict()}>
      {busy ? "Descartando…" : "Descartar e iniciar nueva sesión"}
    </button>}
    {data?.workout.finished && <p className="muted">{localDate.format(new Date(data.workout.date))}</p>}
    {plan && !editing && <>
      <WorkoutPlan routine={plan} catalog={exercises} sets={data?.workout.series} openExercise={(exercise, variantId) => setExercisePreview({ exercise, variantId })} />
    </>}
    {editing && data && <WorkoutRows data={data} api={api} staffUid={staffUid} onBusy={setBusy} onAutoSaved={(workout) => setData((current) => current ? { ...current, workout } : current)}
      openExercise={(exercise, variantId) => setExercisePreview({ exercise, variantId })}
      cancel={data.workout.finished ? () => setEditing(false) : cancelActive}
      onSaved={(workout) => {
        setData({ ...data, workout });
        setEditing(false);
        saved();
        if (!record) close();
      }} />}
  </DashboardDialog>
  {exercisePreview && <ExerciseQuickView exercise={exercisePreview.exercise} variantId={exercisePreview.variantId}
    close={() => setExercisePreview(undefined)} />}
  </>;
}

function ExerciseHeading({ item, exercise, variantId, openExercise }: {
  item: RoutineExercise; exercise?: CatalogExercise; variantId?: string;
  openExercise: (exercise: CatalogExercise, variantId: string) => void;
}) {
  const variant = exercise?.variants.find((entry) => entry.variantId === (variantId ?? item.defaultVariantId));
  return <header className="editor workout-item-heading">
    {exercise ? <button className="workout-exercise-open" type="button" aria-label={`Ver ${exercise.name}`} onClick={() => openExercise(exercise, variant?.variantId ?? item.defaultVariantId)}>
      <ExerciseMediaImage referenceId={variant?.mediaReferenceId ?? exercise.mediaReferenceId} src={variant?.iconUrl ?? exercise.iconUrl}
        alt={exercise.name} className="workout-exercise-thumb" />
    </button> : null}
    <div className="workout-item-summary"><h3>{exercise?.name ?? item.nameSnapshot}</h3>
      {variant && <p>{variantLabel(variant)}</p>}
      <p className="muted">{item.targetSets} series{item.setGoal && ` × ${item.setGoal}`}
        {!!item.restSeconds && ` · Descanso de ${item.restSeconds} s`}</p>
    </div>
  </header>;
}

function WorkoutPlan({ routine, catalog, sets, openExercise }: {
  routine: Routine; catalog: CatalogExercise[]; sets?: RecordedSet[]; openExercise: (exercise: CatalogExercise, variantId: string) => void;
}) {
  return <div className="editor">{routine.exercises.map((item) => {
    const exercise = catalog.find(({ id }) => id === item.baseExerciseId) ?? item.exerciseSnapshot;
    const rows = sets?.filter((set) => set.exerciseId === item.baseExerciseId && set.slotId === item.slotId) ?? [];
    return <section className="workout-item editor" key={slotKey(item)}>
      <ExerciseHeading item={item} exercise={exercise} variantId={item.defaultVariantId} openExercise={openExercise} />
      {rows?.length > 0 && <ol className="series-list">{Array.from({ length: Math.max(item.targetSets, rows.length) }, (_, index) => {
        const set = rows[index];
        if (!set) return <li className="series-incomplete" key={index}><span>Serie {index + 1}</span><strong>Faltan datos</strong></li>;
        const variant = exercise?.variants.find(({ variantId }) => variantId === set.variantId);
        return <li key={index}><span>Serie N° {index + 1}{variant && <small className="series-variant">{variantLabel(variant)}</small>}</span><strong>{set.weight ? `${formatWeight(set.weight)} kg · ` : ""}<span className={repsTone(set.reps, item.setGoal)}>{set.reps} {set.unit ?? "rep."}</span></strong></li>;
      })}</ol>}
    </section>;
  })}</div>;
}

function ExerciseQuickView({ exercise, variantId, close }: { exercise: CatalogExercise; variantId: string; close: () => void }) {
  const variant = exercise.variants.find((entry) => entry.variantId === variantId);
  return <DashboardDialog title={exercise.name} close={close}>
    <div className="workout-exercise-preview-detail">
      <ExerciseMediaImage referenceId={variant?.mediaReferenceId ?? exercise.mediaReferenceId}
        src={variant?.iconUrl ?? exercise.iconUrl} alt={`Demostración de ${exercise.name}`} className="workout-exercise-preview-gif" />
      <div><strong>{variant ? variantLabel(variant) : "Ejercicio"}</strong>
        {exercise.techniqueRecommendation && <p>{exercise.techniqueRecommendation}</p>}</div>
    </div>
  </DashboardDialog>;
}

function WorkoutRows({ data, api, staffUid, onBusy, onSaved, onAutoSaved, cancel, openExercise }: {
  data: TrainingData; api: typeof request; staffUid?: string; onBusy: (value: boolean) => void;
  onSaved: (workout: WorkoutLog) => void; onAutoSaved: (workout: WorkoutLog) => void; cancel?: () => void; openExercise: (exercise: CatalogExercise, variantId: string) => void;
}) {
  const workout = data.workout;
  const revision = workout.revision ?? 0;
  const key = `gympro:workout:${workout.userId}:${workout.id}:${revision}`;
  const [draft, setDraft] = useState<Draft>(() => {
    const initial: Draft = Object.fromEntries(data.routine.exercises.map((item) => {
      const rows = workout.series.filter((set) => set.exerciseId === item.baseExerciseId && item.slotId === set.slotId)
        .map((set) => ({ variantId: set.variantId, weight: String(set.weight), reps: String(set.reps) }));
      const empty = { variantId: item.defaultVariantId, weight: "", reps: "" };
      if (!rows.length) rows.push({ ...empty });
      return [slotKey(item), rows];
    }));
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? { ...initial, ...JSON.parse(raw) } : initial;
    } catch { return initial; }
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const saveAttempt = useRef<{ fingerprint: string; key: string }>(null);
  const localRevision = useRef(revision);
  const formRef = useRef<HTMLFormElement>(null);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const autoSave = useRef(false);

  function scheduleAutoSave(delay = 250) {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => { autoSave.current = true; formRef.current?.requestSubmit(); }, delay);
  }

  useEffect(() => {
    if (revision <= localRevision.current) return;
    const focused = document.activeElement as HTMLInputElement | null;
    const focusedKey = focused?.dataset.workoutInput;
    const incoming: Draft = Object.fromEntries(data.routine.exercises.map((item) => {
      const rows = workout.series.filter((set) => set.exerciseId === item.baseExerciseId && item.slotId === set.slotId)
        .map((set) => ({ variantId: set.variantId, weight: String(set.weight), reps: String(set.reps) }));
      return [slotKey(item), rows.length ? rows : [{ variantId: item.defaultVariantId, weight: "", reps: "" }]];
    }));
    if (focusedKey) {
      const [key, indexText, field] = focusedKey.split("::");
      const index = Number(indexText);
      const current = draft[key]?.[index];
      if (current && incoming[key]?.[index] && (field === "weight" || field === "reps")) incoming[key][index][field] = current[field];
    }
    setDraft(incoming); localRevision.current = revision;
  }, [data.routine.exercises, draft, revision, workout.series]);

  function change(item: RoutineExercise, rows: DraftSet[]) {
    const next = { ...draft, [slotKey(item)]: rows };
    setDraft(next);
    scheduleAutoSave();
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isAutoSave = autoSave.current;
    autoSave.current = false;
    if (lock.current) return;
    const rows: RecordedSet[] = [];
    for (const item of data.routine.exercises) {
      const exercise = data.exercises.find(({ id }) => id === item.baseExerciseId);
      for (const row of draft[slotKey(item)]) {
        const variant = exercise?.variants.find(({ variantId }) => variantId === row.variantId);
        const weighted = exercise && allowsWeight(exercise, variant);
        if (!row.reps && !row.weight) continue;
        const reps = Number(row.reps);
        const weight = weighted ? Number(row.weight.replace(",", ".")) : 0;
        if (!variant || !Number.isInteger(reps) || reps < 1 || reps > 1000 || (weighted && !row.weight)
          || !Number.isFinite(weight) || weight < 0 || weight > 1500) {
          setError(`Revisá las series de ${item.nameSnapshot}.`);
          return;
        }
        rows.push({ exerciseId: item.baseExerciseId, slotId: item.slotId, variantId: row.variantId, weight, reps });
      }
    }
    const fingerprint = JSON.stringify(rows);
    if (saveAttempt.current?.fingerprint !== fingerprint) saveAttempt.current = { fingerprint, key: crypto.randomUUID() };
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const saved = await api<WorkoutLog>(staffUid ? "staff-workout-save" : "workout-save", {
        uid: staffUid, workoutId: workout.id, revision, saveKey: saveAttempt.current.key, rows,
      });
      try { sessionStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
      if (isAutoSave) onAutoSaved(saved);
      else onSaved(saved);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { lock.current = false; setBusy(false); onBusy(false); }
  }

  return <form ref={formRef} className="editor" onSubmit={save}>
    {data.routine.exercises.map((item) => {
      const exercise = data.exercises.find(({ id }) => id === item.baseExerciseId);
      return exercise && <WorkoutExerciseRows key={slotKey(item)} exercise={exercise} item={item}
        rows={draft[slotKey(item)]} change={(rows) => change(item, rows)} busy={busy} animate={!staffUid} openExercise={openExercise} />;
    })}
    {error && <Notice>{error}</Notice>}
    <div className="staff-key-actions">
      <button className="button button-primary" disabled={busy}>{busy ? "Guardando…" : workout.finished ? "Guardar cambios" : "Guardar entrenamiento"}</button>
      {cancel && <button className="button button-secondary" type="button" onClick={cancel} disabled={busy}>Cancelar</button>}
    </div>
  </form>;
}

function WorkoutExerciseRows({ exercise, item, rows, change, busy, animate, openExercise }: {
  exercise: CatalogExercise; item: RoutineExercise; rows: DraftSet[]; change: (rows: DraftSet[]) => void; busy: boolean;
  animate?: boolean;
  openExercise: (exercise: CatalogExercise, variantId: string) => void;
}) {
  const selected = rows[0]?.variantId ?? item.defaultVariantId;
  const unit = seriesUnit(item.setGoal);
  const completed = rows.filter((row) => {
    const variant = exercise.variants.find((entry) => entry.variantId === row.variantId);
    return Number(row.reps) > 0 && (!allowsWeight(exercise, variant) || Boolean(row.weight));
  }).length;
  const [hideExtraNotice, setHideExtraNotice] = useState(false);
  const [seriesAdded, setSeriesAdded] = useState(false);
  const [completedFlash, setCompletedFlash] = useState(false);
  const previousCompleted = useRef(completed);
  const empty = { weight: "", reps: "", variantId: selected };
  useEffect(() => {
    if (animate && previousCompleted.current < item.targetSets && completed >= item.targetSets) {
      setCompletedFlash(true);
      previousCompleted.current = completed;
      const timer = window.setTimeout(() => setCompletedFlash(false), 1100);
      return () => window.clearTimeout(timer);
    }
    previousCompleted.current = completed;
  }, [animate, completed, item.targetSets]);
  function update(index: number, patch: Partial<DraftSet>) {
    change(rows.map((row, position) => position === index ? { ...row, ...patch } : row));
  }

  return <fieldset className={`workout-item editor${completed >= item.targetSets ? " workout-item-complete" : ""}${completedFlash ? " workout-item-complete-flash" : ""}${seriesAdded ? " workout-item-series-added" : ""}`} disabled={busy}>
    <ExerciseHeading item={item} exercise={exercise} variantId={selected} openExercise={openExercise} />
    {exercise.variants.length > 1 && <ExerciseOptions exercise={exercise} value={selected} onChange={(variantId) =>
      change(rows.map((row) => ({ ...row, variantId })))} />}
    {rows.map((row, index) => {
      const variant = exercise.variants.find((entry) => entry.variantId === row.variantId);
      const weighted = allowsWeight(exercise, variant);
      return <div className={`workout-series-row ${weighted ? "with-weight" : "without-weight"}`} key={index}>
        <strong className="workout-series-number">Serie N° {index + 1}</strong>
        {weighted && <label><span className="sr-only">Peso (kg)</span><input data-workout-input={`${slotKey(item)}::${index}::weight`} inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?"
          value={row.weight} onChange={(event) => update(index, { weight: event.target.value })} placeholder="Peso (kg)" /></label>}
        <div className="editor">
          <label htmlFor={`reps-${slotKey(item)}-${index}`}>{unit ? `Cantidad (${unit})` : "Repeticiones"}</label>
          <div className="workout-stepper">
            <button className="button button-secondary" type="button" aria-label={`Restar una unidad de la serie ${index + 1}`}
              onClick={() => update(index, { reps: String(Math.max(1, Number(row.reps || 1) - 1)) })}><Minus size={16} /></button>
            <input data-workout-input={`${slotKey(item)}::${index}::reps`} className={repsTone(Number(row.reps), item.setGoal)} id={`reps-${slotKey(item)}-${index}`} inputMode="numeric" type="number" min="1" max="1000" step="1"
              value={row.reps} onChange={(event) => update(index, { reps: event.target.value })} />
            <button className="button button-secondary" type="button" aria-label={`Sumar una unidad de la serie ${index + 1}`}
              onClick={() => update(index, { reps: String(Math.min(1000, Number(row.reps || 0) + 1)) })}><Plus size={16} /></button>
          </div>
        </div>
        {rows.length > 1 && <button className="button button-quiet workout-remove-series" type="button" aria-label={`Quitar serie ${index + 1}`} title="Quitar serie" onClick={() => change(rows.filter((_, position) => position !== index))}>
          <Trash2 size={17} aria-hidden />
        </button>}
      </div>;
    })}
    {rows.length > item.targetSets && !hideExtraNotice && <div className="workout-extra-series-notice" role="status">
      <span>Superaste las {item.targetSets} series pautadas. Puedes continuar y guardar mas.</span>
      <button type="button" aria-label="Ocultar aviso" onClick={() => setHideExtraNotice(true)}>.</button>
    </div>}
    <div className="staff-key-actions">
      <button className="button button-secondary" type="button" disabled={rows.length >= 40}
        onClick={() => { setHideExtraNotice(false); if (animate) { setSeriesAdded(true); window.setTimeout(() => setSeriesAdded(false), 650); } change([...rows, { ...(rows[0] ?? empty) }]); }}><Plus size={16} /> Agregar serie</button>
      <small className={completed < item.targetSets ? "workout-missing-count" : "muted"}>
        {completed} de {item.targetSets} series completas{completed < item.targetSets ? ` - Faltan ${item.targetSets - completed} datos` : ""}
      </small>
    </div>
  </fieldset>;
}
