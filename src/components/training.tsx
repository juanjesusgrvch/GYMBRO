"use client";

import { Check, ChevronDown, ChevronLeft, ClipboardCheck, Lightbulb, Trophy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import type { Exercise, TrainingData, VariantProgress, WorkoutLog, WorkoutSet } from "@/lib/models";
import { nextRecord } from "@/lib/rules";
import { formatWeight, Loading, Notice, Shell, useSession } from "./shared";

export function TrainingScreen({ routineId }: { routineId: string }) {
  const { session } = useSession();
  if (session === undefined) return <Loading />;
  if (!session?.member) return <main className="shell"><Notice>Ingresá como socio para abrir tu rutina.</Notice><Link className="button button-primary" href="/">Ir al inicio</Link></main>;
  return <Workout key={`${session.uid}/${routineId}`} routineId={routineId} />;
}

function Workout({ routineId }: { routineId: string }) {
  const [data, setData] = useState<TrainingData>();
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [savingSeries, setSavingSeries] = useState(false);
  const locked = useRef(false);
  const router = useRouter();

  useEffect(() => {
    let current = true;
    api<TrainingData>("start", { routineId }).then((result) => { if (current) setData(result); })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [routineId, retry]);

  async function finish() {
    if (!data || locked.current || savingSeries) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await api("finish", { workoutId: data.workout.id });
      router.replace("/");
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
      locked.current = false;
    }
  }

  const target = data?.routine.exercises.reduce((total, exercise) => total + exercise.targetSets, 0) ?? 0;

  return <Shell area="Entrenamiento">
    <Link className="back-link" href="/"><ChevronLeft size={19} /> Mis rutinas</Link>
    {error && <Notice>{error}</Notice>}
    {!data ? error ? <button className="button button-secondary" onClick={() => { setError(""); setRetry(retry + 1); }}>Reintentar</button> : <Loading />
      : <>
        <section className="hero compact">
          <div><p className="section-tag"><span /> Rutina</p><h1>{data.routine.routineName}</h1>
            <p className="muted">{data.workout.series.length} de {target} series guardadas</p></div>
          <div className="hero-icon"><ClipboardCheck size={47} strokeWidth={1.4} aria-hidden /></div>
        </section>
        <progress className="workout-progress" aria-label="Series guardadas" value={data.workout.series.length} max={target} />
        <div className="exercise-list">
          {data.routine.exercises.map((item) => {
            const exercise = data.exercises.find((entry) => entry.id === item.baseExerciseId);
            if (!exercise) return null;
            const sets = data.workout.series.filter((set) => set.exerciseId === exercise.id);
            const expanded = open === exercise.id;
            return <section className="exercise-card" key={exercise.id}>
              <button type="button" className="exercise-toggle" aria-expanded={expanded} aria-controls={expanded ? `exercise-${exercise.id}` : undefined} disabled={savingSeries || busy}
                onClick={() => setOpen(expanded ? undefined : exercise.id)}>
                <span><strong>{exercise.name}</strong><small>{exercise.muscleGroup}</small></span>
                <span className="exercise-count">{sets.length}/{item.targetSets}</span>
                {sets.length === item.targetSets ? <Check size={20} /> : <ChevronDown size={20} className={expanded ? "rotate" : ""} />}
              </button>
              {expanded && <div className="exercise-details" id={`exercise-${exercise.id}`}>
                <div className="technique"><Lightbulb size={20} aria-hidden /><div><strong>Técnica</strong><p>{exercise.techniqueRecommendation}</p></div></div>
                <VariantBox exercise={exercise} defaultVariantId={sets.at(-1)?.variantId ?? item.defaultVariantId} workout={data.workout}
                  target={item.targetSets} onBusy={setSavingSeries} onSave={(workout) => setData((previous) => previous && { ...previous, workout })} />
              </div>}
            </section>;
          })}
        </div>
        <button className="button button-primary finish-button" type="button" onClick={finish} disabled={busy || savingSeries || !data.workout.series.length}>
          <Check size={19} /> {busy ? "Finalizando…" : "Finalizar entrenamiento"}
        </button>
      </>}
  </Shell>;
}

function VariantBox({ exercise, defaultVariantId, workout, target, onSave, onBusy }: {
  exercise: Exercise; defaultVariantId: string; workout: WorkoutLog; target: number; onSave: (workout: WorkoutLog) => void; onBusy: (saving: boolean) => void;
}) {
  const [variantId, setVariantId] = useState(defaultVariantId);
  const [saving, setSaving] = useState(false);
  const sets = workout.series.filter((set) => set.exerciseId === exercise.id);
  return <>
    <label>Variante<select value={variantId} disabled={saving} onChange={(event) => setVariantId(event.target.value)}>
      {exercise.variants.map((variant) => <option key={variant.variantId} value={variant.variantId}>{variant.variantName}</option>)}
    </select></label>
    <SeriesForm key={variantId} exerciseId={exercise.id} variantId={variantId} workout={workout}
      complete={sets.length >= target} onSave={onSave} onBusy={(value) => { setSaving(value); onBusy(value); }} />
    {!!sets.length && <ul className="series-list" aria-label="Series guardadas del ejercicio">
      {sets.map((set, index) => <li key={index}>
        <span>Serie {index + 1} · {workout.exercises.find((entry) => entry.exerciseId === exercise.id && entry.variantId === set.variantId)?.variantNameSnapshot}</span>
        <strong>{formatWeight(set.weight)} kg × {set.reps}</strong>
      </li>)}
    </ul>}
  </>;
}

function SeriesForm({ exerciseId, variantId, workout, complete, onSave, onBusy }: {
  exerciseId: string; variantId: string; workout: WorkoutLog; complete: boolean;
  onSave: (workout: WorkoutLog) => void; onBusy: (busy: boolean) => void;
}) {
  const [progress, setProgress] = useState<VariantProgress>();
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [retry, setRetry] = useState(0);
  const [conflict, setConflict] = useState(false);
  const touched = useRef(false);
  const locked = useRef(false);
  const workoutId = workout.id;
  const latestSaved = workout.series.filter((set) => set.exerciseId === exerciseId && set.variantId === variantId).at(-1);

  useEffect(() => {
    let current = true;
    api<VariantProgress>("progress", { exerciseId, variantId, workoutId }).then((history) => {
      if (!current) return;
      setProgress(history);
      if (!touched.current && history.last) setWeight(String(history.last.weight));
    }).catch((reason) => { if (current) setHistoryError(errorMessage(reason)); });
    return () => { current = false; };
  }, [exerciseId, variantId, workoutId, retry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    onBusy(true);
    setError("");
    const set = { weight: Number(weight.replace(",", ".")), reps: Number(reps) };
    try {
      const result = await api<WorkoutLog>("series", { workoutId, exerciseId, variantId, index: workout.series.length, ...set });
      setProgress((previous) => previous && { ...previous, record: nextRecord(previous.record, set) });
      setReps("");
      onSave(result);
    } catch (reason) {
      setError(errorMessage(reason));
      setConflict(reason instanceof ApiError && reason.status === 409);
    } finally {
      setSaving(false);
      onBusy(false);
      locked.current = false;
    }
  }

  const lift = (set: WorkoutSet | null) => set ? `${formatWeight(set.weight)} kg × ${set.reps}` : "Sin historial";

  return <>
    {historyError ? <div><Notice>{historyError}</Notice><button type="button" className="button button-secondary" onClick={() => { setHistoryError(""); setRetry(retry + 1); }}>Reintentar historial</button></div>
      : !progress ? <Loading label="Cargando historial…" />
      : <div className="metrics">
        <div><span>Última carga</span><strong>{lift(progress.last)}</strong></div>
        <div><span><Trophy size={15} aria-hidden /> Récord de la variante</span><strong>{lift(progress.record)}</strong></div>
      </div>}
    {!complete && <form onSubmit={submit} className="series-form">
      <label>Peso (kg)<input type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" required value={weight}
        placeholder={latestSaved ? String(latestSaved.weight) : "0"}
        onChange={(event) => { touched.current = true; setWeight(event.target.value); }} /></label>
      <label>Repeticiones<input type="number" inputMode="numeric" min={1} max={1000} step={1} required value={reps}
        placeholder="0" onChange={(event) => setReps(event.target.value)} /></label>
      {error && <Notice>{error}</Notice>}
      {conflict ? <button className="button button-secondary" type="button" onClick={() => window.location.reload()}>Recargar entrenamiento</button>
        : <button className="button button-primary" disabled={saving}><Check size={18} /> {saving ? "Guardando…" : "Guardar serie"}</button>}
    </form>}
  </>;
}
