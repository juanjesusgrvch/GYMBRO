"use client";

import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { CatalogExercise } from "@/lib/models";
import type { StaffRole } from "@/lib/access";
import { ExerciseMediaPicker } from "./exercise-media-picker";
import { ExerciseMediaImage } from "./exercise-media-image";
import { ExerciseSearch } from "./routine-editor";
import { Notice } from "./shared";

type DraftVariant = { variantId?: string; variantName: string; implement: string };

function blank(): CatalogExercise {
  return { id: "", scope: "gym", name: "", muscleGroup: "", techniqueRecommendation: "", variants: [{ variantId: crypto.randomUUID(), variantName: "", implement: "" }] };
}

export function ExerciseGeneralEditor({ api, exercises, role, refresh, back }: {
  api: typeof request; exercises: CatalogExercise[]; role: StaffRole; refresh: () => Promise<void>; back: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CatalogExercise>();
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  const matches = useMemo(() => exercises.filter((exercise) => {
    const term = query.trim().toLocaleLowerCase("es");
    return !term || [exercise.name, exercise.muscleGroup, ...(exercise.categories ?? [])].join(" ").toLocaleLowerCase("es").includes(term);
  }).slice(0, 12), [exercises, query]);

  if (selected || creating) return <ExerciseGeneralForm api={api} role={role} exercise={selected} refresh={refresh}
    onBack={() => { setSelected(undefined); setCreating(false); }} onSaved={async () => { await refresh(); setRevision((value) => value + 1); }} />;

  return <section className="exercise-general-editor admin-panel editor" key={revision}>
    <div className="desk-heading"><div><button className="button button-secondary" type="button" onClick={back}><ArrowLeft size={17} /> Volver al catÃ¡logo</button><h2>Editor general de ejercicios</h2></div>
      <button className="button button-primary" type="button" onClick={() => setCreating(true)}><Plus size={18} /> Nuevo ejercicio</button></div>
    <div className="exercise-general-picker">
      <ExerciseSearch query={query} count={matches.length} onChange={setQuery} />
      {matches.length ? <ul className="exercise-general-results">{matches.map((exercise) => <li key={`${exercise.scope}-${exercise.id}`}>
        <button type="button" className="exercise-catalog-row" onClick={() => setSelected(exercise)}>
          <ExerciseMediaImage referenceId={exercise.variants[0]?.mediaReferenceId ?? exercise.mediaReferenceId} src={exercise.variants[0]?.iconUrl ?? exercise.iconUrl} alt="" />
          <span><strong>{exercise.name}</strong><small>{exercise.muscleGroup} Â· {exercise.scope === "global" ? "CatÃ¡logo general" : "Este gimnasio"}</small></span>
        </button>
      </li>)}</ul> : <p className="muted">No hay ejercicios que coincidan.</p>}
    </div>
  </section>;
}

function ExerciseGeneralForm({ api, role, exercise, refresh, onBack, onSaved }: {
  api: typeof request; role: StaffRole; exercise?: CatalogExercise; refresh: () => Promise<void>; onBack: () => void; onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<CatalogExercise>(() => exercise ? structuredClone(exercise) : blank());
  const [scope, setScope] = useState<"gym" | "global">(role === "dev" && exercise?.scope === "global" ? "global" : "gym");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string }>();
  const [savedId, setSavedId] = useState(exercise?.id);
  const target = savedId ? draft : undefined;

  function update(patch: Partial<CatalogExercise>) { setDraft((value) => ({ ...value, ...patch })); }
  function updateVariant(index: number, patch: Partial<DraftVariant>) {
    setDraft((value) => ({ ...value, variants: value.variants.map((item, position) => position === index ? { ...item, ...patch } : item) }));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage(undefined);
    try {
      const result = await api<{ id: string }>("exercise", {
        id: draft.id || undefined, scope, name: draft.name.trim(), muscleGroup: draft.muscleGroup.trim(),
        techniqueRecommendation: draft.techniqueRecommendation.trim(), videoUrl: draft.videoUrl?.trim() || null,
        categories: (draft.categories ?? []).map((item) => item.trim()).filter(Boolean),
        variants: draft.variants.map(({ variantId, variantName, implement }) => ({ variantId, variantName: variantName.trim(), ...((implement ?? "").trim() ? { implement: (implement ?? "").trim() } : {}) })),
      });
      setSavedId(result.id); setDraft((value) => ({ ...value, id: result.id, scope }));
      await onSaved(); setMessage({ error: false, text: "Cambios guardados." });
    } catch (error) { setMessage({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }
  return <section className="exercise-general-editor admin-panel editor">
    <div className="desk-heading"><div><button className="button button-secondary" type="button" onClick={onBack}><ArrowLeft size={17} /> Volver al editor</button><h2>{exercise ? `Editar: ${exercise.name}` : "Nuevo ejercicio"}</h2></div></div>
    <form className="exercise-general-form" onSubmit={save}>
      {role === "dev" && <label>Guardar cambios en<select value={scope} onChange={(event) => setScope(event.target.value as "gym" | "global")}><option value="gym">Este gimnasio</option><option value="global">CatÃ¡logo general</option></select></label>}
      <div className="exercise-general-grid">
        <label>Nombre<input required maxLength={100} value={draft.name} onChange={(event) => update({ name: event.target.value })} /></label>
        <label>Grupo muscular<input required maxLength={100} value={draft.muscleGroup} onChange={(event) => update({ muscleGroup: event.target.value })} /></label>
        <label>CategorÃ­as<input maxLength={300} value={(draft.categories ?? []).join(", ")} onChange={(event) => update({ categories: event.target.value.split(",") })} placeholder="Fuerza, tren superior" /></label>
        <label>Enlace de video<input type="url" maxLength={2048} value={draft.videoUrl ?? ""} onChange={(event) => update({ videoUrl: event.target.value })} placeholder="https://" /></label>
      </div>
      <label>RecomendaciÃ³n tÃ©cnica<textarea rows={4} maxLength={2000} value={draft.techniqueRecommendation} onChange={(event) => update({ techniqueRecommendation: event.target.value })} /></label>
      <fieldset className="exercise-general-variants"><legend>Variantes</legend>
        {draft.variants.map((variant, index) => <div className="exercise-general-variant" key={variant.variantId ?? index}>
          <label>Nombre<input required maxLength={100} value={variant.variantName} onChange={(event) => updateVariant(index, { variantName: event.target.value })} /></label>
          <label>Implemento<input maxLength={100} value={variant.implement ?? ""} onChange={(event) => updateVariant(index, { implement: event.target.value })} placeholder="Opcional" /></label>
          {draft.variants.length > 1 && <button className="button button-secondary" type="button" onClick={() => setDraft((value) => ({ ...value, variants: value.variants.filter((_, position) => position !== index) }))}><Trash2 size={16} /> Quitar</button>}
        </div>)}
        <button className="button button-secondary" type="button" disabled={draft.variants.length >= 20} onClick={() => setDraft((value) => ({ ...value, variants: [...value.variants, { variantId: crypto.randomUUID(), variantName: "", implement: "" }] }))}><Plus size={16} /> Agregar variante</button>
      </fieldset>
      {target && <ExerciseMediaPicker exercise={target} api={api} refresh={refresh} scope={scope} />}
      {message && <Notice kind={message.error ? "error" : "success"}>{message.text}</Notice>}
      <div className="staff-key-actions"><button className="button button-primary" disabled={busy}>{busy ? "Guardandoâ€¦" : "Guardar cambios"}</button><button className="button button-secondary" type="button" onClick={onBack}>Cancelar</button></div>
    </form>
  </section>;
}
