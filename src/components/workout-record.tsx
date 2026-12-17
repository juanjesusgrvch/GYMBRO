"use client";

import { Dumbbell, Minus, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import { searchExercises, variantLabel } from "@/lib/exercise-search";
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
type CanvasGetResponse = (TrainingData & { collaborative?: boolean }) | { active: null; collaborative?: boolean } | { unchanged: true; revision: number; collaborative: boolean } | null;
type CanvasPatch =
  | { type: "set-series-field"; itemId: string; seriesIndex: number; field: "weight" | "reps"; value: number }
  | { type: "add-series"; itemId: string; weight?: number; reps?: number; variantId?: string }
  | { type: "remove-series"; itemId: string; seriesIndex?: number }
  | { type: "set-variant"; itemId: string; variantId: string; implement: string }
  | { type: "replace-exercise"; itemId: string; exerciseId: string; variantId: string };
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
  const revisionRef = useRef(0);
  const collaborativeRef = useRef(Boolean(staffUid));
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [exercisePreview, setExercisePreview] = useState<{ exercise: CatalogExercise; variantId: string }>();
  const pending = useRef(false);
  const stopPollingRef = useRef<() => void>(() => {});
  const cancellationCompleteRef = useRef(false);
  const routineId = routine?.id;

  useEffect(() => {
    let current = true;
    const action = "canvas-get";
    void api<CanvasGetResponse>(action, record ? { workoutId: record, uid: staffUid } : { routineId, uid: staffUid })
      .then((result) => {
        if (!current) return;
        collaborativeRef.current = Boolean(result?.collaborative);
        if (result && "workout" in result) { revisionRef.current = result.workout.revision ?? 0; setData(result); setEditing(!result.workout.finished); }
      }).catch((reason) => { if (current) setError(errorMessage(reason)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [api, record, routineId, staffUid, attempt]);

  useEffect(() => {
    // El moderador puede abrir la ficha antes de que el socio empiece; en ese caso
    // seguimos consultando hasta que aparezca la instancia online.
    if (record || (data?.workout.finished ?? false) || (!staffUid && !data)) return;
    let active = true;
    let timer: number | undefined;
    let inFlight = false;
    const schedule = () => {
      if (active && !cancellationCompleteRef.current && !inFlight && timer === undefined && document.visibilityState === "visible") {
        const delay = staffUid || collaborativeRef.current ? 1500 : 8000;
        timer = window.setTimeout(() => { timer = undefined; void poll(); }, delay);
      }
    };
    const poll = async () => {
      if (!active || cancellationCompleteRef.current || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const next = await api<CanvasGetResponse>("canvas-get", staffUid
          ? { routineId, uid: staffUid, sinceRevision: revisionRef.current }
          : { routineId, sinceRevision: revisionRef.current });
        if (!active) return;
        collaborativeRef.current = Boolean(next?.collaborative);
        if (next && "unchanged" in next) return;
        if (!next || !("workout" in next) || next.workout.finished) {
          if (data) { showPolishedToast({ title: "Sesión finalizada", description: "El entrenamiento activo fue cerrado.", duration: 4200 }); close(); }
          return;
        }
        if (!editing) revisionRef.current = next.workout.revision ?? revisionRef.current;
        setData((current) => current ? { ...current, routine: next.routine, exercises: next.exercises, live: next.live,
          workout: { ...current.workout, series: next.workout.series, exercises: next.workout.exercises,
            revision: next.workout.revision, updatedAt: next.workout.updatedAt, finished: next.workout.finished } } : next);
        setLoading(false); setError("");
      } catch { /* The next visible poll retries transient failures. */ }
      finally { inFlight = false; schedule(); }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        if (timer !== undefined) window.clearTimeout(timer);
        timer = undefined;
        return;
      }
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
      void poll();
    };
    stopPollingRef.current = () => { active = false; if (timer !== undefined) window.clearTimeout(timer); timer = undefined; };
    document.addEventListener("visibilitychange", onVisibilityChange);
    schedule();
    return () => { stopPollingRef.current(); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [api, close, data?.workout.finished, editing, record, routineId, staffUid]);

  async function start() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const started = await api<TrainingData | { conflict: true; activeWorkout: WorkoutLog }>("canvas-start", { routineId, uid: staffUid });
      if ("conflict" in started) { conflict?.(started.activeWorkout); return; }
      revisionRef.current = started.workout.revision ?? 0;
      setData(started);
      setEditing(!started.workout.finished);
    } catch (reason) {
      if (staffUid && (reason as { status?: number })?.status === 409) {
        const live = await api<TrainingData | null>("canvas-get", { routineId, uid: staffUid }).catch(() => null);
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
      await api("workout-cancel", staffUid
        ? { memberId: staffUid, workoutId: data.workout.id }
        : { routineId: data.workout.routineId });
      cancellationCompleteRef.current = true;
      stopPollingRef.current();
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
      <strong>En vivo · edición colaborativa</strong>{" "}<span>Los cambios del socio y del instructor se sincronizan automáticamente.</span>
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
    {editing && data && <WorkoutRows data={data} api={api} catalog={catalog} staffUid={staffUid} revisionRef={revisionRef} onBusy={setBusy}
      openExercise={(exercise, variantId) => setExercisePreview({ exercise, variantId })}
      cancel={data.workout.finished ? () => setEditing(false) : cancelActive}
      onSaved={(workout, routine) => {
        setData({ ...data, routine, workout });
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

function WorkoutRows({ data, api, catalog, staffUid, revisionRef, onBusy, onSaved, cancel, openExercise }: {
  data: TrainingData; api: typeof request; catalog?: CatalogExercise[]; staffUid?: string; revisionRef: { current: number }; onBusy: (value: boolean) => void;
  onSaved: (workout: WorkoutLog, routine: Routine) => void; cancel?: () => void; openExercise: (exercise: CatalogExercise, variantId: string) => void;
}) {
  const workout = data.workout;
  const revision = workout.revision ?? 0;
  const key = `gympro:workout:${workout.userId}:${workout.id}:${revision}`;
  const availableExercises = catalog ?? data.exercises;
  const stableItemIds = useRef(data.routine.exercises.map(slotKey));
  const [routineItems, setRoutineItems] = useState(data.routine.exercises);
  const [replacements, setReplacements] = useState<{ itemId: string; exerciseId: string; variantId: string }[]>([]);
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
  const sessionIdRef = useRef(workout.id);
  const lastLocalEditRef = useRef(0);
  const isSavingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const patchQueueRef = useRef<Promise<void>>(Promise.resolve());
  const fieldTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    stableItemIds.current = data.routine.exercises.map((item, index) => stableItemIds.current[index] ?? slotKey(item));
    setRoutineItems(data.routine.exercises);
    setReplacements([]);
  }, [data.routine.exercises]);

  function enqueuePatch(op: CanvasPatch) {
    patchQueueRef.current = patchQueueRef.current.catch(() => undefined).then(async () => {
      isSavingRef.current = true;
      try {
        const result = await api<{ revision?: number }>("canvas-patch", { uid: staffUid, sessionId: sessionIdRef.current, op });
        if (result.revision !== undefined) revisionRef.current = result.revision;
      } catch (reason) { setError(errorMessage(reason)); }
      finally { isSavingRef.current = false; }
    });
    return patchQueueRef.current;
  }

  function clearFieldTimers() {
    for (const timer of fieldTimersRef.current.values()) clearTimeout(timer);
    fieldTimersRef.current.clear();
  }

  function schedulePatch(op: CanvasPatch) {
    lastLocalEditRef.current = Date.now();
    if (op.type !== "set-series-field") {
      void enqueuePatch(op);
      return;
    }
    const timerKey = `${op.itemId}:${op.seriesIndex}:${op.field}`;
    const pending = fieldTimersRef.current.get(timerKey);
    if (pending) clearTimeout(pending);
    fieldTimersRef.current.set(timerKey, setTimeout(() => {
      fieldTimersRef.current.delete(timerKey);
      void enqueuePatch(op);
    }, 300));
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hydrate = () => {
      if (revision <= revisionRef.current) return;
      const elapsed = Date.now() - lastLocalEditRef.current;
      if (elapsed <= 600) {
        timer = setTimeout(hydrate, 601 - elapsed);
        return;
      }
      const focused = document.activeElement as HTMLInputElement | null;
      const focusedKey = focused?.dataset.workoutInput;
      const incoming: Draft = Object.fromEntries(routineItems.map((item, index) => {
        const itemId = stableItemIds.current[index] ?? slotKey(item);
        const rows = workout.series.filter((set) => set.exerciseId === item.baseExerciseId && item.slotId === set.slotId)
          .map((set) => ({ variantId: set.variantId, weight: String(set.weight), reps: String(set.reps) }));
        return [itemId, rows.length ? rows : [{ variantId: item.defaultVariantId, weight: "", reps: "" }]];
      }));
      if (focusedKey) {
        const [key, indexText, field] = focusedKey.split("::");
        const index = Number(indexText);
        const current = draft[key]?.[index];
        if (current && incoming[key]?.[index] && (field === "weight" || field === "reps")) incoming[key][index][field] = current[field];
      }
      setDraft(incoming);
      revisionRef.current = revision;
    };
    hydrate();
    return () => { if (timer) clearTimeout(timer); };
  }, [routineItems, draft, revision, workout.series]);

  useEffect(() => () => clearFieldTimers(), []);

  function change(item: RoutineExercise, rows: DraftSet[], op?: CanvasPatch) {
    const itemId = stableItemIds.current[routineItems.indexOf(item)] ?? slotKey(item);
    const next = { ...draft, [itemId]: rows };
    setDraft(next);
    if (op && !workout.finished) schedulePatch(op);
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const rows: RecordedSet[] = [];
    for (const [index, item] of routineItems.entries()) {
      const itemId = stableItemIds.current[index] ?? slotKey(item);
      const exercise = availableExercises.find(({ id }) => id === item.baseExerciseId) ?? item.exerciseSnapshot;
      for (const row of draft[itemId] ?? []) {
        const variant = exercise?.variants.find(({ variantId }) => variantId === row.variantId);
        if (!row.reps && !row.weight) continue;
        const reps = Number(row.reps);
        const weight = row.weight ? Number(row.weight.replace(",", ".")) : 0;
        if (!variant || !Number.isInteger(reps) || reps < 1 || reps > 1000
          || !Number.isFinite(weight) || weight < 0 || weight > 1500) {
          setError(`Revisá las series de ${item.nameSnapshot}.`);
          return;
        }
        rows.push({ exerciseId: item.baseExerciseId, slotId: item.slotId, variantId: row.variantId, weight, reps });
      }
    }
    const fingerprint = JSON.stringify({ rows, replacements: workout.finished ? replacements : [] });
    if (saveAttempt.current?.fingerprint !== fingerprint) saveAttempt.current = { fingerprint, key: crypto.randomUUID() };
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      clearFieldTimers();
      if (!workout.finished) await patchQueueRef.current;
      const saved = await api<WorkoutLog>("canvas-finish", {
        uid: staffUid, sessionId: workout.id, revision: revisionRef.current, saveKey: saveAttempt.current.key, rows,
        ...(workout.finished ? { editFinished: true, replacements } : {}),
      });
      try { sessionStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
      revisionRef.current = saved.revision ?? revision;
      onSaved(saved, { ...data.routine, exercises: routineItems });
    } catch (reason) { setError(errorMessage(reason)); }
    finally { lock.current = false; setBusy(false); onBusy(false); }
  }

  return <form ref={formRef} className="editor" onSubmit={save}>
    {routineItems.map((item, index) => {
      const itemKey = stableItemIds.current[index] ?? slotKey(item);
      const exercise = availableExercises.find(({ id }) => id === item.baseExerciseId) ?? item.exerciseSnapshot;
      const exerciseOptions = item.exerciseSnapshot && !availableExercises.some(({ id }) => id === item.exerciseSnapshot?.id)
        ? [...availableExercises, item.exerciseSnapshot] : availableExercises;
      return exercise && <WorkoutExerciseRows key={itemKey} exercise={exercise} item={item} itemKey={itemKey} serverItemId={slotKey(item)}
        exerciseOptions={exerciseOptions} rows={draft[itemKey] ?? []} change={(rows, op) => change(item, rows, op)} busy={busy}
        animate={!staffUid} openExercise={openExercise} onReplace={(nextExercise, selectedVariantId) => {
          const variantId = selectedVariantId ?? nextExercise.variants[0]?.variantId;
          if (!variantId) return;
          setRoutineItems((current) => current.map((entry, position) => position === index ? {
            ...entry, baseExerciseId: nextExercise.id, nameSnapshot: nextExercise.name,
            defaultVariantId: variantId, exerciseSnapshot: nextExercise,
          } : entry));
          change(item, (draft[itemKey] ?? []).map((row) => ({ ...row, variantId })), !workout.finished
            ? { type: "replace-exercise", itemId: slotKey(item), exerciseId: nextExercise.id, variantId }
            : undefined);
          if (workout.finished) setReplacements((current) => {
            const next = current.filter((entry) => entry.itemId !== itemKey);
            if (nextExercise.id !== data.routine.exercises[index]?.baseExerciseId) {
              next.push({ itemId: itemKey, exerciseId: nextExercise.id, variantId });
            }
            return next;
          });
        }} />;
    })}
    {error && <Notice>{error}</Notice>}
    <div className="staff-key-actions">
      <button className="button button-primary" disabled={busy}>{busy ? "Guardando…" : workout.finished ? "Guardar cambios" : "Guardar entrenamiento"}</button>
      {cancel && <button className="button button-secondary" type="button" onClick={cancel} disabled={busy}>Cancelar entrenamiento</button>}
    </div>
  </form>;
}

function WorkoutExerciseRows({ exercise, item, itemKey, serverItemId, exerciseOptions, rows, change, busy, animate, openExercise, onReplace }: {
  exercise: CatalogExercise; item: RoutineExercise; itemKey: string; serverItemId: string; exerciseOptions: CatalogExercise[];
  rows: DraftSet[]; change: (rows: DraftSet[], op?: CanvasPatch) => void; busy: boolean;
  animate?: boolean;
  openExercise: (exercise: CatalogExercise, variantId: string) => void;
  onReplace: (exercise: CatalogExercise, variantId?: string) => void;
}) {
  const selected = rows[0]?.variantId ?? item.defaultVariantId;
  const unit = seriesUnit(item.setGoal);
  const completed = rows.filter((row) => {
    const variant = exercise.variants.find((entry) => entry.variantId === row.variantId);
    return Number(row.reps) > 0;
  }).length;
  const [hideExtraNotice, setHideExtraNotice] = useState(false);
  const [seriesAdded, setSeriesAdded] = useState(false);
  const [completedFlash, setCompletedFlash] = useState(false);
  const previousCompleted = useRef(completed);
  const empty = { weight: "", reps: "", variantId: selected };
  const [exerciseSearchOpen, setExerciseSearchOpen] = useState(false);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const exerciseMatches = searchExercises(exerciseOptions, exerciseQuery).filter(({ exercise: option }) => option.id !== exercise.id).slice(0, 40);
  useEffect(() => { if (exerciseSearchOpen) searchInput.current?.focus(); }, [exerciseSearchOpen]);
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
    const field = patch.weight !== undefined ? "weight" : "reps";
    const value = field === "weight" ? Number(String(patch.weight ?? "").replace(",", ".") || 0) : Number(patch.reps ?? 0);
    change(rows.map((row, position) => position === index ? { ...row, ...patch } : row),
      { type: "set-series-field", itemId: serverItemId, seriesIndex: index, field, value });
  }

  return <fieldset className={`workout-item editor${completed >= item.targetSets ? " workout-item-complete" : ""}${completedFlash ? " workout-item-complete-flash" : ""}${seriesAdded ? " workout-item-series-added" : ""}`} disabled={busy}>
    <div className="workout-exercise-heading-row">
      <ExerciseHeading item={item} exercise={exercise} variantId={selected} openExercise={openExercise} />
      <button className="button button-quiet workout-change-exercise" type="button" aria-label="Cambiar ejercicio" title="Cambiar ejercicio"
        aria-expanded={exerciseSearchOpen} onClick={() => { setExerciseSearchOpen((open) => !open); setExerciseQuery(""); }}>
        <Pencil size={16} aria-hidden />
      </button>
    </div>
    {exerciseSearchOpen && <div className="workout-exercise-search">
      <label className="sr-only" htmlFor={`exercise-search-${itemKey}`}>Buscar ejercicio o grupo muscular</label>
      <div className="workout-exercise-search-input"><Search size={16} aria-hidden /><input ref={searchInput} id={`exercise-search-${itemKey}`} type="search" value={exerciseQuery}
        onChange={(event) => setExerciseQuery(event.target.value)} placeholder="Buscar ejercicio o grupo muscular..." /></div>
      <div className="workout-exercise-search-results" role="listbox" aria-label="Ejercicios disponibles">
        {exerciseMatches.map(({ exercise: option, variants }) => <button key={option.id} type="button" role="option" aria-selected={option.id === exercise.id}
          onClick={() => { onReplace(option, variants[0]?.variantId); setExerciseSearchOpen(false); setExerciseQuery(""); }}>
          <strong>{option.name}</strong><small>{option.muscleGroup}{variants[0] ? ` · ${variantLabel(variants[0])}` : ""}</small>
        </button>)}
        {!exerciseMatches.length && <p className="muted">No hay ejercicios que coincidan.</p>}
      </div>
      <button className="button button-quiet workout-exercise-search-close" type="button" onClick={() => { setExerciseSearchOpen(false); setExerciseQuery(""); }}><X size={15} aria-hidden /> Cerrar sin cambiar</button>
    </div>}
    {exercise.variants.length > 1 && <ExerciseOptions exercise={exercise} value={selected} onChange={(variantId) =>
      change(rows.map((row) => ({ ...row, variantId })), { type: "set-variant", itemId: serverItemId, variantId, implement: exercise.variants.find((entry) => entry.variantId === variantId)?.implement ?? "" })} />}
    {rows.map((row, index) => {
      const variant = exercise.variants.find((entry) => entry.variantId === row.variantId);
      const weighted = allowsWeight(exercise, variant);
      return <div className={`workout-series-row ${weighted ? "with-weight" : "without-weight"}`} key={index}>
        <strong className="workout-series-number">Serie N° {index + 1}</strong>
        {weighted && <label><span className="sr-only">Peso (kg)</span><input data-workout-input={`${itemKey}::${index}::weight`} inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?"
          value={row.weight} onChange={(event) => update(index, { weight: event.target.value })} placeholder="Peso (kg)" /></label>}
        <div className="editor">
          <label htmlFor={`reps-${itemKey}-${index}`}>{unit ? `Cantidad (${unit})` : "Repeticiones"}</label>
          <div className="workout-stepper">
            <button className="button button-secondary" type="button" aria-label={`Restar una unidad de la serie ${index + 1}`}
              onClick={() => update(index, { reps: String(Math.max(1, Number(row.reps || 1) - 1)) })}><Minus size={16} /></button>
            <input data-workout-input={`${itemKey}::${index}::reps`} className={repsTone(Number(row.reps), item.setGoal)} id={`reps-${itemKey}-${index}`} inputMode="numeric" type="number" min="1" max="1000" step="1"
              value={row.reps} onChange={(event) => update(index, { reps: event.target.value })} />
            <button className="button button-secondary" type="button" aria-label={`Sumar una unidad de la serie ${index + 1}`}
              onClick={() => update(index, { reps: String(Math.min(1000, Number(row.reps || 0) + 1)) })}><Plus size={16} /></button>
          </div>
        </div>
        {rows.length > 1 && <button className="button button-quiet workout-remove-series" type="button" aria-label={`Quitar serie ${index + 1}`} title="Quitar serie" onClick={() => change(rows.filter((_, position) => position !== index), { type: "remove-series", itemId: serverItemId, seriesIndex: index })}>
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
        onClick={() => {
          setHideExtraNotice(false);
          if (animate) { setSeriesAdded(true); window.setTimeout(() => setSeriesAdded(false), 650); }
          const previous = rows.at(-1) ?? empty;
          const weight = Number(String(previous.weight).replace(",", ".") || 0);
          const reps = Number(previous.reps || 0);
          change([...rows, { ...previous }], {
            type: "add-series", itemId: serverItemId,
            weight: Number.isFinite(weight) ? weight : 0,
            reps: Number.isFinite(reps) ? Math.max(0, Math.trunc(reps)) : 0,
            variantId: previous.variantId,
          });
        }}><Plus size={16} /> Agregar serie</button>
      <small className={completed < item.targetSets ? "workout-missing-count" : "muted"}>
        {completed} de {item.targetSets} series completas{completed < item.targetSets ? ` - Faltan ${item.targetSets - completed} datos` : ""}
      </small>
    </div>
  </fieldset>;
}
