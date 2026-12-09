"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import { variantLabel } from "@/lib/exercise-search";
import type { CatalogExercise, RecordedSet, Routine, RoutineExercise, TrainingData, WorkoutLog, WorkoutSet } from "@/lib/models";
import { seriesUnit } from "@/lib/routine-options";
import { allowsWeight } from "@/lib/workout-sets";
import { DashboardDialog, localDate } from "./dashboard-fields";
import { ExerciseOptions } from "./exercise-options";
import { formatWeight, Loading, Notice } from "./shared";

type DraftSet = { weight: string; reps: string; variantId: string };
type Draft = Record<string, DraftSet[]>;
const slotKey = (item: RoutineExercise) => item.slotId ?? item.baseExerciseId;

export function setLabel(set: WorkoutSet) {
  const quantity = `${set.reps} ${set.unit ?? "rep."}`;
  return set.weight ? `${formatWeight(set.weight)} kg × ${quantity}` : quantity;
}

export function WorkoutRecordDialog({ api, routine, catalog, record, staffUid, close, saved }: {
  api: typeof request; routine?: Routine; catalog?: CatalogExercise[]; record?: string; staffUid?: string;
  close: () => void; saved: () => void;
}) {
  const [data, setData] = useState<TrainingData>();
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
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

  async function start() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      setData(await api<TrainingData>(staffUid ? "staff-workout-start" : "start", { routineId, uid: staffUid }));
      setEditing(true);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { pending.current = false; setBusy(false); }
  }

  const plan = data?.routine ?? routine;
  const exercises = data?.exercises ?? catalog ?? [];
  return <DashboardDialog title={plan?.routineName ?? "Registro de entrenamiento"} close={() => { if (!busy) close(); }}>
    {loading && <Loading />}
    {error && <Notice>{error}</Notice>}
    {error && !data && <button className="button button-secondary" type="button" onClick={() => {
      setError(""); setLoading(true); setAttempt(attempt + 1);
    }}>Reintentar</button>}
    {data?.workout.finished && <p className="muted">{localDate.format(new Date(data.workout.date))}</p>}
    {plan && !editing && <>
      {!loading && !error && <button className="button button-primary" type="button" disabled={busy}
        onClick={() => record ? setEditing(true) : void start()}>
        {busy ? "Abriendo…" : record ? "Editar registro" : "Registrar entrenamiento"}
      </button>}
      <WorkoutPlan routine={plan} catalog={exercises} sets={data?.workout.series} />
    </>}
    {editing && data && <WorkoutRows data={data} api={api} staffUid={staffUid} onBusy={setBusy}
      cancel={data.workout.finished ? () => setEditing(false) : undefined}
      onSaved={(workout) => {
        setData({ ...data, workout });
        setEditing(false);
        saved();
        if (!record) close();
      }} />}
  </DashboardDialog>;
}

function ExerciseHeading({ item, exercise, variantId }: { item: RoutineExercise; exercise?: CatalogExercise; variantId?: string }) {
  const variant = exercise?.variants.find((entry) => entry.variantId === (variantId ?? item.defaultVariantId));
  return <header className="editor workout-item-heading">
    <h3>{exercise?.name ?? item.nameSnapshot}</h3>
    {variant && <p>{variantLabel(variant)}</p>}
    <p className="muted">{item.targetSets} series{item.setGoal && ` × ${item.setGoal}`}
      {!!item.restSeconds && ` · Descanso de ${item.restSeconds} s`}</p>
  </header>;
}

function WorkoutPlan({ routine, catalog, sets }: { routine: Routine; catalog: CatalogExercise[]; sets?: RecordedSet[] }) {
  return <div className="editor">{routine.exercises.map((item) => {
    const exercise = catalog.find(({ id }) => id === item.baseExerciseId) ?? item.exerciseSnapshot;
    const rows = sets?.filter((set) => set.exerciseId === item.baseExerciseId && set.slotId === item.slotId);
    return <section className="workout-item editor" key={slotKey(item)}>
      <ExerciseHeading item={item} exercise={exercise} />
      {rows && (rows.length ? <ol className="series-list">{rows.map((set, index) => {
        const variant = exercise?.variants.find(({ variantId }) => variantId === set.variantId);
        return <li key={index}><span>Serie {index + 1}{variant && ` · ${variantLabel(variant)}`}</span><strong>{setLabel(set)}</strong></li>;
      })}</ol> : <p className="muted">Sin series registradas.</p>)}
    </section>;
  })}</div>;
}

