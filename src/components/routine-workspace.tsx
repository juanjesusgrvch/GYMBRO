"use client";

import { ChevronDown, ChevronRight, Dumbbell, Pencil, Plus, RefreshCw, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { AdminData, CatalogExercise, Routine, RoutineSuggestion, TrainingData, TrainingPreferences, WorkoutLog } from "@/lib/models";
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

export function RoutineWorkspace({ data, api, refresh, memberId, initialTargetId, onInitialTargetHandled, initialPreferences, persistPreferences = true, liveOpenRoutineId }: {
  data: RoutineData; api: typeof request; refresh: () => Promise<void>; memberId?: string;
  initialTargetId?: string; onInitialTargetHandled?: () => void;
  initialPreferences?: TrainingPreferences; persistPreferences?: boolean; liveOpenRoutineId?: string;
}) {
  const [editing, setEditing] = useState<Editing>();
  const [recordingRoutine, setRecordingRoutine] = useState<Routine>();
  const [preview, setPreview] = useState<RoutineSuggestion>();
  const [suggestions, setSuggestions] = useState<RoutineSuggestion[]>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [trainingId, setTrainingId] = useState("");
  const [workoutRevision, setWorkoutRevision] = useState(0);
  const [trainingPreferences, setTrainingPreferences] = useState<TrainingPreferences>();
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState<1 | 2 | 3>(1);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [sharingRoutine, setSharingRoutine] = useState<Routine>();
  const [sharePin, setSharePin] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [assignedQuery, setAssignedQuery] = useState("");
  const [assignedPage, setAssignedPage] = useState(1);
  const [guideLevel, setGuideLevel] = useState<RoutineLevel>("Básico");
  const [guideBlocks, setGuideBlocks] = useState<TrainingBlock[]>([]);
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideError, setGuideError] = useState("");
  const [continueTrainingId, setContinueTrainingId] = useState("");
  const [onlineTraining, setOnlineTraining] = useState<TrainingData | null>();
  const [pendingTrainingId, setPendingTrainingId] = useState("");
  const [highlightRoutineId, setHighlightRoutineId] = useState("");
  const [activeRoutineIds, setActiveRoutineIds] = useState<Record<string, string>>({});
  const [refreshingActive, setRefreshingActive] = useState(false);
  const [workoutConflict, setWorkoutConflict] = useState<{ activeRoutineId: string; requested: Routine }>();
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const hadOnlineRef = useRef(false);
  const savedJustNow = useRef(false);
  const cancelledJustNow = useRef(false);
  const editor = useRef<HTMLDivElement>(null);
  const assignedRef = useRef<HTMLElement>(null);
  const activeRoutine = data.routines.find(({ id }) => id === trainingId);
  const membersWithRoutines = data.users.flatMap((user) => {
    const routines = data.routines.filter((routine) => routine.userId === user.id);
    return routines.length ? [{ ...user, routines }] : [];
  });
  const assignedFiltered = membersWithRoutines.filter(({ name }) => normalizeRoutineLabel(name).includes(normalizeRoutineLabel(assignedQuery)));
  const assignedPageCount = Math.max(1, Math.ceil(assignedFiltered.length / 6));
  const assignedCurrentPage = Math.min(assignedPage, assignedPageCount);
  const assignedVisible = assignedFiltered.slice((assignedCurrentPage - 1) * 6, assignedCurrentPage * 6);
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

  useEffect(() => {
    if (!memberId) return;
    let active = true;
    const syncActiveWorkout = () => {
      if (document.visibilityState !== "visible") return;
      void api<TrainingData | null>("canvas-get").then((result) => {
        if (!active) return;
        setOnlineTraining(result);
        setContinueTrainingId(result?.workout.routineId ?? "");
        if (result) hadOnlineRef.current = true;
        else if (hadOnlineRef.current) {
          hadOnlineRef.current = false;
          setHighlightRoutineId("");
          void refreshRef.current();
        }
      }).catch(() => { if (active) setOnlineTraining(null); });
    };
    void syncActiveWorkout();
    const timer = window.setInterval(syncActiveWorkout, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api, memberId]);

  useEffect(() => {
    if (memberId && liveOpenRoutineId && data.routines.some(({ id }) => id === liveOpenRoutineId)) openTraining(liveOpenRoutineId);
  }, [data.routines, liveOpenRoutineId, memberId]);

  useEffect(() => {
    if (memberId) return;
    let active = true;
    const refreshActive = () => {
      if (document.visibilityState !== "visible") return;
      void api<Record<string, string>>("staff-active-workouts").then((result) => { if (active) setActiveRoutineIds(result); }).catch(() => {});
    };
    const onVisibilityChange = () => { if (document.visibilityState === "visible") refreshActive(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    refreshActive();
    const timer = window.setInterval(refreshActive, 8000);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [api, memberId]);

  function openTraining(id: string) {
    if (memberId && id && onlineTraining && onlineTraining.workout.routineId !== id) {
      setPendingTrainingId(id);
      return;
    }
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("rutina", id);
    else url.searchParams.delete("rutina");
    window.history.replaceState(window.history.state, "", url);
    if (memberId && id) setHighlightRoutineId(id);
    setTrainingId(id);
  }

  async function completeGuide() {
    if (guideStep === 1) { setGuideStep(2); return; }
    if (guideStep === 2) {
      if (!guideBlocks.length) return;
      const preferences = { level: guideLevel, blocks: guideBlocks };
      setGuideBusy(true); setGuideError("");
      try {
        const result = memberId && persistPreferences
          ? await api<{ count: number }>("training-preferences-complete", preferences)
          : { count: 0 };
        setTrainingPreferences(preferences);
        if (memberId) try { sessionStorage.setItem(preferenceStorageKey(memberId), JSON.stringify(preferences)); } catch { /* Optional preference. */ }
        setGuideOpen(false);
        await refresh();
        setMessage(result.count ? `${result.count} ${result.count === 1 ? "rutina fue asignada" : "rutinas fueron asignadas"} a tu perfil.` : "Tus preferencias fueron guardadas.");
        window.setTimeout(() => assignedRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
      } catch (reason) { setGuideError(errorMessage(reason)); }
      finally { setGuideBusy(false); }
      return;
    }
    const firstSuggestion = suggestions?.find((item) => item.level === guideLevel);
    setGuideOpen(false);
    if (firstSuggestion) setPreview(firstSuggestion);
  }

  function beginRecommendedTraining() {
    const activeId = onlineTraining?.workout.routineId;
    const target = activeId ?? (continueTrainingId && data.routines.some(({ id }) => id === continueTrainingId) ? continueTrainingId : "");
    if (!target) {
      assignedRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightRoutineId(data.routines[0]?.id ?? "");
      return;
    }
    const card = [...document.querySelectorAll<HTMLElement>("[data-routine-id]")].find((item) => item.dataset.routineId === target);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (activeId) openTraining(activeId);
    else if (continueTrainingId) openTraining(continueTrainingId);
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
  useEffect(() => {
    if (!highlightRoutineId) return;
    const card = document.querySelector<HTMLElement>(`[data-routine-id="${highlightRoutineId}"]`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = window.setTimeout(() => setHighlightRoutineId(""), 2200);
    return () => window.clearTimeout(timer);
  }, [data.routines, highlightRoutineId]);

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

  return <div className={`routine-workspace${memberId ? " member-routine-workspace" : ""}`}>
      <section ref={assignedRef} className="admin-panel editor module-accent-routines">
      <div className="desk-heading"><h2>{memberId ? "Mis rutinas" : "Rutinas asignadas"}</h2>
        {!memberId && <button className="button button-quiet routine-active-refresh" type="button" aria-label="Actualizar entrenamientos activos" title="Actualizar entrenamientos activos" disabled={refreshingActive}
          onClick={async () => { setRefreshingActive(true); try { setActiveRoutineIds(await api<Record<string, string>>("staff-active-workouts")); } catch { /* El polling automático volverá a intentarlo. */ } finally { setRefreshingActive(false); } }}>
          <RefreshCw size={16} aria-hidden className={refreshingActive ? "is-spinning" : undefined} />
        </button>}
        {!memberId && <label className="routine-assigned-search"><span className="sr-only">Buscar socio</span><input type="search" value={assignedQuery} placeholder="Buscar socio"
          onChange={(event) => { setAssignedQuery(event.target.value); setAssignedPage(1); }} /></label>}
        <button className="button button-primary" type="button" onClick={() => start({})}><Plus size={18} aria-hidden /> Nueva rutina</button>
      </div>
      {message && <Notice kind="success">{message}</Notice>}
      {editing && <DashboardDialog variant={editing.routine ? "crystal" : undefined} contentClassName={editing.routine ? "routine-crystal-modal" : ""} title={editing.routine?.routineName ?? editing.suggestion?.title ?? "Nueva rutina"}
        leading={<RoutineIconDisplay icon={editing.routine?.icon ?? editing.suggestion?.icon ?? "tabler:barbell"} />} close={() => setEditing(undefined)}
        actions={editing.routine && !memberId ? <button className="button button-quiet" type="button" aria-label="Compartir rutina"
          onClick={() => { setSharingRoutine(editing.routine); setSharePin(""); setShareMessage(""); }}><Share2 size={18} /></button> : undefined}
        headerAction={editing.routine && !memberId ? <button className="button routine-record-button" type="button"
          onClick={() => setRecordingRoutine(editing.routine)}><Dumbbell size={18} aria-hidden /> Registrar entrenamiento</button> : undefined}>
        <div className="routine-workspace-editor" ref={editor}>
        <RoutineEditor key={`${editing.routine?.id ?? editing.suggestion?.id ?? "new"}:${editing.target ?? ""}`} data={data} routine={editing.routine}
          suggestion={editing.suggestion} initialUserId={editing.target} api={api} memberId={memberId}
          onSaved={() => {}} onCancel={() => setEditing(undefined)} refresh={saved} />
        </div>
      </DashboardDialog>}
      {recordingRoutine && <WorkoutRecordDialog key={`staff-record-${recordingRoutine.id}`} api={api} routine={recordingRoutine}
        catalog={data.exercises} staffUid={recordingRoutine.userId} close={() => setRecordingRoutine(undefined)}
        conflict={(active) => { setRecordingRoutine(undefined); setWorkoutConflict({ activeRoutineId: active.routineId, requested: recordingRoutine }); }}
        saved={() => setRecordingRoutine(undefined)} />}
      {sharingRoutine && <DashboardDialog title="Compartir rutina" contentClassName="routine-share-dialog" leading={<span className="dialog-leading-badge"><Share2 size={19} aria-hidden /></span>} close={() => setSharingRoutine(undefined)}>
        <form className="editor" onSubmit={async (event) => {
          event.preventDefault(); setShareBusy(true); setShareMessage("");
          try {
            const target = data.users.find(({ id }) => id === sharePin);
            if (!target) throw new Error("Seleccioná un socio de la lista.");
            await api("routine", { userId: target.id, editableBy: target.id, routineName: sharingRoutine.routineName, icon: sharingRoutine.icon,
              exercises: sharingRoutine.exercises.map((item) => ({ baseExerciseId: item.baseExerciseId, defaultVariantId: item.defaultVariantId,
                targetSets: item.targetSets, restSeconds: item.restSeconds, setGoal: item.setGoal })) });
            setShareMessage(`Se ha compartido la rutina con ${target.name}.`); setSharePin(""); await refresh();
          } catch (reason) { setShareMessage(errorMessage(reason)); }
          finally { setShareBusy(false); }
        }}>
          <RoutineMemberPicker users={data.users} value={sharePin} api={api} onChange={setSharePin} allowPin={false} />
          {shareMessage && <div className="routine-share-success" role="status">{shareMessage}</div>}
          <p className="muted">Se enviará una copia de «{sharingRoutine.routineName}» a ese socio.</p>
          <button className="button button-primary" type="submit" disabled={shareBusy || sharePin.length < 4}>{shareBusy ? "Asignando…" : "Asignar copia"}</button>
        </form>
      </DashboardDialog>}
      {memberId ? data.routines.length ? <div className="routine-tile-grid">{[...data.routines].sort((a, b) => scoreRoutine(b, data.exercises, trainingPreferences) - scoreRoutine(a, data.exercises, trainingPreferences)).map((routine) =>
        <div className={`routine-tile-wrap${!onlineTraining && !highlightRoutineId && routine.id === recommendedRoutineId ? " routine-tile-recommended" : ""}${routine.id === (onlineTraining?.workout.routineId ?? highlightRoutineId) ? " routine-tile-highlight" : ""}`} key={routine.id} data-routine-id={routine.id}>
          <button className={`routine-tile training-tone-${routineTone(routine, data.exercises)}`} type="button" onClick={() => openTraining(routine.id)}>
            {onlineTraining?.workout.routineId === routine.id && <span className="routine-live-dot" aria-label="Entrenamiento activo" title="Entrenamiento activo" />}
            <RoutineIconDisplay icon={routine.icon} /><strong>{routine.routineName}</strong>
          </button>
          {routine.createdBy === memberId && <button className="button button-quiet routine-tile-edit" type="button"
            aria-label={`Editar ${routine.routineName}`} onClick={() => start({ routine })}><Pencil size={16} aria-hidden /></button>}
        </div>)}</div> : <p className="muted">Todavía no hay rutinas asignadas.</p>
        : assignedVisible.length ? <><div className="routine-member-groups" aria-label="Socios con rutinas">
          {assignedVisible.map((user) => <details className="routine-member-group" key={user.id}>
            <summary><span><strong>{user.name}</strong><small>{user.routines.length} {user.routines.length === 1 ? "rutina" : "rutinas"}</small></span>
              <ChevronRight size={18} aria-hidden /></summary>
            <div className="routine-member-cards">{user.routines.map((routine) =>
              <div className="routine-tile-wrap" key={routine.id}>
                <button className={`routine-tile training-tone-${routineTone(routine, data.exercises)}`} type="button"
                  onClick={() => {
                    const activeRoutineId = activeRoutineIds[user.id];
                    if (activeRoutineId === routine.id) setRecordingRoutine(routine);
                    else if (activeRoutineId) setWorkoutConflict({ activeRoutineId, requested: routine });
                    else start({ routine });
                  }}>
                  {activeRoutineIds[user.id] === routine.id && <span className="routine-live-dot" aria-label="Entrenamiento activo" title="Entrenamiento activo" />}
                  <RoutineIconDisplay icon={routine.icon} /><strong>{routine.routineName}</strong><small>{routine.exercises.length} ejercicios</small>
                </button>
                <button className="button button-quiet routine-tile-edit" type="button" aria-label={`Editar ${routine.routineName}`}
                  onClick={() => start({ routine })}><Pencil size={16} aria-hidden /></button>
              </div>)}</div>
          </details>)}
        </div><div className="routine-pagination"><button className="button button-secondary" type="button" disabled={assignedCurrentPage <= 1} onClick={() => setAssignedPage((page) => page - 1)}>Anterior</button><span>Página {assignedCurrentPage} de {assignedPageCount}</span><button className="button button-secondary" type="button" disabled={assignedCurrentPage >= assignedPageCount} onClick={() => setAssignedPage((page) => page + 1)}>Siguiente</button></div></> : <p className="muted">Todavía no hay rutinas asignadas.</p>}
    </section>
    <section className="admin-panel editor module-accent-routines routine-suggestions-panel">
      <div className="desk-heading"><h2>Rutinas sugeridas</h2>
        <NeumorphButton type="button" intent="default" className="suggestions-toggle" aria-expanded={suggestionsOpen}
          onClick={() => setSuggestionsOpen((open) => !open)}>{suggestionsOpen ? "Ocultar" : "Ver"}
          </NeumorphButton>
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
      cancelled={() => { cancelledJustNow.current = true; setOnlineTraining(null); setContinueTrainingId(""); }}
      close={() => {
        openTraining("");
        if (cancelledJustNow.current) {
          try { if (memberId) sessionStorage.removeItem(continueStorageKey(memberId)); } catch { /* Optional storage. */ }
          cancelledJustNow.current = false;
          return;
        }
        if (memberId) try {
          if (savedJustNow.current) { sessionStorage.removeItem(continueStorageKey(memberId)); setContinueTrainingId(""); savedJustNow.current = false; }
          else { sessionStorage.setItem(continueStorageKey(memberId), activeRoutine.id); setContinueTrainingId(activeRoutine.id); }
        } catch { /* Session continuity is optional when storage is unavailable. */ }
      }} saved={() => { savedJustNow.current = true; setOnlineTraining(null); setContinueTrainingId(""); setWorkoutRevision((value) => value + 1); }} />}
    {workoutConflict && <div className="live-session-confirmation" role="dialog" aria-modal="true" aria-labelledby="live-session-title"><div className="live-session-confirmation-card">
      <span className="live-session-confirmation-icon" aria-hidden>!</span><h2 id="live-session-title">Sesión activa en curso</h2>
      <p>Ya tenés un registro de entrenamiento abierto. Debés reanudarlo o cancelarlo antes de comenzar otra rutina.</p>
      <div className="dialog-actions">
        <button className="button button-primary" type="button" onClick={async () => {
          try { await api("canvas-start", { uid: workoutConflict.requested.userId, routineId: workoutConflict.requested.id, forceReplace: true }); setWorkoutConflict(undefined); setRecordingRoutine(workoutConflict.requested); }
          catch (reason) { setError(errorMessage(reason)); }
        }}>Cerrar actual e iniciar esta</button>
        <button className="button button-secondary" type="button" onClick={() => {
          const activeRoutine = data.routines.find(({ id }) => id === workoutConflict.activeRoutineId);
          setWorkoutConflict(undefined); if (activeRoutine) setRecordingRoutine(activeRoutine);
        }}>Ver sesión activa</button>
        <button className="button button-quiet" type="button" onClick={() => setWorkoutConflict(undefined)}>Cancelar</button>
      </div>
    </div></div>}
    {pendingTrainingId && onlineTraining && <DashboardDialog title="Entrenamiento activo" variant="crystal" contentClassName="routine-crystal-modal" close={() => setPendingTrainingId("")}>
      <p>Ya tenÃ©s un registro de entrenamiento abierto. DebÃ©s reanudarlo o cancelarlo antes de comenzar otra rutina.</p>
      <div className="dialog-actions"><button className="button button-primary" type="button" onClick={() => { setPendingTrainingId(""); openTraining(onlineTraining.workout.routineId); }}>Reanudar entrenamiento</button>
        <button className="button button-secondary" type="button" onClick={async () => { try { await api("workout-cancel", { routineId: onlineTraining.workout.routineId }); setOnlineTraining(null); setContinueTrainingId(""); setPendingTrainingId(""); openTraining(pendingTrainingId); } catch (reason) { setError(errorMessage(reason)); } }}>Cancelar y registrar otro</button></div>
    </DashboardDialog>}
    {preview && <RoutinePreview key={preview.id} data={data} api={api} suggestion={preview}
      options={suggestions?.filter(({ title }) => title === preview.title) ?? [preview]} memberId={memberId}
      close={() => setPreview(undefined)} refresh={saved} edit={(target, selected) => start({ suggestion: selected, target })}
      onAssigned={(id) => setHighlightRoutineId(id)} />}
    {memberId && !activeRoutine && !guideOpen && !editing && !preview && <div className="member-training-cta">
      <CosmicButton as="button" type="button" className="member-cosmic-cta" onClick={() => {
        if (!trainingPreferences) { setGuideStep(1); setGuideOpen(true); }
        else beginRecommendedTraining();
      }}>
        {onlineTraining || data.routines.some(({ id }) => id === continueTrainingId) ? "Continuar entrenamiento" : "Empezar a entrenar"}
      </CosmicButton>
    </div>}
    {guideOpen && <DashboardDialog title="Prepará tu entrenamiento" close={() => setGuideOpen(false)}
      actions={<NeumorphButton type="button" intent="default" className="gym-neumorph-primary" loading={guideBusy} disabled={guideBusy || (guideStep === 2 && !guideBlocks.length)}
        onClick={() => void completeGuide()}>{guideStep === 1 ? "Continuar" : guideStep === 2 ? "Asignar rutinas" : "Asignar al perfil"}</NeumorphButton>}>
      <div className="training-guide">
        {guideError && <Notice>{guideError}</Notice>}
        {guideStep === 1 && <ChoicePoll.Root value={guideLevel} onValueChange={(value) => setGuideLevel(String(value) as RoutineLevel)}>
          <ChoicePoll.Header><ChoicePoll.Title>Nivel de entrenamiento</ChoicePoll.Title><ChoicePoll.Description>Elegí el nivel que mejor te represente.</ChoicePoll.Description></ChoicePoll.Header>
          <ChoicePoll.Options className="training-guide-options">
            {routineLevels.map((level) => <ChoicePoll.Option key={level} value={level}>
              <ChoicePoll.Indicator /><ChoicePoll.Label>{level}</ChoicePoll.Label>
            </ChoicePoll.Option>)}
          </ChoicePoll.Options>
        </ChoicePoll.Root>}
        {guideStep === 2 && <ChoicePoll.Root value={guideBlocks} multiple onValueChange={(value) => setGuideBlocks((Array.isArray(value) ? value : [value]) as TrainingBlock[])}>
          <ChoicePoll.Header><ChoicePoll.Title>¿Qué bloques querés trabajar?</ChoicePoll.Title><ChoicePoll.Description>Podés elegir más de uno.</ChoicePoll.Description></ChoicePoll.Header>
          <ChoicePoll.Options className="training-guide-options">
            {trainingBlocks.map((block) => <ChoicePoll.Option key={block} value={block}>
              <ChoicePoll.Indicator /><ChoicePoll.Label>{block}</ChoicePoll.Label>
            </ChoicePoll.Option>)}
          </ChoicePoll.Options>
        </ChoicePoll.Root>}
        {guideStep === 3 && <div className="routine-suggestion-modal-list">{suggestions?.filter((item) => item.level === guideLevel).map((item) =>
          <button className="routine-tile" type="button" key={item.id} onClick={() => { setGuideOpen(false); setPreview(item); }}>
            <RoutineIconDisplay icon={item.icon} /><strong>{item.title}</strong><small>{item.exercises.length} ejercicios</small>
          </button>)}{!suggestions && <Loading />}</div>}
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

function RoutinePreview({ data, api, suggestion, options, memberId, close, refresh, edit, onAssigned }: {
  data: RoutineData; api: typeof request; suggestion: RoutineSuggestion; options: RoutineSuggestion[]; memberId?: string;
  close: () => void; refresh: () => Promise<void>; edit: (target: string, selected: RoutineSuggestion) => void; onAssigned: (id: string) => void;
}) {
  const [target, setTarget] = useState(memberId ?? "");
  const [selectedId, setSelectedId] = useState(suggestion.id);
  const selectedSuggestion = options.find(({ id }) => id === selectedId) ?? suggestion;
  const [exerciseDetail, setExerciseDetail] = useState<{ exercise: CatalogExercise; variantId: string }>();
  const { save, busy, message } = useEditor(api, memberId ? "member-routine" : "routine", refresh, (id) => { onAssigned(id); });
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
