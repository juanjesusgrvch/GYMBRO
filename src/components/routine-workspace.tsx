"use client";

import { ChevronDown, ChevronRight, Pencil, Plus, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { AdminData, CatalogExercise, Routine, RoutineSuggestion, TrainingPreferences } from "@/lib/models";
import { normalizeRoutineLabel, routineLevels, trainingBlocks, type RoutineLevel, type TrainingBlock } from "@/lib/routine-options";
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
import { HaloTabs, HaloTabsIndicator, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";
import { ChoicePoll } from "./ui/choice-poll";
import { CosmicButton } from "./ui/cosmic-button";
import NeumorphButton from "./ui/neumorph-button";

type RoutineData = Pick<AdminData, "exercises" | "routines" | "users">;
type Editing = { routine?: Routine; suggestion?: RoutineSuggestion; target?: string };
const preferenceStorageKey = (uid: string) => `gympro:training-preferences:${uid}`;
const continueStorageKey = (uid: string) => `gympro:continue-training:${uid}`;

export function RoutineWorkspace({ data, api, refresh, memberId, initialTargetId, onInitialTargetHandled, initialPreferences, persistPreferences = true }: {
  data: RoutineData; api: typeof request; refresh: () => Promise<void>; memberId?: string;
  initialTargetId?: string; onInitialTargetHandled?: () => void;
  initialPreferences?: TrainingPreferences; persistPreferences?: boolean;
}) {
  const [editing, setEditing] = useState<Editing>();
  const [preview, setPreview] = useState<RoutineSuggestion>();
  const [suggestions, setSuggestions] = useState<RoutineSuggestion[]>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [trainingId, setTrainingId] = useState("");
  const [workoutRevision, setWorkoutRevision] = useState(0);
  const [trainingPreferences, setTrainingPreferences] = useState<TrainingPreferences>();
  const [guideOpen, setGuideOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [sharingRoutine, setSharingRoutine] = useState<Routine>();
  const [sharePin, setSharePin] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [guideLevel, setGuideLevel] = useState<RoutineLevel>("Básico");
  const [guideBlocks, setGuideBlocks] = useState<TrainingBlock[]>([]);
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideError, setGuideError] = useState("");
  const [continueTrainingId, setContinueTrainingId] = useState("");
  const savedJustNow = useRef(false);
  const editor = useRef<HTMLDivElement>(null);
  const activeRoutine = data.routines.find(({ id }) => id === trainingId);
  const membersWithRoutines = data.users.flatMap((user) => {
    const routines = data.routines.filter((routine) => routine.userId === user.id);
    return routines.length ? [{ ...user, routines }] : [];
  });
  const recommendedRoutineId = useMemo(() => trainingPreferences
    ? recommendRoutine(data.routines, data.exercises, trainingPreferences) : data.routines[0]?.id ?? "", [data.routines, data.exercises, trainingPreferences]);

  useEffect(() => {
    if (memberId) setTrainingId(new URLSearchParams(window.location.search).get("rutina") ?? "");
  }, [memberId]);

  useEffect(() => {
    if (!memberId) return;
    if (initialPreferences) {
      setTrainingPreferences(initialPreferences);
      setGuideLevel(initialPreferences.level);
      setGuideBlocks(initialPreferences.blocks);
      return;
    }
    try {
      const preferences = sessionStorage.getItem(preferenceStorageKey(memberId));
      if (preferences) setTrainingPreferences(JSON.parse(preferences) as TrainingPreferences);
      setContinueTrainingId(sessionStorage.getItem(continueStorageKey(memberId)) ?? "");
    } catch { /* The guided start can be used without browser storage. */ }
  }, [initialPreferences, memberId]);

  function openTraining(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("rutina", id);
    else url.searchParams.delete("rutina");
    window.history.replaceState(window.history.state, "", url);
    setTrainingId(id);
  }

  async function completeGuide() {
    const preferences = { level: guideLevel, blocks: guideBlocks };
    setGuideBusy(true);
    setGuideError("");
    try {
      if (memberId && persistPreferences) await api("training-preferences-save", preferences);
      setTrainingPreferences(preferences);
      setGuideOpen(false);
      if (memberId) try { sessionStorage.setItem(preferenceStorageKey(memberId), JSON.stringify(preferences)); } catch { /* Optional preference. */ }
    } catch (reason) { setGuideError(errorMessage(reason)); }
    finally { setGuideBusy(false); }
  }

  function beginRecommendedTraining() {
    const target = data.routines.some(({ id }) => id === continueTrainingId) ? continueTrainingId : recommendedRoutineId;
    if (!target) return;
    const card = [...document.querySelectorAll<HTMLElement>("[data-routine-id]")].find((item) => item.dataset.routineId === target);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (continueTrainingId) openTraining(continueTrainingId);
    else openTraining(target);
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
      {editing && <DashboardDialog title={editing.routine?.routineName ?? editing.suggestion?.title ?? "Nueva rutina"}
        leading={<RoutineIconDisplay icon={editing.routine?.icon ?? editing.suggestion?.icon ?? "tabler:barbell"} />} close={() => setEditing(undefined)}
        actions={editing.routine && !memberId ? <button className="button button-quiet" type="button" aria-label="Compartir rutina"
          onClick={() => { setSharingRoutine(editing.routine); setSharePin(""); setShareMessage(""); }}><Share2 size={18} /></button> : undefined}>
        <div className="routine-workspace-editor" ref={editor}>
        <RoutineEditor key={`${editing.routine?.id ?? editing.suggestion?.id ?? "new"}:${editing.target ?? ""}`} data={data} routine={editing.routine}
          suggestion={editing.suggestion} initialUserId={editing.target} api={api} memberId={memberId}
          onSaved={() => {}} onCancel={() => setEditing(undefined)} refresh={saved} />
        </div>
      </DashboardDialog>}
      {sharingRoutine && <DashboardDialog title="Compartir rutina" leading={<Share2 size={20} aria-hidden />} close={() => setSharingRoutine(undefined)}>
        <form className="editor" onSubmit={async (event) => {
          event.preventDefault(); setShareBusy(true); setShareMessage("");
          try {
            const target = await api<{ id: string; name: string }>("renewal-member", { pin: sharePin });
            await api("routine", { userId: target.id, routineName: `${sharingRoutine.routineName} (copia)`, icon: sharingRoutine.icon,
              exercises: sharingRoutine.exercises.map((item) => ({ baseExerciseId: item.baseExerciseId, defaultVariantId: item.defaultVariantId,
                targetSets: item.targetSets, restSeconds: item.restSeconds, setGoal: item.setGoal })) });
            setShareMessage(`Rutina asignada a ${target.name}.`); setSharePin(""); await refresh();
          } catch (reason) { setShareMessage(errorMessage(reason)); }
          finally { setShareBusy(false); }
        }}>
          <label>PIN del socio<input value={sharePin} inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12}
            onChange={(event) => setSharePin(event.target.value.replace(/\D/g, "").slice(0, 12))} required /></label>
          {shareMessage && <Notice>{shareMessage}</Notice>}
          <p className="muted">Se enviará una copia de «{sharingRoutine.routineName}» a ese socio.</p>
          <button className="button button-primary" type="submit" disabled={shareBusy || sharePin.length < 4}>{shareBusy ? "Asignando…" : "Asignar copia"}</button>
        </form>
      </DashboardDialog>}
      {memberId ? data.routines.length ? <div className="routine-tile-grid">{[...data.routines].sort((a, b) => scoreRoutine(b, data.exercises, trainingPreferences) - scoreRoutine(a, data.exercises, trainingPreferences)).map((routine) =>
        <div className={`routine-tile-wrap${routine.id === recommendedRoutineId ? " routine-tile-recommended" : ""}`} key={routine.id} data-routine-id={routine.id}>
          <button className={`routine-tile training-tone-${routineTone(routine, data.exercises)}`} type="button" onClick={() => openTraining(routine.id)}>
            <RoutineIconDisplay icon={routine.icon} /><strong>{routine.routineName}</strong>
          </button>
          {routine.createdBy === memberId && <button className="button button-quiet routine-tile-edit" type="button"
            aria-label={`Editar ${routine.routineName}`} onClick={() => start({ routine })}><Pencil size={16} aria-hidden /></button>}
        </div>)}</div> : <p className="muted">Todav?a no hay rutinas asignadas.</p>
        : membersWithRoutines.length ? <div className="routine-member-groups" aria-label="Socios con rutinas">
          {membersWithRoutines.map((user) => <details className="routine-member-group" key={user.id}>
            <summary><span><strong>{user.name}</strong><small>{user.routines.length} {user.routines.length === 1 ? "rutina" : "rutinas"}</small></span>
              <ChevronRight size={18} aria-hidden /></summary>
            <div className="routine-member-cards">{user.routines.map((routine) =>
              <button className={`routine-tile training-tone-${routineTone(routine, data.exercises)}`} type="button" key={routine.id}
                onClick={() => start({ routine })}>
                <RoutineIconDisplay icon={routine.icon} /><strong>{routine.routineName}</strong><small>{routine.exercises.length} ejercicios</small>
              </button>)}</div>
          </details>)}
        </div> : <p className="muted">Todav?a no hay rutinas asignadas.</p>}
    </section>
    <section className="admin-panel editor module-accent-routines routine-suggestions-panel">
      <div className="desk-heading"><h2>Rutinas sugeridas</h2>
        <NeumorphButton type="button" intent="default" className="suggestions-toggle" aria-expanded={suggestionsOpen}
          onClick={() => setSuggestionsOpen((open) => !open)}>{suggestionsOpen ? "Ocultar" : "Ver"}
          {suggestionsOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</NeumorphButton>
      </div>
      {suggestionsOpen && <>
      {error && <><Notice>{error}</Notice><button className="button button-secondary" type="button"
        onClick={() => { setError(""); setAttempt(attempt + 1); }}>Reintentar</button></>}
      {!suggestions && !error && <Loading />}
      {suggestions && <div className="routine-tile-grid">{suggestions.filter((item) => item.level === routineLevels[0]).map((item) =>
        <button className={`routine-tile training-tone-${trainingTone(item.exercises.flatMap((entry) => {
          const exercise = data.exercises.find(({ id }) => id === entry.baseExerciseId);
          return exercise ? [exercise.muscleGroup, ...(exercise.categories ?? [])] : [entry.exerciseName];
        }))}`} type="button" key={item.id} onClick={() => setPreview(item)}>
          <RoutineIconDisplay icon={item.icon} /><strong>{item.title}</strong><small>{item.exercises.length} ejercicios</small>
        </button>)}</div>}
      </>}
    </section>
    <RoutineHistory api={api} memberId={memberId} users={data.users} revision={workoutRevision} />
    {activeRoutine && <WorkoutRecordDialog key={activeRoutine.id} api={api} routine={activeRoutine} catalog={data.exercises}
      close={() => {
        openTraining("");
        if (memberId) try {
          if (savedJustNow.current) { sessionStorage.removeItem(continueStorageKey(memberId)); setContinueTrainingId(""); savedJustNow.current = false; }
          else { sessionStorage.setItem(continueStorageKey(memberId), activeRoutine.id); setContinueTrainingId(activeRoutine.id); }
        } catch { /* Session continuity is optional when storage is unavailable. */ }
      }} saved={() => { savedJustNow.current = true; setWorkoutRevision((value) => value + 1); }} />}
    {preview && <RoutinePreview key={preview.id} data={data} api={api} suggestion={preview}
      options={suggestions?.filter(({ title }) => title === preview.title) ?? [preview]} memberId={memberId}
      close={() => setPreview(undefined)} refresh={saved} edit={(target, selected) => start({ suggestion: selected, target })} />}
    {memberId && !activeRoutine && !guideOpen && !editing && !preview && <div className="member-training-cta">
      <CosmicButton as="button" type="button" className="member-cosmic-cta" onClick={() => {
        if (!trainingPreferences) setGuideOpen(true);
        else beginRecommendedTraining();
      }}>
        {data.routines.some(({ id }) => id === continueTrainingId) ? "Continuar entrenamiento" : "Empezar a entrenar"}
      </CosmicButton>
    </div>}
    {guideOpen && <DashboardDialog title="Prepará tu entrenamiento" close={() => setGuideOpen(false)}
      actions={<NeumorphButton type="button" intent="default" className="gym-neumorph-primary" loading={guideBusy} disabled={guideBusy || !guideBlocks.length}
        onClick={() => void completeGuide()}>Ver mis rutinas</NeumorphButton>}>
      <div className="training-guide">
        {guideError && <Notice>{guideError}</Notice>}
        <ChoicePoll.Root value={guideLevel} onValueChange={(value) => setGuideLevel(String(value) as RoutineLevel)}>
          <ChoicePoll.Header><ChoicePoll.Title>Nivel de entrenamiento</ChoicePoll.Title><ChoicePoll.Description>Elegí el nivel que mejor te represente.</ChoicePoll.Description></ChoicePoll.Header>
          <ChoicePoll.Options className="training-guide-options">
            {routineLevels.map((level) => <ChoicePoll.Option key={level} value={level}>
              <ChoicePoll.Indicator /><ChoicePoll.Label>{level}</ChoicePoll.Label>
            </ChoicePoll.Option>)}
          </ChoicePoll.Options>
        </ChoicePoll.Root>
        <ChoicePoll.Root value={guideBlocks} multiple onValueChange={(value) => setGuideBlocks((Array.isArray(value) ? value : [value]) as TrainingBlock[])}>
          <ChoicePoll.Header><ChoicePoll.Title>¿Qué bloques querés trabajar?</ChoicePoll.Title><ChoicePoll.Description>Podés elegir más de uno.</ChoicePoll.Description></ChoicePoll.Header>
          <ChoicePoll.Options className="training-guide-options">
            {trainingBlocks.map((block) => <ChoicePoll.Option key={block} value={block}>
              <ChoicePoll.Indicator /><ChoicePoll.Label>{block}</ChoicePoll.Label>
            </ChoicePoll.Option>)}
          </ChoicePoll.Options>
        </ChoicePoll.Root>
      </div>
    </DashboardDialog>}
  </div>;
}

function routineTone(routine: Routine, exercises: CatalogExercise[]) {
  return trainingTone(routine.exercises.flatMap((entry) => {
    const exercise = exercises.find(({ id }) => id === entry.baseExerciseId);
    return exercise ? [exercise.muscleGroup, ...(exercise.categories ?? [])] : [entry.nameSnapshot];
  }));
}

function scoreRoutine(routine: Routine, exercises: CatalogExercise[], preferences?: TrainingPreferences) {
  if (!preferences) return 0;
  const text = normalizeRoutineLabel(routine.routineName);
  const wantedLevel = normalizeRoutineLabel(preferences.level);
  let score = text.includes(wantedLevel) ? 10 : 0;
  const terms: Record<string, string[]> = {
    empuje: ["push", "pecho", "hombro", "triceps", "empuje"],
    traccion: ["pull", "espalda", "biceps", "remo", "traccion"],
    piernas: ["pierna", "cuadriceps", "isquiotibial", "gluteo", "pantorrilla"],
    core: ["core", "abdomen", "abdominal", "oblicuo"],
    cardio: ["cardio", "pliometria", "acondicionamiento", "resistencia"],
  };
  const exerciseText = routine.exercises.map((item) => {
    const exercise = exercises.find(({ id }) => id === item.baseExerciseId);
    return normalizeRoutineLabel([item.nameSnapshot, exercise?.name, exercise?.muscleGroup, ...(exercise?.categories ?? [])].join(" "));
  }).join(" ");
  for (const block of preferences.blocks) {
    const matchTerms = terms[normalizeRoutineLabel(block)] ?? [normalizeRoutineLabel(block)];
    if (matchTerms.some((term) => exerciseText.includes(normalizeRoutineLabel(term)))) score += 2;
  }
  return score;
}

function recommendRoutine(routines: Routine[], exercises: CatalogExercise[], preferences: TrainingPreferences) {
  return [...routines].sort((a, b) => scoreRoutine(b, exercises, preferences) - scoreRoutine(a, exercises, preferences))[0]?.id ?? "";
}

function RoutinePreview({ data, api, suggestion, options, memberId, close, refresh, edit }: {
  data: RoutineData; api: typeof request; suggestion: RoutineSuggestion; options: RoutineSuggestion[]; memberId?: string;
  close: () => void; refresh: () => Promise<void>; edit: (target: string, selected: RoutineSuggestion) => void;
}) {
  const [target, setTarget] = useState(memberId ?? "");
  const [selectedId, setSelectedId] = useState(suggestion.id);
  const selectedSuggestion = options.find(({ id }) => id === selectedId) ?? suggestion;
  const [exerciseDetail, setExerciseDetail] = useState<{ exercise: CatalogExercise; variantId: string }>();
  const { save, busy, message } = useEditor(api, memberId ? "member-routine" : "routine", refresh, () => {});
  return <>
    <DashboardDialog title={suggestion.title} leading={<RoutineIconDisplay icon={selectedSuggestion.icon} />} close={close}
      actions={<button className="button button-secondary" type="button" disabled={busy} onClick={() => edit(target, selectedSuggestion)}><Pencil size={16} aria-hidden /> Editar rutina</button>}>
      <div className="routine-preview-title"><RoutineIconDisplay icon={selectedSuggestion.icon} /><strong>{selectedSuggestion.level}</strong></div>
      <HaloTabs value={selectedSuggestion.level} onValueChange={(value) => {
        const next = options.find(({ level: itemLevel }) => itemLevel === value);
        if (next) setSelectedId(next.id);
      }}>
        <HaloTabsList variant="pill" className="routine-level-tabs">
          {routineLevels.map((item) => <HaloTabsTrigger key={item} value={item} disabled={!options.some((option) => option.level === item)}>{item}</HaloTabsTrigger>)}
          <HaloTabsIndicator variant="pill" />
        </HaloTabsList>
      </HaloTabs>
      <ol className="routine-preview-list">{selectedSuggestion.exercises.map((item, index) => {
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
        userId: target, routineName: `${selectedSuggestion.title} · ${selectedSuggestion.level}`, icon: selectedSuggestion.icon, exercises: selectedSuggestion.exercises,
      })}>{busy ? "Asignando..." : "Asignar rutina"}</button>
    </DashboardDialog>
    {exerciseDetail && <ExerciseDialog key={`${exerciseDetail.exercise.id}-${exerciseDetail.variantId}`}
      exercise={exerciseDetail.exercise} initialVariant={exerciseDetail.variantId} users={data.users} memberId={memberId} api={api}
      close={() => setExerciseDetail(undefined)} saved={() => {}} />}
  </>;
}
