"use client";

import { Check, Image as ImageIcon, Pencil, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { CatalogExercise, ExerciseMediaReference } from "@/lib/models";
import { DashboardDialog } from "./dashboard-fields";
import { ExerciseMediaImage } from "./exercise-media-image";
import { Notice } from "./shared";

const collator = new Intl.Collator("es", { sensitivity: "base" });
const aliases: [string[], string[]][] = [
  [["pecho", "pectoral"], ["chest", "pector"]], [["espalda"], ["back", "lat"]],
  [["hombro", "deltoide"], ["shoulder", "deltoid"]], [["bíceps", "biceps"], ["tríceps", "triceps"]],
  [["cuádriceps", "cuadriceps"], ["quads", "quadriceps"]], [["glúteos"], ["glutes"]],
  [["isquiotibiales"], ["hamstring"]], [["gemelos"], ["calves", "calf"]], [["core", "abdomen"], ["abs", "abdominal"]],
  [["press de banca", "banca"], ["bench press", "bench"]], [["sentadilla"], ["squat"]],
  [["peso muerto"], ["deadlift"]], [["dominadas", "dominada"], ["pull up", "pull-up", "chin up"]],
  [["remo"], ["row"]], [["jalón", "jalon"], ["lat pulldown", "pulldown"]],
  [["press militar"], ["shoulder press", "overhead press"]], [["aperturas", "apertura"], ["chest fly", "pec fly"]],
  [["barra olímpica", "barra"], ["barbell"]], [["mancuerna", "mancuernas"], ["dumbbell"]],
  [["polea"], ["cable"]], [["máquina", "maquina"], ["machine"]],
  [["peso corporal"], ["bodyweight"]], [["inclinado", "inclinada"], ["incline"]],
  [["declinado", "declinada"], ["decline"]], [["agarre cerrado"], ["close grip"]],
];

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
}

function expand(value: string) {
  const term = normalize(value.trim());
  return [term, ...aliases.flatMap(([source, translated]) =>
    source.some((word) => term.includes(normalize(word))) ? translated.map(normalize) : [])].filter(Boolean);
}

function referenceText(item: ExerciseMediaReference) {
  return normalize([item.name, item.muscleGroup, item.mediaType === "gif" ? "gif animado video" : "imagen fija",
    ...item.categories,
    ...item.variants.flatMap(({ variantName, implement, primaryMuscle, secondaryMuscles, categories }) =>
      [variantName, implement, primaryMuscle, ...(secondaryMuscles ?? []), ...(categories ?? [])])]
    .filter(Boolean).join(" "));
}

function relevance(text: string, exercise: CatalogExercise, variantId: string) {
  const variant = exercise.variants.find(({ variantId: id }) => id === variantId);
  const target = [exercise.name, variant?.variantName, variant?.implement, variant?.primaryMuscle ?? exercise.muscleGroup]
    .filter(Boolean).join(" ");
  return expand(target).reduce((score, phrase) => score + (text.includes(phrase) ? (phrase.includes(" ") ? 8 : 2) : 0), 0);
}

function Thumbnail({ id, src, alt, className = "" }: { id?: string; src?: string | null; alt: string; className?: string }) {
  return <ExerciseMediaImage referenceId={id} src={src} alt={alt} className={className} />;
}