function WorkoutRows({ data, api, staffUid, onBusy, onSaved, cancel }: {
  data: TrainingData; api: typeof request; staffUid?: string; onBusy: (value: boolean) => void;
  onSaved: (workout: WorkoutLog) => void; cancel?: () => void;
}) {
  const workout = data.workout;
  const revision = workout.revision ?? 0;
  const key = `gympro:workout:${workout.userId}:${workout.id}:${revision}`;
  const [draft, setDraft] = useState<Draft>(() => {
    const initial: Draft = Object.fromEntries(data.routine.exercises.map((item) => {
      const rows = workout.series.filter((set) => set.exerciseId === item.baseExerciseId && item.slotId === set.slotId)
        .map((set) => ({ variantId: set.variantId, weight: String(set.weight), reps: String(set.reps) }));
      const empty = { variantId: item.defaultVariantId, weight: "", reps: "" };
      return [slotKey(item), rows.length ? rows : [empty]];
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

  function change(item: RoutineExercise, rows: DraftSet[]) {
    const next = { ...draft, [slotKey(item)]: rows };
    setDraft(next);
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const rows: RecordedSet[] = [];
    for (const item of data.routine.exercises) {
      const exercise = data.exercises.find(({ id }) => id === item.baseExerciseId);
      for (const row of draft[slotKey(item)]) {
        const variant = exercise?.variants.find(({ variantId }) => variantId === row.variantId);
        const weighted = exercise && allowsWeight(exercise, variant);
        if (!row.reps && (!weighted || !row.weight)) continue;
        const reps = Number(row.reps);
        const weight = weighted ? Number(row.weight.replace(",", ".")) : 0;
        if (!variant || !Number.isInteger(reps) || reps < 1 || reps > 1000 || !Number.isFinite(weight) || weight < 0 || weight > 1500) {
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
      onSaved(saved);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { lock.current = false; setBusy(false); onBusy(false); }
  }

  return <form className="editor" onSubmit={save}>
    {data.routine.exercises.map((item) => {
      const exercise = data.exercises.find(({ id }) => id === item.baseExerciseId);
      return exercise && <WorkoutExerciseRows key={slotKey(item)} exercise={exercise} item={item}
        rows={draft[slotKey(item)]} change={(rows) => change(item, rows)} busy={busy} />;
    })}
    {error && <Notice>{error}</Notice>}
    <div className="staff-key-actions">
      <button className="button button-primary" disabled={busy}>{busy ? "Guardando…" : workout.finished ? "Guardar cambios" : "Guardar entrenamiento"}</button>
      {cancel && <button className="button button-secondary" type="button" onClick={cancel} disabled={busy}>Cancelar</button>}
    </div>
  </form>;
}

function WorkoutExerciseRows({ exercise, item, rows, change, busy }: {
  exercise: CatalogExercise; item: RoutineExercise; rows: DraftSet[]; change: (rows: DraftSet[]) => void; busy: boolean;
}) {
  const selected = rows[0]?.variantId ?? item.defaultVariantId;
  const unit = seriesUnit(item.setGoal);
  const completed = rows.filter(({ reps }) => Number(reps) > 0).length;
  const empty = { weight: "", reps: "", variantId: selected };
  function update(index: number, patch: Partial<DraftSet>) {
    change(rows.map((row, position) => position === index ? { ...row, ...patch } : row));
  }

  return <fieldset className="workout-item editor" disabled={busy}>
    <ExerciseHeading item={item} exercise={exercise} variantId={selected} />
    {exercise.variants.length > 1 && <ExerciseOptions exercise={exercise} value={selected} onChange={(variantId) =>
      change(rows.map((row) => ({ ...row, variantId })))} />}
    {rows.map((row, index) => {
      const variant = exercise.variants.find((entry) => entry.variantId === row.variantId);
      return <div className="workout-series-row" key={index}>
        <strong>Serie {index + 1}</strong>
        {allowsWeight(exercise, variant) && <label>Peso (kg)<input inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?"
          value={row.weight} onChange={(event) => update(index, { weight: event.target.value })} placeholder="0" /></label>}
        <div className="editor">
          <label htmlFor={`reps-${slotKey(item)}-${index}`}>{unit ? `Cantidad (${unit})` : "Repeticiones"}</label>
          <div className="workout-stepper">
            <button className="button button-secondary" type="button" aria-label={`Restar una unidad de la serie ${index + 1}`}
              onClick={() => update(index, { reps: String(Math.max(1, Number(row.reps || 1) - 1)) })}><Minus size={16} /></button>
            <input id={`reps-${slotKey(item)}-${index}`} inputMode="numeric" type="number" min="1" max="1000" step="1"
              value={row.reps} onChange={(event) => update(index, { reps: event.target.value })} />
            <button className="button button-secondary" type="button" aria-label={`Sumar una unidad de la serie ${index + 1}`}
              onClick={() => update(index, { reps: String(Math.min(1000, Number(row.reps || 0) + 1)) })}><Plus size={16} /></button>
          </div>
        </div>
        {rows.length > 1 && <button className="button button-quiet" type="button" onClick={() => change(rows.filter((_, position) => position !== index))}>
          Quitar serie {index + 1}
        </button>}
      </div>;
    })}
    <div className="staff-key-actions">
      <button className="button button-secondary" type="button" disabled={rows.length >= item.targetSets}
        onClick={() => change([...rows, { ...(rows[0] ?? empty) }])}><Plus size={16} /> Agregar serie</button>
      <small className="muted">{completed} de {item.targetSets} series para el historial del ejercicio</small>
    </div>
  </fieldset>;
}
