"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { CatalogExercise } from "@/lib/models";
import type { StaffRole } from "@/lib/access";
import { ExerciseMediaPicker } from "./exercise-media-picker";
import { ExerciseMediaImage } from "./exercise-media-image";
import { ExerciseSearch } from "./routine-editor";
import { Notice } from "./shared";

type DraftVariant = { variantId?: string; variantName: string; implement: string; technique?: string; mediaReferenceId?: string; iconUrl?: string | null; mediaType?: "gif" | "image"; previewUrl?: string | null; mediaKind?: "gif" | "image" };

function blank(): CatalogExercise {
  return { id: "", scope: "gym", name: "", muscleGroup: "", techniqueRecommendation: "", variants: [{ variantId: crypto.randomUUID(), variantName: "", implement: "", technique: "" }] };
}

export function ExerciseGeneralEditor({ api, exercises, role, refresh, back }: {
  api: typeof request; exercises: CatalogExercise[]; role: StaffRole; refresh: () => Promise<void>; back: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CatalogExercise>();
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const matches = useMemo(() => exercises.filter((exercise) => {
    const term = query.trim().toLocaleLowerCase("es");
    return !term || [exercise.name, exercise.muscleGroup, ...(exercise.categories ?? [])].join(" ").toLocaleLowerCase("es").includes(term);
  }), [exercises, query]);
  const pageCount = Math.max(1, Math.ceil(matches.length / 10));
  const currentPage = Math.min(page, pageCount);
  const pageItems = matches.slice((currentPage - 1) * 10, currentPage * 10);

  if (selected || creating) return <ExerciseGeneralForm api={api} role={role} exercise={selected} refresh={refresh}
    onBack={() => { setSelected(undefined); setCreating(false); }} onSaved={async () => { await refresh(); setRevision((value) => value + 1); }} />;

  return <section className="exercise-general-editor admin-panel editor" data-ui="exercise-general-crystal" key={revision}>
    <div className="desk-heading"><div><button className="button button-secondary" type="button" onClick={back}><ArrowLeft size={17} /> Volver al catálogo</button><h2>Editor general de ejercicios</h2></div>
      <button className="button button-primary" type="button" onClick={() => setCreating(true)}><Plus size={18} /> Nuevo ejercicio</button></div>
    <div className="exercise-general-picker">
      <ExerciseSearch query={query} count={matches.length} onChange={(value) => { setQuery(value); setPage(1); }} />
      {pageItems.length ? <ul className="exercise-general-results">{pageItems.map((exercise) => <li key={`${exercise.scope}-${exercise.id}`}>
        <button type="button" className="exercise-catalog-row" onClick={() => setSelected(exercise)}>
          <ExerciseMediaImage referenceId={exercise.variants[0]?.mediaReferenceId ?? exercise.mediaReferenceId} src={exercise.variants[0]?.iconUrl ?? exercise.iconUrl} alt="" />
          <span><strong>{exercise.name}</strong><small>{exercise.muscleGroup} · {exercise.scope === "global" ? "Catálogo general" : "Este gimnasio"}</small></span>
        </button>
      </li>)}</ul> : <p className="muted">No hay ejercicios que coincidan.</p>}
      {matches.length > 0 && <nav className="exercise-general-pagination" aria-label="Paginación de ejercicios">
        <button className="button button-secondary" type="button" aria-label="Página anterior" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} aria-hidden /></button>
        <span>Página {currentPage} de {pageCount}</span>
        <button className="button button-secondary" type="button" aria-label="Página siguiente" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} aria-hidden /></button>
      </nav>}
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
  const [activeVariantId, setActiveVariantId] = useState(exercise?.variants[0]?.variantId ?? "");
  const target = draft;
  const activeVariantIndex = Math.max(0, draft.variants.findIndex(({ variantId }) => variantId === activeVariantId));
  const activeVariant = draft.variants[activeVariantIndex];

  function update(patch: Partial<CatalogExercise>) { setDraft((value) => ({ ...value, ...patch })); }
  function updateVariant(index: number, patch: Partial<DraftVariant>) {
    setDraft((value) => ({ ...value, variants: value.variants.map((item, position) => position === index ? { ...item, ...patch } : item) }));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage(undefined);
    try {
      const result = await api<{ id: string; updatedAt?: number; version?: number; exercise?: CatalogExercise }>("exercise", {
        id: draft.id || undefined, scope, name: draft.name.trim(), muscleGroup: draft.muscleGroup.trim(),
        techniqueRecommendation: draft.techniqueRecommendation.trim(), videoUrl: draft.videoUrl?.trim() || null,
        categories: (draft.categories ?? []).map((item) => item.trim()).filter(Boolean),
        variants: draft.variants.map(({ variantId, variantName, implement, technique, mediaReferenceId, iconUrl, mediaType }) => ({ variantId, variantName: variantName.trim(), ...((implement ?? "").trim() ? { implement: (implement ?? "").trim() } : {}), ...((technique ?? "").trim() ? { technique: (technique ?? "").trim() } : {}), ...(mediaReferenceId ? { mediaReferenceId } : {}), ...(iconUrl ? { iconUrl } : {}), ...(mediaType ? { mediaType } : {}) })),
      });
      setSavedId(result.id); setDraft(result.exercise ?? ((value: CatalogExercise) => ({ ...value, id: result.id, scope, updatedAt: result.updatedAt, version: result.version })) as never);
      await onSaved(); setMessage({ error: false, text: "Cambios guardados." });
    } catch (error) { setMessage({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }
  return <section className="exercise-general-editor admin-panel editor" data-ui="exercise-general-crystal">
    <div className="desk-heading"><div><button className="button button-secondary" type="button" onClick={onBack}><ArrowLeft size={17} /> Volver al editor</button><h2>{exercise ? `Editar: ${exercise.name}` : "Nuevo ejercicio"}</h2></div></div>
    <form className="exercise-general-form" onSubmit={save}>
      {role === "dev" && <label>Guardar cambios en<select value={scope} onChange={(event) => setScope(event.target.value as "gym" | "global")}><option value="gym">Este gimnasio</option><option value="global">Catálogo general</option></select></label>}
      <div className="exercise-general-grid">
        <label>Nombre<input required maxLength={100} value={draft.name} onChange={(event) => update({ name: event.target.value })} /></label>
        <label>Grupo muscular<input required maxLength={100} value={draft.muscleGroup} onChange={(event) => update({ muscleGroup: event.target.value })} /></label>
        <label>Categorías<input maxLength={300} value={(draft.categories ?? []).join(", ")} onChange={(event) => update({ categories: event.target.value.split(",") })} placeholder="Fuerza, tren superior" /></label>
        <label>Enlace de video<input type="url" maxLength={2048} value={draft.videoUrl ?? ""} onChange={(event) => update({ videoUrl: event.target.value })} placeholder="https://" /></label>
      </div>
      <label>Recomendación técnica general<textarea rows={4} maxLength={2000} value={draft.techniqueRecommendation} onChange={(event) => update({ techniqueRecommendation: event.target.value })} /></label>
      <fieldset className="exercise-general-variants"><legend>Variantes</legend>
        <div className="exercise-variant-pills">
          {draft.variants.map((variant, index) => <button className={`button ${index === activeVariantIndex ? "button-primary" : "button-secondary"}`} type="button" key={variant.variantId ?? index} onClick={() => setActiveVariantId(variant.variantId ?? "")}>{variant.variantName || `Variante ${index + 1}`}</button>)}
          <button className="button button-secondary" type="button" disabled={draft.variants.length >= 20} onClick={() => { const variantId = crypto.randomUUID(); setDraft((value) => ({ ...value, variants: [...value.variants, { variantId, variantName: "", implement: "", technique: "" }] })); setActiveVariantId(variantId); }}><Plus size={16} /> Agregar variante</button>
        </div>
        {activeVariant && <div className="exercise-general-variant-card">
          <div className="exercise-general-variant-grid">
            <label>Nombre de variante<input required maxLength={100} value={activeVariant.variantName} onChange={(event) => updateVariant(activeVariantIndex, { variantName: event.target.value })} /></label>
            <label>Implemento<input maxLength={100} value={activeVariant.implement ?? ""} onChange={(event) => updateVariant(activeVariantIndex, { implement: event.target.value })} placeholder="Opcional" /></label>
          </div>
          {activeVariant && <>{(activeVariant.previewUrl || activeVariant.iconUrl || activeVariant.mediaReferenceId) && <ExerciseMediaImage className="exercise-general-variant-media" referenceId={activeVariant.mediaReferenceId} src={activeVariant.previewUrl ?? activeVariant.iconUrl} alt={`Vista previa de ${activeVariant.variantName || "la variante"}`} />}
          <ExerciseMediaPicker key={activeVariant.variantId} exercise={target} initialVariantId={activeVariant.variantId} api={api} refresh={refresh} scope={scope} draftMode
            onMediaAssigned={(assignment) => updateVariant(activeVariantIndex, { mediaReferenceId: assignment.referenceId, previewUrl: assignment.previewUrl ?? null, mediaKind: assignment.mediaKind, iconUrl: assignment.previewUrl ?? null, mediaType: assignment.mediaKind })} /></>}
          <label>Recomendación técnica de esta variante (opcional)<textarea rows={3} maxLength={2000} value={activeVariant.technique ?? ""} onChange={(event) => updateVariant(activeVariantIndex, { technique: event.target.value })} placeholder="Si queda vacío, se usa la recomendación general." /></label>
          {draft.variants.length > 1 && <button className="button button-quiet exercise-remove-variant" type="button" onClick={() => { const next = draft.variants.filter((_, position) => position !== activeVariantIndex); setDraft((value) => ({ ...value, variants: next })); setActiveVariantId(next[Math.max(0, activeVariantIndex - 1)]?.variantId ?? ""); }}><Trash2 size={16} /> Quitar variante</button>}
        </div>}
      </fieldset>
      {message && <Notice kind={message.error ? "error" : "success"}>{message.text}</Notice>}
      <div className="staff-key-actions"><button className="button button-primary" disabled={busy}>{busy ? "Guardando" : "Guardar cambios"}</button><button className="button button-secondary" type="button" onClick={onBack}>Cancelar</button></div>
    </form>
  </section>;
}