export function ExerciseMediaPicker({ exercise, initialVariantId, api, refresh, scope = "global", draftMode = false, onMediaAssigned }: {
  exercise: CatalogExercise; initialVariantId?: string; api: typeof request; refresh: () => Promise<void>;
  scope?: "gym" | "global"; draftMode?: boolean;
  onMediaAssigned?: (assignment: { variantId: string; referenceId: string; previewUrl?: string | null; mediaKind: "gif" | "image" }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [references, setReferences] = useState<ExerciseMediaReference[]>();
  const [loadingReferences, setLoadingReferences] = useState(false);
  const [query, setQuery] = useState("");
  const [mediaTab, setMediaTab] = useState<"image" | "gif">("image");
  const [variantId, setVariantId] = useState(initialVariantId ?? exercise.variants[0]?.variantId ?? "");
  const [selectedId, setSelectedId] = useState("");
  const [assignedImages, setAssignedImages] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const changed = useRef(false);
  const variant = exercise.variants.find(({ variantId: id }) => id === variantId) ?? exercise.variants[0];
  const currentUrl = assignedImages[variantId] ? undefined : variant?.iconUrl ?? exercise.iconUrl;
  const currentReference = assignedImages[variantId] ?? variant?.mediaReferenceId ?? exercise.mediaReferenceId;
  const hasCurrent = Boolean(currentReference || currentUrl);
  const currentIsGif = variant?.mediaType === "gif" || currentReference?.endsWith("-gif");
  const variantOptions = exercise.variants.map((item) => ({ value: item.variantId,
    label: `${assignedImages[item.variantId] || item.mediaReferenceId || item.iconUrl ? "✓ " : ""}${item.variantName}${item.implement ? ` · ${item.implement}` : ""}` }));

  const indexed = useMemo(() => (references ?? []).map((item) => ({ item, text: referenceText(item) })), [references]);
  const options = useMemo(() => {
    const terms = expand(query);
    return indexed.filter(({ text }) => !query.trim() || terms.some((term) => text.includes(term)))
      .map((entry) => ({ ...entry, score: relevance(entry.text, exercise, variantId) }))
      .sort((a, b) => b.score - a.score || collator.compare(a.item.name, b.item.name));
  }, [exercise, indexed, query, variantId]);
  const tabOptions = useMemo(() => options.filter(({ item }) => item.mediaType === mediaTab), [mediaTab, options]);
  const pageCount = Math.max(1, Math.ceil(tabOptions.length / 24));
  const currentPage = Math.min(page, pageCount);
  const pageItems = tabOptions.slice((currentPage - 1) * 24, currentPage * 24);
  const selected = references?.find(({ id }) => id === selectedId);

  async function openPicker() {
    setQuery(""); setMediaTab("image"); setSelectedId(""); setPage(1); setError(""); setOpen(true);
    if (references || loadingReferences) return;
    setLoadingReferences(true);
    try { setReferences(await api<ExerciseMediaReference[]>("exercise-media-catalog")); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoadingReferences(false); }
  }

  function closePicker() {
    setOpen(false);
    if (changed.current) {
      changed.current = false;
      void refresh().catch(() => setNotice("Las imágenes se guardaron. Recargá el panel para actualizar la ficha."));
    }
  }

  async function save() {
    if (!selected || !variant || busy) return;
    setBusy(true);
    setError("");
    try {
      if (draftMode) onMediaAssigned?.({ variantId: variant.variantId, referenceId: selected.id, previewUrl: selected.iconUrl ?? null, mediaKind: selected.mediaType ?? (selected.iconUrl?.toLowerCase().includes(".gif") ? "gif" : "image") });
      else await api("exercise-media-reference", { id: exercise.id, variantId: variant.variantId, referenceId: selected.id, scope });
      setNotice(`Imagen asignada a ${variant.variantName}.`);
      setAssignedImages((previous) => ({ ...previous, [variant.variantId]: selected.id }));
      changed.current = true;
      setSelectedId("");
      if (draftMode) setOpen(false);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return <section className="exercise-media-picker">
    <div className="exercise-media-current">
      {currentUrl
        ? <Thumbnail id={currentReference} src={currentUrl} alt={`Vista previa de ${variant?.variantName ?? exercise.name}`} />
        : currentReference ? <Thumbnail id={currentReference} alt={`Vista previa de ${variant?.variantName ?? exercise.name}`} />
        : <span className="exercise-media-unavailable"><ImageIcon size={22} aria-hidden /></span>}
      <div><strong>{variant?.variantName ?? "Sin variantes"}</strong>
        <small>{currentIsGif ? "GIF animado · " : ""}{variant?.implement ?? exercise.muscleGroup} · {hasCurrent ? "Vista previa asignada" : "Sin imagen para esta variante"}</small></div>
      <button className="button button-secondary exercise-media-edit-button" type="button" aria-label={hasCurrent ? "Cambiar imagen" : "Elegir imagen"}
        title={hasCurrent ? "Cambiar imagen" : "Elegir imagen"} disabled={!variant} onClick={() => void openPicker()}>
        <Pencil size={17} aria-hidden />
      </button>
    </div>
    {notice && <Notice kind="success">{notice}</Notice>}
    {open && <DashboardDialog title={`Imagen · ${exercise.name}`} close={closePicker} variant="crystal" contentClassName="media-picker-crystal">
      <div className="exercise-media-dialog">
        {exercise.variants.length > 1 && <div className="exercise-media-variant-pills" aria-label="Aplicar vista previa a">
          <span>Aplicar vista previa a</span>{exercise.variants.map((item) => <button className={item.variantId === variantId ? "is-active" : ""} type="button" key={item.variantId}
            onClick={() => { setVariantId(item.variantId); setSelectedId(""); setPage(1); }}>{item.variantName}{item.implement ? ` · ${item.implement}` : ""}</button>)}
        </div>}
        <label className="exercise-media-search"><Search size={18} aria-hidden />
          <input type="search" autoFocus value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); setSelectedId(""); }}
            placeholder={`Buscar imágenes y GIF para ${variant?.variantName ?? exercise.name}`} aria-label="Buscar imágenes y GIF de referencia" />
        </label>
        <p className="muted exercise-media-hint">La búsqueda se comparte entre las dos pestañas. Resultados sugeridos para {variant?.variantName}{variant?.implement ? ` · ${variant.implement}` : ""}; podés buscar en español o inglés.</p>
        <div className="exercise-media-tabs" role="tablist" aria-label="Tipo de vista previa">
          {(["image", "gif"] as const).map((tab) => <button key={tab} className="button button-secondary" type="button"
            role="tab" aria-selected={mediaTab === tab} onClick={() => { setMediaTab(tab); setPage(1); setSelectedId(""); }}>
            {tab === "image" ? "Imágenes" : "GIF animados"} <span>{options.filter(({ item }) => item.mediaType === tab).length}</span>
          </button>)}
        </div>
        <div className="exercise-media-workspace">
          <section className="exercise-media-results" aria-label={mediaTab === "gif" ? "Resultados GIF" : "Resultados de imágenes"}>
            <p className="muted" role="status">{loadingReferences ? "Cargando referencias…" : `${tabOptions.length} coincidencias · página ${currentPage} de ${pageCount}`}</p>
            {loadingReferences ? <div className="exercise-media-loading" aria-hidden /> : tabOptions.length ? <>
              <div className="exercise-media-grid">
                {pageItems.map(({ item }) => <button key={item.id} className="exercise-media-option" type="button"
                  aria-pressed={selectedId === item.id} onClick={() => setSelectedId(item.id)}>
                  <Thumbnail id={item.id} src={item.iconUrl} alt="" />
                  <span><strong>{item.name}</strong><small>{item.mediaType === "gif" ? "GIF animado · " : "Imagen · "}{item.muscleGroup} · {item.variants[0]?.implement ?? item.variants[0]?.variantName}</small></span>
                  {selectedId === item.id && <Check size={18} aria-label="Seleccionada" />}
                </button>)}
              </div>
              {pageCount > 1 && <nav className="exercise-media-pagination" aria-label="Páginas de referencias">
                <button className="button button-secondary" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Anterior</button>
                <span>Página {currentPage} de {pageCount}</span>
                <button className="button button-secondary" type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Siguiente</button>
              </nav>}
            </> : <p className="empty">No hay referencias que coincidan con la búsqueda.</p>}
          </section>
          <aside className="exercise-media-preview" aria-label="Vista previa seleccionada">
            {selected ? <>
              <Thumbnail id={selected.id} src={selected.iconUrl} alt={`Vista previa de ${selected.name}`} />
              <strong>{selected.name}</strong>
              <small>{selected.mediaType === "gif" ? "GIF · se reproduce automáticamente" : "Imagen fija"} · {selected.muscleGroup} · {selected.variants[0]?.implement ?? selected.variants[0]?.variantName}</small>
            </> : <div className="exercise-media-preview-empty">
              <ImageIcon size={32} aria-hidden /><strong>Elegí una imagen</strong><span>Podés asignar una distinta a cada variante.</span>
            </div>}
          </aside>
        </div>
        {error && <Notice>{error}</Notice>}
        {notice && <Notice kind="success">{notice} Podés seguir con otra variante o cerrar.</Notice>}
        <div className="exercise-media-actions">
          <span className="muted">{selected ? `Para ${variant?.variantName}: ${selected.name}` : `Variante: ${variant?.variantName ?? "—"}`}</span>
          <button className="button button-primary" type="button" disabled={!selected || busy || loadingReferences} onClick={() => void save()}>
            {busy ? "Guardando…" : "Asignar a esta variante"}
          </button>
          <button className="button button-secondary" type="button" disabled={busy} onClick={closePicker}>Cerrar</button>
        </div>
      </div>
    </DashboardDialog>}
  </section>;
}
