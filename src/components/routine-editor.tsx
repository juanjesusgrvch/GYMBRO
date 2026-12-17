"use client";

import { ChevronDown, ChevronUp, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import { searchExercises } from "@/lib/exercise-search";
import type { AdminData, CatalogExercise, Routine, RoutinePreference, RoutineSuggestion } from "@/lib/models";
import { defaultRest, normalizeRoutineLabel, routineIcons } from "@/lib/routine-options";
import { ChoiceInput, RoutineMemberPicker } from "./routine-pickers";
import { RoutineIconPicker } from "./routine-icons";
import { HaloTabs, HaloTabsIndicator, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";
import { Notice } from "./shared";
import { ExerciseMediaImage } from "./exercise-media-image";

export function useEditor(api: typeof request, action: string, refresh: () => Promise<void>, onSaved: (id: string) => void) {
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

export function EditorStatus({ busy, message }: { busy: boolean; message?: { error: boolean; text: string } }) {
  return <>
    {message && <Notice kind={message.error ? "error" : "success"}>{message.text}</Notice>}
    <button className="button button-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar cambios"}</button>
  </>;
}

export function ExerciseSearch({ query, onChange, count }: { query: string; onChange: (value: string) => void; count: number }) {
  return <div className="exercise-search">
    <label>Biblioteca de ejercicios
      <input type="search" value={query} onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
        placeholder="Pecho, pliometría, remo con mancuerna…" />
    </label>
    <p className="muted" role="status">{query.trim() && (count ? `${count} ejercicios encontrados` : "No hay ejercicios que coincidan.")}</p>
  </div>;
}

type DraftLine = {
  key: number;
  exerciseId: string;
  variantName: string;
  implement: string;
  targetSets: number;
  rest: number | "";
  goal: string;
  snapshot?: CatalogExercise;
};

const emptyLine = (key: number): DraftLine => ({
  key, exerciseId: "", variantName: "", implement: "", targetSets: 3, rest: "", goal: "",
});

export function RoutineEditor({ data, routine, suggestion, initialUserId, refresh, onSaved, onCancel, api, memberId }: {
  data: Pick<AdminData, "exercises" | "users">; routine?: Routine; suggestion?: RoutineSuggestion; initialUserId?: string;
  refresh: () => Promise<void>; onSaved: (id: string) => void; onDeleted?: () => void; onCancel?: () => void; api: typeof request; memberId?: string;
}) {
  const { save, busy, message } = useEditor(api, memberId ? "member-routine" : "routine", refresh, onSaved);
  const [target, setTarget] = useState(routine?.userId ?? memberId ?? initialUserId ?? "");
  const [icon, setIcon] = useState(routine?.icon ?? suggestion?.icon ?? routineIcons[0]);
  const [error, setError] = useState("");
  const [preferred, setPreferred] = useState<RoutinePreference[]>([]);
  const [expandedLine, setExpandedLine] = useState<number | null>(routine ? null : 0);
  const [deleting, setDeleting] = useState(false);
  const [items, setItems] = useState<DraftLine[]>(() => {
    if (routine) return routine.exercises.map((item, key) => {
      const exercise = data.exercises.find(({ id }) => id === item.baseExerciseId) ?? item.exerciseSnapshot;
      const option = exercise?.variants.find(({ variantId }) => variantId === item.defaultVariantId);
      return { key, exerciseId: item.baseExerciseId, snapshot: item.exerciseSnapshot,
        variantName: option?.variantName ?? "", implement: option?.implement ?? "", targetSets: item.targetSets,
        rest: item.restSeconds ?? defaultRest(exercise?.name ?? item.nameSnapshot, exercise?.categories), goal: item.setGoal ?? "" };
    });
    if (suggestion) return suggestion.exercises.map((item, key) => ({
      key, exerciseId: item.baseExerciseId, ...item.combination, targetSets: item.targetSets, rest: item.restSeconds ?? 0, goal: item.setGoal ?? "",
    }));
    return [emptyLine(0)];
  });
  const nextKey = useRef(items.length);

  useEffect(() => {
    setPreferred([]);
    if (!target) return;
    let current = true;
    const action = memberId ? "routine-preferences" : "routine-member-preferences";
    void api<RoutinePreference[]>(action, memberId ? {} : { uid: target }).then((result) => {
      if (current) setPreferred(result);
    }).catch(() => { /* The routine can still be edited without suggestions from history. */ });
    return () => { current = false; };
  }, [api, memberId, target]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) { setError("Seleccioná un socio de la lista o buscalo por PIN."); return; }
    if (items.some((item) => !item.exerciseId || !item.variantName.trim() || item.rest === "")) {
      setError("Seleccioná cada ejercicio del catálogo y completá su variante y descanso.");
      return;
    }
    setError("");
    const form = new FormData(event.currentTarget);
    void save({
      id: routine?.id, userId: target, routineName: form.get("name"), icon,
      exercises: items.map((item) => ({
        baseExerciseId: item.exerciseId, combination: { variantName: item.variantName, implement: item.implement },
        targetSets: item.targetSets, restSeconds: item.rest, setGoal: item.goal.trim() || undefined,
      })),
    });
  }

  function update(key: number, fields: Partial<DraftLine>) {
    setItems((previous) => previous.map((item) => item.key === key ? { ...item, ...fields } : item));
  }

  function move(key: number, direction: -1 | 1) {
    setItems((previous) => {
      const from = previous.findIndex((item) => item.key === key);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= previous.length) return previous;
      const next = [...previous];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  }

  return <form className="editor routine-editor-form" onSubmit={submit}>
    <div className="routine-editor-top-fields">
      <div className="routine-editor-icon-slot"><RoutineIconPicker value={icon} onChange={setIcon} disabled={busy} /></div>
      <label className="routine-name-field">Nombre de la rutina<input name="name" required maxLength={100}
        defaultValue={routine?.routineName ?? (suggestion && `${suggestion.title} · ${suggestion.level}`)} /></label>
    </div>
    {!memberId && <div className="routine-editor-member-field"><RoutineMemberPicker users={data.users} value={target} onChange={setTarget} api={api} disabled={Boolean(routine)} /></div>}
    <fieldset className="repeat-fields" disabled={busy}><legend>Ejercicios de la rutina</legend>
      {items.map((item, index) => {
        const exercise = data.exercises.find(({ id }) => id === item.exerciseId) ?? item.snapshot;
        const selectedVariant = exercise?.variants.find((variant) =>
          normalizeRoutineLabel(variant.variantName) === normalizeRoutineLabel(item.variantName)
          && normalizeRoutineLabel(variant.implement ?? "") === normalizeRoutineLabel(item.implement));
        const compact = Boolean(routine) && expandedLine !== item.key;
        return compact ? <article className="assigned-routine-exercise-summary" key={item.key}>
          <div className="assigned-routine-exercise-identity">{exercise && <ExerciseMediaImage referenceId={selectedVariant?.mediaReferenceId ?? exercise.mediaReferenceId} src={selectedVariant?.iconUrl ?? exercise.iconUrl} alt="" className="assigned-routine-exercise-thumb" />}<span><strong>{exercise?.name ?? "Ejercicio"}</strong><small>{item.variantName}{item.implement ? ` · ${item.implement}` : ""} · {item.targetSets} series</small></span></div>
          <div className="assigned-routine-exercise-actions staff-key-actions">
            <button className="button button-secondary" type="button" aria-label={`Editar ${exercise?.name ?? "ejercicio"}`} onClick={() => setExpandedLine(item.key)}><Pencil size={16} /> Editar</button>
            {items.length > 1 && <button className="button button-quiet" type="button" aria-label={`Quitar ${exercise?.name ?? "ejercicio"}`} onClick={() => setItems(items.filter((other) => other.key !== item.key))}><Trash2 size={16} /> Quitar</button>}
          </div>
        </article> : <div key={item.key} className="assigned-routine-exercise-editing">
          {routine && <div className="desk-heading"><strong>Ejercicio {index + 1}</strong><button type="button" className="button button-quiet" onClick={() => setExpandedLine(null)}>Listo</button></div>}
          <RoutineExerciseLine item={item} index={index} catalog={data.exercises}
            preferred={preferred} update={(fields) => update(item.key, fields)}
            hideTitle={Boolean(routine)}
            moveUp={index > 0 ? () => move(item.key, -1) : undefined} moveDown={index < items.length - 1 ? () => move(item.key, 1) : undefined}
            remove={items.length > 1 ? () => setItems(items.filter((other) => other.key !== item.key)) : undefined} />
        </div>;
      })}
      <button className="button button-secondary" type="button" disabled={items.length >= 30}
        onClick={() => { const next = emptyLine(nextKey.current++); setItems([...items, next]); setExpandedLine(next.key); }}><Plus size={18} /> Agregar ejercicio</button>
    </fieldset>
    {error && <Notice>{error}</Notice>}
    <div className="staff-key-actions">
      <EditorStatus busy={busy} message={message} />
      {onCancel && <button className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>}
      {routine && !memberId && <button className="button button-quiet routine-delete-action" type="button" disabled={busy || deleting}
        onClick={async () => {
          if (!window.confirm(`¿Eliminar la rutina «${routine.routineName}» de este socio?`)) return;
          setDeleting(true); setError("");
          try { await api("routine-delete", { id: routine.id, userId: routine.userId }); await refresh(); onCancel?.(); }
          catch (reason) { setError(errorMessage(reason)); }
          finally { setDeleting(false); }
        }}>{deleting ? "Eliminando…" : "Eliminar rutina asignada"}</button>}
    </div>
  </form>;
}

function RoutineExerciseLine({ item, index, catalog, preferred, update, moveUp, moveDown, remove, hideTitle }: {
  item: DraftLine; index: number; catalog: CatalogExercise[]; preferred: RoutinePreference[];
  hideTitle?: boolean;
  update: (fields: Partial<DraftLine>) => void; moveUp?: () => void; moveDown?: () => void; remove?: () => void;
}) {
  const base = useId();
  const exercise = catalog.find(({ id }) => id === item.exerciseId) ?? item.snapshot;
  const [query, setQuery] = useState(exercise?.name ?? "");
  const result = searchExercises(catalog, query === exercise?.name ? "" : query);
  const ranked = new Map(preferred.map(({ exerciseId }, order) => [exerciseId, order]));
  if (!query || query === exercise?.name) result.sort((a, b) => (ranked.get(a.exercise.id) ?? Infinity) - (ranked.get(b.exercise.id) ?? Infinity));
  const variants = [...new Set(exercise?.variants.map(({ variantName }) => variantName) ?? [])];
  const implementsForVariant = [...new Set(exercise?.variants.filter(({ variantName }) => variantName === item.variantName)
    .map(({ implement }) => implement?.trim() ?? "").filter(Boolean) ?? [])];
  const alreadyKnown = exercise?.variants.some((option) => normalizeRoutineLabel(option.variantName) === normalizeRoutineLabel(item.variantName) &&
    normalizeRoutineLabel(option.implement ?? "") === normalizeRoutineLabel(item.implement));

  function pick(id: string, name: string) {
    const chosen = catalog.find((option) => option.id === id);
    if (!chosen) return;
    const preferredVariant = preferred.find((entry) => entry.exerciseId === id && chosen.variants.some((variant) => variant.variantId === entry.variantId))?.variantId;
    const option = chosen.variants.find((variant) => variant.variantId === preferredVariant) ?? chosen.variants[0];
    setQuery(name);
    update({ exerciseId: id, snapshot: undefined, variantName: option?.variantName ?? "", implement: option?.implement ?? "", rest: defaultRest(name, chosen.categories) });
  }

  function chooseVariant(name: string) {
    const option = exercise?.variants.find((variant) => variant.variantName === name && variant.implement === item.implement)
      ?? exercise?.variants.find((variant) => variant.variantName === name);
    update({ variantName: name, implement: option?.implement ?? "" });
  }

  function adjustGoal(delta: -1 | 1) {
    const match = item.goal.match(/^(\d+)(?:\s*([-?])\s*(\d+))?(\s*.*)$/);
    if (!match) { if (delta > 0) update({ goal: "1" }); return; }
    const first = Math.max(1, Math.min(1000, Number(match[1]) + delta));
    const last = match[3] ? Math.max(first, Math.min(1000, Number(match[3]) + delta)) : undefined;
    update({ goal: String(first) + (last === undefined ? "" : match[2] + " " + last) + match[4] });
  }

  return <div className="routine-editor-item editor">
    {!hideTitle && <div className="routine-editor-title"><strong>Ejercicio {index + 1}</strong><div className="routine-reorder-actions">
      <button className="button button-quiet" type="button" aria-label={"Mover ejercicio " + (index + 1) + " arriba"} disabled={!moveUp} onClick={moveUp}><ChevronUp size={17} /></button>
      <button className="button button-quiet" type="button" aria-label={"Mover ejercicio " + (index + 1) + " abajo"} disabled={!moveDown} onClick={moveDown}><ChevronDown size={17} /></button>
      {remove && <button className="button button-quiet" type="button" aria-label={"Quitar ejercicio " + (index + 1)} onClick={remove}><Trash2 size={16} /></button>}
    </div></div>}
    <ChoiceInput label="Ejercicio" text={query} placeholder="Buscar o reemplazar ejercicio"
      onChange={(text) => { setQuery(text); update({ exerciseId: "", snapshot: undefined }); }}
      options={result.slice(0, 12).map(({ exercise: option }) => ({ id: option.id, name: option.name, detail: option.muscleGroup }))}
      onChoose={({ id, name }) => pick(id, name)} />
    {exercise && (() => {
      const chosen = exercise.variants.find((variant) => variant.variantName === item.variantName && (variant.implement ?? "") === item.implement)
        ?? exercise.variants.find((variant) => variant.variantName === item.variantName);
      const media = chosen?.mediaReferenceId ?? chosen?.iconUrl ?? exercise.mediaReferenceId ?? exercise.iconUrl;
      return media ? <div className="routine-exercise-media-preview"><ExerciseMediaImage referenceId={chosen?.mediaReferenceId ?? exercise.mediaReferenceId}
        src={chosen?.iconUrl ?? exercise.iconUrl} alt={`Demostración de ${exercise.name}`} /></div> : null;
    })()}
    <div className="editor-grid routine-exercise-fields">
      <div className="routine-choice-group"><span className="field-caption">Variante</span>
        <HaloTabs value={item.variantName} onValueChange={(next) => { if (next) chooseVariant(String(next)); }}>
          <HaloTabsList variant="pill" className="routine-choice-pills">
            {variants.map((variant) => <HaloTabsTrigger key={variant} value={variant} disabled={!exercise}>{variant}</HaloTabsTrigger>)}
            <HaloTabsIndicator variant="pill" />
          </HaloTabsList>
        </HaloTabs>
      </div>
      {implementsForVariant.length > 0 && <div className="routine-choice-group"><span className="field-caption">Implemento</span>
        <HaloTabs value={item.implement} onValueChange={(next) => { if (next) update({ implement: String(next) }); }}>
          <HaloTabsList variant="pill" className="routine-choice-pills">
            {implementsForVariant.map((implement) => <HaloTabsTrigger key={implement} value={implement}>{implement}</HaloTabsTrigger>)}
            <HaloTabsIndicator variant="pill" />
          </HaloTabsList>
        </HaloTabs>
      </div>}
      <label>Series<input type="number" min={1} max={20} required value={item.targetSets || ""}
        onChange={(event) => update({ targetSets: Number(event.target.value) })} /></label>
      <label>Descanso (s)<input type="number" min={0} max={900} required value={item.rest}
        onChange={(event) => update({ rest: event.target.value === "" ? "" : Number(event.target.value) })} /></label>
    </div>
    <div className="routine-goal-control"><label htmlFor={base}>Reps o duracion por serie</label><div className="workout-stepper">
      <button className="button button-secondary" type="button" aria-label="Reducir objetivo" onClick={() => adjustGoal(-1)}><Minus size={16} /></button>
      <input id={base} value={item.goal} maxLength={100} placeholder="Ej.: 8-10 o 30 s" onChange={(event) => update({ goal: event.target.value })} />
      <button className="button button-secondary" type="button" aria-label="Aumentar objetivo" onClick={() => adjustGoal(1)}><Plus size={16} /></button>
    </div></div>
    {exercise && item.variantName.trim() && !alreadyKnown && <p className="muted">La combinacion se guardara en el catalogo del gimnasio.</p>}
  </div>;
}
