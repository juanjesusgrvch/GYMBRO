"use client";

import { Plus } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import { searchExercises } from "@/lib/exercise-search";
import type { AdminData, CatalogExercise, Routine, RoutinePreference, RoutineSuggestion } from "@/lib/models";
import { defaultRest, normalizeRoutineLabel, routineIcons } from "@/lib/routine-options";
import { ChoiceInput, RoutineMemberPicker } from "./routine-pickers";
import { RoutineIconPicker } from "./routine-icons";
import { Notice } from "./shared";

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
    <label>Buscar ejercicios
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
  refresh: () => Promise<void>; onSaved: (id: string) => void; onCancel?: () => void; api: typeof request; memberId?: string;
}) {
  const { save, busy, message } = useEditor(api, memberId ? "member-routine" : "routine", refresh, onSaved);
  const [target, setTarget] = useState(routine?.userId ?? memberId ?? initialUserId ?? "");
  const [icon, setIcon] = useState(routine?.icon ?? suggestion?.icon ?? routineIcons[0]);
  const [error, setError] = useState("");
  const [preferred, setPreferred] = useState<RoutinePreference[]>([]);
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

  return <form className="editor" onSubmit={submit}>
    <h2>{routine ? "Editar rutina" : suggestion ? "Personalizar rutina sugerida" : "Nueva rutina"}</h2>
    <div className="editor-grid">
      <label>Nombre de la rutina<input name="name" required maxLength={100}
        defaultValue={routine?.routineName ?? (suggestion && `${suggestion.title} · ${suggestion.level}`)} /></label>
      <RoutineIconPicker value={icon} onChange={setIcon} disabled={busy} />
      {!memberId && <RoutineMemberPicker users={data.users} value={target} onChange={setTarget} api={api} disabled={Boolean(routine)} />}
    </div>
    <fieldset className="repeat-fields" disabled={busy}><legend>Ejercicios de la rutina</legend>
      {items.map((item, index) => <RoutineExerciseLine key={item.key} item={item} index={index} catalog={data.exercises}
        preferred={preferred} update={(fields) => update(item.key, fields)}
        remove={items.length > 1 ? () => setItems(items.filter((other) => other.key !== item.key)) : undefined} />)}
      <button className="button button-secondary" type="button" disabled={items.length >= 30}
        onClick={() => setItems([...items, emptyLine(nextKey.current++)])}><Plus size={18} /> Agregar ejercicio</button>
    </fieldset>
    {error && <Notice>{error}</Notice>}
    <div className="staff-key-actions">
      <EditorStatus busy={busy} message={message} />
      {onCancel && <button className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>}
    </div>
  </form>;
}

function RoutineExerciseLine({ item, index, catalog, preferred, update, remove }: {
  item: DraftLine; index: number; catalog: CatalogExercise[]; preferred: RoutinePreference[]; update: (fields: Partial<DraftLine>) => void; remove?: () => void;
}) {
  const base = useId();
  const exercise = catalog.find(({ id }) => id === item.exerciseId) ?? item.snapshot;
  const [query, setQuery] = useState(exercise?.name ?? "");
  const result = searchExercises(catalog, query === exercise?.name ? "" : query);
  const ranked = new Map(preferred.map(({ exerciseId }, order) => [exerciseId, order]));
  if (!query || query === exercise?.name) {
    result.sort((a, b) => (ranked.get(a.exercise.id) ?? Infinity) - (ranked.get(b.exercise.id) ?? Infinity));
  }
  const variants = [...new Set(exercise?.variants.map(({ variantName }) => variantName))];
  const implementsForExercise = [...new Set(exercise?.variants.map(({ implement }) => implement).filter(Boolean))];
  const alreadyKnown = exercise?.variants.some((option) => normalizeRoutineLabel(option.variantName) === normalizeRoutineLabel(item.variantName) &&
    normalizeRoutineLabel(option.implement ?? "") === normalizeRoutineLabel(item.implement));

  function pick(id: string, name: string) {
    const chosen = catalog.find((option) => option.id === id);
    if (!chosen) return;
    const preferredVariant = preferred.find((entry) => entry.exerciseId === id &&
      chosen.variants.some((variant) => variant.variantId === entry.variantId))?.variantId;
    const option = chosen.variants.find((variant) => variant.variantId === preferredVariant) ?? chosen.variants[0];
    setQuery(name);
    update({ exerciseId: id, snapshot: undefined, variantName: option?.variantName ?? "",
      implement: option?.implement ?? "", rest: defaultRest(name, chosen.categories) });
  }

  return <div className="routine-editor-item editor">
    <ChoiceInput label={`Ejercicio ${index + 1}`} text={query} placeholder="Ejemplo: press con mancuernas"
      onChange={(text) => { setQuery(text); update({ exerciseId: "", snapshot: undefined }); }}
      options={result.slice(0, 12).map(({ exercise: option }) => ({ id: option.id, name: option.name, detail: option.muscleGroup }))}
      onChoose={({ id, name }) => pick(id, name)} />
    <div className="editor-grid">
      <label>Variante<input list={`${base}-variants`} value={item.variantName} disabled={!exercise} required maxLength={100}
        onChange={(event) => update({ variantName: event.target.value })} /></label>
      <datalist id={`${base}-variants`}>{variants.map((variant) => <option key={variant} value={variant} />)}</datalist>
      <label>Implemento<input list={`${base}-implements`} value={item.implement} disabled={!exercise} maxLength={100}
        onChange={(event) => update({ implement: event.target.value })} /></label>
      <datalist id={`${base}-implements`}>{implementsForExercise.map((implement) => <option key={implement} value={implement} />)}</datalist>
      <label>Series<input type="number" min={1} max={20} required value={item.targetSets || ""}
        onChange={(event) => update({ targetSets: Number(event.target.value) })} /></label>
      <label>Descanso (segundos)<input type="number" min={0} max={900} required value={item.rest}
        onChange={(event) => update({ rest: event.target.value === "" ? "" : Number(event.target.value) })} /></label>
    </div>
    <label>Repeticiones o duración por serie<input value={item.goal} maxLength={100} placeholder="Ejemplo: 8–10 o 30 s"
      onChange={(event) => update({ goal: event.target.value })} /></label>
    {exercise && item.variantName.trim() && !alreadyKnown && <p className="muted">La combinación se guardará en el catálogo del gimnasio.</p>}
    {remove && <button className="button button-secondary" type="button" onClick={remove}>Quitar ejercicio</button>}
  </div>;
}
