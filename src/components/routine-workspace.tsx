"use client";

import { ChevronRight, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { AdminData, CatalogExercise, Routine, RoutineSuggestion } from "@/lib/models";
import { normalizeRoutineLabel, routineLevels, type RoutineLevel } from "@/lib/routine-options";
import { DashboardDialog } from "./dashboard-fields";
import { ExerciseDialog } from "./exercise-catalog-panel";
import { ExerciseMediaImage } from "./exercise-media-image";
import { RoutineEditor, useEditor } from "./routine-editor";
import { RoutineIconDisplay } from "./routine-icons";
import { RoutineMemberPicker } from "./routine-pickers";
import { Loading, Notice } from "./shared";
import { RoutineHistory } from "./workout-history";
import { WorkoutRecordDialog } from "./workout-record";
import { trainingTone } from "@/lib/training-tone";

type RoutineData = Pick<AdminData, "exercises" | "routines" | "users">;
type Editing = { routine?: Routine; suggestion?: RoutineSuggestion; target?: string };

export function RoutineWorkspace({ data, api, refresh, memberId, initialTargetId, onInitialTargetHandled }: {
  data: RoutineData; api: typeof request; refresh: () => Promise<void>; memberId?: string;
  initialTargetId?: string; onInitialTargetHandled?: () => void;
}) {
  const [editing, setEditing] = useState<Editing>();
  const [preview, setPreview] = useState<RoutineSuggestion>();
  const [suggestions, setSuggestions] = useState<RoutineSuggestion[]>();
  const [level, setLevel] = useState<RoutineLevel>(routineLevels[0]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [trainingId, setTrainingId] = useState("");
  const [workoutRevision, setWorkoutRevision] = useState(0);
  const editor = useRef<HTMLDivElement>(null);
  const activeRoutine = data.routines.find(({ id }) => id === trainingId);

  useEffect(() => {
    if (memberId) setTrainingId(new URLSearchParams(window.location.search).get("rutina") ?? "");
  }, [memberId]);

  function openTraining(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("rutina", id);
    else url.searchParams.delete("rutina");
    window.history.replaceState(window.history.state, "", url);
    setTrainingId(id);
  }

  useEffect(() => {
    let active = true;
    api<RoutineSuggestion[]>("routine-suggestions").then((result) => { if (active) setSuggestions(result); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api, attempt]);

  useEffect(() => {
    if (editing) editor.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);

  async function saved() {
    await refresh();
    setEditing(undefined);
    setPreview(undefined);
    setMessage("Rutina guardada.");
  }

  function start(option: Editing) {
    setMessage("");
    setPreview(undefined);
    setEditing(option);
  }

  useEffect(() => {
    if (!initialTargetId || memberId) return;
    start({ target: initialTargetId });
    onInitialTargetHandled?.();
  }, [initialTargetId, memberId]);

  return <div className="routine-workspace">
    <section className="admin-panel editor module-accent-routines">
      <div className="desk-heading"><h2>{memberId ? "Mis rutinas" : "Rutinas asignadas"}</h2>
        <button className="button button-primary" type="button" onClick={() => start({})}><Plus size={18} aria-hidden /> Nueva rutina</button>
      </div>
      {message && <Notice kind="success">{message}</Notice>}
      {editing && <div className="routine-workspace-editor" ref={editor}>
        <RoutineEditor key={editing.routine?.id ?? editing.suggestion?.id ?? "new"} data={data} routine={editing.routine}
          suggestion={editing.suggestion} initialUserId={editing.target} api={api} memberId={memberId}
          onSaved={() => {}} onCancel={() => setEditing(undefined)} refresh={saved} />
      </div>}
      {data.routines.length ? <div className="routine-tile-grid">{data.routines.map((routine) =>
        <div className="routine-tile-wrap" key={routine.id}>
          {memberId ? <button className={`routine-tile training-tone-${routineTone(routine, data.exercises)}`} type="button" onClick={() => openTraining(routine.id)}>
            <RoutineIconDisplay icon={routine.icon} /><strong>{routine.routineName}</strong>
          </button> : <button className={`routine-tile training-tone-${routineTone(routine, data.exercises)}`} type="button" onClick={() => start({ routine })}>
            <RoutineIconDisplay icon={routine.icon} /><strong>{routine.routineName}</strong>
            <small>{data.users.find(({ id }) => id === routine.userId)?.name ?? "Socio asignado"}</small>
          </button>}
          {memberId && routine.createdBy === memberId && <button className="button button-quiet routine-tile-edit" type="button"
            aria-label={`Editar ${routine.routineName}`} onClick={() => start({ routine })}><Pencil size={16} aria-hidden /></button>}
        </div>)}</div> : <p className="muted">Todavía no hay rutinas asignadas.</p>}
    </section>
    <section className="admin-panel editor module-accent-routines">
      <h2>Rutinas sugeridas</h2>
      <h3>Seleccioná el nivel</h3>
      <div className="routine-levels" role="group" aria-label="Nivel de las rutinas">
        {routineLevels.map((item) => <button key={item} className="button button-secondary" type="button"
          aria-pressed={level === item} onClick={() => setLevel(item)}>{item}</button>)}
      </div>
      {error && <><Notice>{error}</Notice><button className="button button-secondary" type="button"
        onClick={() => { setError(""); setAttempt(attempt + 1); }}>Reintentar</button></>}
      {!suggestions && !error && <Loading />}
      {suggestions && <div className="routine-tile-grid">{suggestions.filter((item) => item.level === level).map((item) =>
        <button className={`routine-tile training-tone-${trainingTone(item.exercises.flatMap((entry) => {
          const exercise = data.exercises.find(({ id }) => id === entry.baseExerciseId);
          return exercise ? [exercise.muscleGroup, ...(exercise.categories ?? [])] : [entry.exerciseName];
        }))}`} type="button" key={item.id} onClick={() => setPreview(item)}>
          <RoutineIconDisplay icon={item.icon} /><strong>{item.title}</strong><small>{item.exercises.length} ejercicios</small>
        </button>)}</div>}
    </section>
    <RoutineHistory api={api} memberId={memberId} users={data.users} revision={workoutRevision} />
    {activeRoutine && <WorkoutRecordDialog key={activeRoutine.id} api={api} routine={activeRoutine} catalog={data.exercises}
      close={() => openTraining("")} saved={() => setWorkoutRevision((value) => value + 1)} />}
    {preview && <RoutinePreview key={preview.id} data={data} api={api} suggestion={preview} memberId={memberId}
      close={() => setPreview(undefined)} refresh={saved} edit={(target) => start({ suggestion: preview, target })} />}
  </div>;
}

function routineTone(routine: Routine, exercises: CatalogExercise[]) {
  return trainingTone(routine.exercises.flatMap((entry) => {
    const exercise = exercises.find(({ id }) => id === entry.baseExerciseId);
    return exercise ? [exercise.muscleGroup, ...(exercise.categories ?? [])] : [entry.nameSnapshot];
  }));
}

function RoutinePreview({ data, api, suggestion, memberId, close, refresh, edit }: {
  data: RoutineData; api: typeof request; suggestion: RoutineSuggestion; memberId?: string;
  close: () => void; refresh: () => Promise<void>; edit: (target: string) => void;
}) {
  const [target, setTarget] = useState(memberId ?? "");
  const [exerciseDetail, setExerciseDetail] = useState<{ exercise: CatalogExercise; variantId: string }>();
  const { save, busy, message } = useEditor(api, memberId ? "member-routine" : "routine", refresh, () => {});
  return <>
    <DashboardDialog title={suggestion.title} close={close}
      actions={<button className="button button-secondary" type="button" disabled={busy} onClick={() => edit(target)}><Pencil size={16} aria-hidden /> Editar rutina</button>}>
      <div className="routine-preview-title"><RoutineIconDisplay icon={suggestion.icon} /><strong>{suggestion.level}</strong></div>
      <ol className="routine-preview-list">{suggestion.exercises.map((item, index) => {
        const exercise = data.exercises.find(({ id }) => id === item.baseExerciseId);
        const variant = exercise?.variants.find(({ variantId }) => variantId === item.defaultVariantId)
          ?? exercise?.variants.find(({ variantName, implement }) =>
            normalizeRoutineLabel(variantName) === normalizeRoutineLabel(item.combination.variantName)
            && normalizeRoutineLabel(implement ?? "") === normalizeRoutineLabel(item.combination.implement));
        return <li key={`${item.baseExerciseId}-${index}`}>
          <button className="routine-preview-exercise" type="button" disabled={!exercise || !variant}
            onClick={() => exercise && variant && setExerciseDetail({ exercise, variantId: variant.variantId })}>
            {exercise && <ExerciseMediaImage referenceId={variant?.mediaReferenceId ?? exercise.mediaReferenceId}
              src={variant?.iconUrl ?? exercise.iconUrl} alt="" className="routine-preview-thumb" />}
            <span><strong>{item.exerciseName}</strong>
              <small>{item.combination.variantName} · {item.combination.implement}</small>
              <small>{item.targetSets} × {item.setGoal} · {item.restSeconds ? `Descanso de ${item.restSeconds} s` : "Sin descanso indicado"}</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>
        </li>;
      })}</ol>
      {!memberId && <RoutineMemberPicker users={data.users} value={target} onChange={setTarget} api={api} />}
      {message && <Notice kind={message.error ? "error" : "success"}>{message.text}</Notice>}
      <button className="button button-primary" type="button" disabled={!target || busy} onClick={() => void save({
        userId: target, routineName: `${suggestion.title} · ${suggestion.level}`, icon: suggestion.icon, exercises: suggestion.exercises,
      })}>{busy ? "Asignando..." : "Asignar rutina"}</button>
    </DashboardDialog>
    {exerciseDetail && <ExerciseDialog key={`${exerciseDetail.exercise.id}-${exerciseDetail.variantId}`}
      exercise={exerciseDetail.exercise} initialVariant={exerciseDetail.variantId} users={data.users} memberId={memberId} api={api}
      close={() => setExerciseDetail(undefined)} saved={() => {}} />}
  </>;
}
