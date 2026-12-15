"use client";

import { ChevronRight, Dumbbell, Filter, Image as ImageIcon, Star } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { type api as request } from "@/lib/api";
import { searchExercises, variantLabel } from "@/lib/exercise-search";
import type { AdminData, CatalogExercise, ExerciseFavorite, ExerciseVariant, WorkoutRecordRow } from "@/lib/models";
import { CompactDialog, DashboardDialog, localDate } from "./dashboard-fields";
import { ExerciseMediaImage } from "./exercise-media-image";
import { HaloSelectField } from "./ui/halo-select-field";
import { HaloSwitch } from "./ui/halo-switch";
import { ExerciseSearch } from "./routine-editor";
import { ExerciseOptions } from "./exercise-options";
import { RoutineMemberPicker } from "./routine-pickers";
import { Loading, Notice } from "./shared";
import { Pager, useWorkoutHistory } from "./workout-history";
import { setLabel, WorkoutRecordDialog } from "./workout-record";
import { trainingTone } from "@/lib/training-tone";
import { HaloTabs, HaloTabsIndicator, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";

const facets = [
  { key: "muscle", label: "Músculo", values: (exercise: CatalogExercise, variant: ExerciseVariant) =>
    [variant.primaryMuscle ?? exercise.muscleGroup, ...(variant.secondaryMuscles ?? exercise.secondaryMuscles ?? [])] },
  { key: "variant", label: "Variante", values: (_: CatalogExercise, variant: ExerciseVariant) => [variant.variantName] },
  { key: "implement", label: "Implemento", values: (_: CatalogExercise, variant: ExerciseVariant) => variant.implement ? [variant.implement] : [] },
  { key: "category", label: "Categoría", values: (exercise: CatalogExercise, variant: ExerciseVariant) =>
    [...(exercise.categories ?? []), ...(variant.categories ?? [])] },
] as const;
type FacetKey = typeof facets[number]["key"];
type Filters = Partial<Record<FacetKey, string>>;
const collator = new Intl.Collator("es", { sensitivity: "base" });

export function ExerciseCatalogPanel({ api, exercises, users = [], memberId, actions, edit }: {
  api: typeof request; exercises: CatalogExercise[]; users?: AdminData["users"]; memberId?: string;
  actions?: ReactNode; edit?: (exercise: CatalogExercise) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ exerciseId: string; variantId: string }>();
  const [tracked, setTracked] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(!memberId);
  const [revision, setRevision] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (!memberId) return;
    let current = true;
    void api<string[]>("workout-exercise-ids").then((ids) => { if (current) setTracked(ids); }).catch(() => {});
    return () => { current = false; };
  }, [api, memberId, revision]);

  useEffect(() => {
    if (!memberId) return;
    let current = true;
    void api<ExerciseFavorite[]>("exercise-favorites").then((items) => {
      if (current) setFavorites(new Set(items.map(({ exerciseId, variantId }) => `${exerciseId}__${variantId}`)));
    }).catch(() => {});
    return () => { current = false; };
  }, [api, memberId]);

  const { matches, options } = useMemo(() => {
    const search = searchExercises(exercises, query);
    const options = new Map(facets.map((facet) => [facet.key, new Set<string>()]));
    const matches = search.flatMap(({ exercise, variants, score }) => {
      const narrowed = variants.filter((variant) => {
        const excluded = facets.filter((facet) => {
          const value = filters[facet.key];
          return value && !facet.values(exercise, variant).includes(value);
        });
        for (const facet of facets) {
          if (!excluded.length || (excluded.length === 1 && excluded[0].key === facet.key)) {
            for (const value of facet.values(exercise, variant)) options.get(facet.key)?.add(value);
          }
        }
        return !excluded.length;
      });
      return narrowed.length ? [{ exercise, variants: narrowed, score }] : [];
    });
    const hasRecord = new Set(tracked);
    matches.sort((a, b) => Number(hasRecord.has(b.exercise.id)) - Number(hasRecord.has(a.exercise.id)) ||
      ((!hasRecord.has(a.exercise.id) && query.trim()) ? b.score - a.score : 0) || collator.compare(a.exercise.name, b.exercise.name));
    const visible = memberId && !showAll
      ? matches.map((entry) => ({ ...entry, variants: entry.variants.filter((variant) => favorites.has(`${entry.exercise.id}__${variant.variantId}`)) }))
        .filter((entry) => entry.variants.length)
      : matches;
    return { matches: visible, options };
  }, [exercises, favorites, filters, memberId, query, showAll, tracked]);

  const pageCount = Math.max(1, Math.ceil(matches.length / 10));
  const current = Math.min(page, pageCount);
  const exercise = exercises.find(({ id }) => id === selected?.exerciseId);
  async function toggleFavorite(exerciseId: string, variantId: string) {
    if (!memberId) return;
    const key = `${exerciseId}__${variantId}`;
    const favorite = !favorites.has(key);
    setFavorites((previous) => {
      const next = new Set(previous);
      if (favorite) next.add(key); else next.delete(key);
      return next;
    });
    try { await api("exercise-favorite-save", { exerciseId, variantId, favorite }); }
    catch { setFavorites((previous) => { const next = new Set(previous); if (favorite) next.delete(key); else next.add(key); return next; }); }
  }
  return <section className="admin-panel editor module-accent-exercises">
    <div className="desk-heading"><h2>Ejercicios</h2>{actions}</div>
    {(!memberId || showAll) && <>
      <ExerciseSearch query={query} count={matches.length} onChange={(value) => { setQuery(value); setPage(1); }} />
      <div className="exercise-filter-toolbar"><span className="field-caption">Buscar ejercicios</span><button className="button button-secondary" type="button" onClick={() => setFiltersOpen(true)}><Filter size={17} aria-hidden /> Filtros</button></div>
    </>}
    {memberId && <button className="button button-secondary exercise-catalog-toggle" type="button" onClick={() => { setShowAll((value) => !value); setPage(1); }}>
      {showAll ? "Ver favoritos" : "Ver todos los ejercicios"}
    </button>}
    {filtersOpen && <CompactDialog title="Filtros de ejercicios" close={() => setFiltersOpen(false)}>
      <div className="exercise-facets">
      {facets.map(({ key, label }) => {
        const values = [...(options.get(key) ?? [])].sort(collator.compare);
        const value = filters[key] ?? "";
        return <HaloSelectField key={key} label={label} value={value} allLabel="Todos"
          options={[...(value && !values.includes(value) ? [{ value, label: value }] : []), ...values.map((option) => ({ value: option, label: option }))]}
          onChange={(next) => { setFilters({ ...filters, [key]: next }); setPage(1); }} />;
      })}
      </div>
      <button className="button button-secondary" type="button" onClick={() => { setFilters({}); setPage(1); setFiltersOpen(false); }}>Limpiar filtros</button>
    </CompactDialog>}
    {Object.values(filters).some(Boolean) && <button className="button button-secondary" type="button"
      onClick={() => { setFilters({}); setPage(1); }}>Limpiar filtros</button>}
    {matches.length ? <ul className="workout-record-list">
      {matches.slice((current - 1) * 10, current * 10).map(({ exercise, variants }) => <li className="exercise-catalog-item" key={exercise.id}>
        <button className={`exercise-catalog-row training-tone-${trainingTone([exercise.muscleGroup, ...variants.flatMap((variant) => [variant.primaryMuscle, ...(variant.categories ?? [])])])}`} type="button" onClick={() => setSelected({ exerciseId: exercise.id, variantId: variants[0].variantId })}>
          <span><strong>{exercise.name}</strong><small>{exercise.muscleGroup} · {variantLabel(variants[0])}</small></span>
          <ChevronRight size={18} aria-hidden />
        </button>
        {memberId && <button className={`exercise-favorite-button${favorites.has(`${exercise.id}__${variants[0].variantId}`) ? " is-favorite" : ""}`} type="button"
          aria-label={favorites.has(`${exercise.id}__${variants[0].variantId}`) ? "Quitar de favoritos" : "Agregar a favoritos"}
          title={favorites.has(`${exercise.id}__${variants[0].variantId}`) ? "Quitar de favoritos" : "Agregar a favoritos"}
          onClick={() => void toggleFavorite(exercise.id, variants[0].variantId)}><Star size={20} fill="currentColor" aria-hidden /></button>}
      </li>)}
    </ul> : <p className="muted">Aquí verás los ejercicios que agregues a Favoritos.</p>}
    <Pager page={current} pageCount={pageCount} change={setPage} />
    {exercise && selected && <ExerciseDialog key={exercise.id} exercise={exercise} initialVariant={selected.variantId}
      users={users} memberId={memberId} api={api} close={() => setSelected(undefined)}
      saved={() => setRevision((value) => value + 1)} favoriteKeys={favorites} onFavorite={toggleFavorite} />}
  </section>;
}

export function ExerciseDialog({ exercise, initialVariant, users, memberId, api, close, saved, favoriteKeys, onFavorite, publicMode, onLoginRequired }: {
  exercise: CatalogExercise; initialVariant: string; users: AdminData["users"]; memberId?: string; api: typeof request;
  close: () => void; saved: () => void;
  favoriteKeys?: Set<string>; onFavorite?: (exerciseId: string, variantId: string) => Promise<void>;
  publicMode?: boolean; onLoginRequired?: () => void;
}) {
  const [variantId, setVariantId] = useState(initialVariant);
  const [filterVariant, setFilterVariant] = useState(false);
  const [tab, setTab] = useState<"history" | "info">(publicMode ? "info" : "history");
  const [uid, setUid] = useState(memberId ?? "");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState<WorkoutRecordRow>();
  const [recordId, setRecordId] = useState("");
  const variant = exercise.variants.find((item) => item.variantId === variantId);
  const previewUrl = variant?.iconUrl ?? exercise.iconUrl;
  const previewReference = variant?.mediaReferenceId ?? exercise.mediaReferenceId;
  const hasPreview = Boolean(previewUrl || previewReference);
  const isFavorite = favoriteKeys?.has(`${exercise.id}__${variantId}`) ?? false;
  const historyVariant = filterVariant || exercise.variants.length === 1 ? variantId : undefined;
  const { result, error } = useWorkoutHistory(api, tab === "history" ? uid : "", !memberId, page, revision, exercise.id, historyVariant);
  return <DashboardDialog title={exercise.name} close={close} variant="crystal" contentClassName="exercise-detail-crystal" leading={<Dumbbell size={20} aria-hidden />}>
    <section className="exercise-detail-summary">
      <button className="exercise-detail-thumbnail" type="button" disabled={!hasPreview} aria-label="Ver vista previa" onClick={() => setPreview(true)}>
        {previewUrl ? <ExerciseMediaImage referenceId={previewReference} src={previewUrl} alt="" /> : <ImageIcon size={28} aria-hidden />}
      </button>
      <div className="exercise-detail-text-columns">
        <span className={`exercise-muscle-tag training-tone-${trainingTone([variant?.primaryMuscle, exercise.muscleGroup, ...(variant?.categories ?? []), ...(exercise.categories ?? [])])}`}>{variant?.primaryMuscle ?? exercise.muscleGroup}</span>
        <p>{variant ? variantLabel(variant) : exercise.muscleGroup}</p>
      </div>
      <div className="exercise-detail-actions">
        {(memberId || publicMode) && <button className={`button button-secondary exercise-favorite-button${isFavorite ? " is-favorite" : ""}`} type="button"
          aria-label={isFavorite ? "Quitar de favoritos" : "Agregar a favoritos"} title={isFavorite ? "Quitar de favoritos" : "Agregar a favoritos"}
          onClick={() => publicMode && !memberId ? onLoginRequired?.() : onFavorite && void onFavorite(exercise.id, variantId)}><Star size={18} fill="currentColor" aria-hidden /></button>}
      </div>
    </section>
    {exercise.variants.length > 1 && <ExerciseOptions exercise={exercise} value={variantId} onChange={(id) => { setVariantId(id); setPage(1); }} />}
    <HaloTabs value={tab} onValueChange={(value) => publicMode && !memberId && value === "history" ? onLoginRequired?.() : setTab(String(value) as "history" | "info")}>
      <HaloTabsList variant="outline" className="exercise-detail-tabs">
        <HaloTabsTrigger value="history">Registro del ejercicio</HaloTabsTrigger>
        <HaloTabsTrigger value="info">Información</HaloTabsTrigger>
        <HaloTabsIndicator variant="pill" />
      </HaloTabsList>
    </HaloTabs>
    {tab === "history" ? <>
      {!memberId && <RoutineMemberPicker users={users} value={uid} api={api} onChange={(id) => { setUid(id); setPage(1); }} />}
      {exercise.variants.length > 1 && <div className="inline-check">
        <span>Ver solo la variante y el implemento seleccionados</span>
        <HaloSwitch checked={filterVariant} onCheckedChange={(value) => { setFilterVariant(value); setPage(1); }} aria-label="Filtrar por variante e implemento seleccionados" />
      </div>}
      {error && <Notice>{error}</Notice>}
      {uid && !result && !error && <Loading />}
      {result && (result.total ? <>
        <div className="metrics workout-metrics exercise-history-kpis">
          <div><span>Mejor marca</span><strong>{result.best ? setLabel(result.best) : "—"}</strong></div>
          <div><span>Último registro</span><strong>{result.latest ? `${localDate.format(new Date(result.rows[0].date))} · ${setLabel(result.latest)}` : "—"}</strong></div>
          <div><span>Sesiones</span><strong>{result.total}</strong></div>
        </div>
        <ul className="workout-record-list exercise-history-sessions">{result.rows.map((row) => <li key={row.id}>
          <button className="exercise-session-card" type="button" onClick={() => setSelected(row)}>
            <span className="exercise-session-heading"><strong>{row.routineName}</strong><small>{localDate.format(new Date(row.date))}</small></span>
            {!historyVariant && <span className="exercise-session-variants">{[...new Set(row.sets.map((set) => exercise.variants.find(({ variantId }) => variantId === set.variantId)).filter(Boolean).map((option) => variantLabel(option!)))].map((label) => <span key={label}>{label}</span>)}</span>}
            <span className="exercise-session-sets">{row.sets.map((set, index) => <span key={index}>{"incomplete" in set ? `S${index + 1}: incompleta` : `S${index + 1}: ${setLabel(set)}`}</span>)}</span>
            <ChevronRight size={18} aria-hidden />
          </button>
        </li>)}</ul>
        <Pager page={result.page} pageCount={result.pageCount} change={setPage} />
      </> : <p className="muted">{memberId
        ? "Incluí este ejercicio en alguna rutina y completala para ver el registro de tu progreso."
        : "Este socio todavía no tiene registros para esta variante."}</p>)}
    </> : <>
      <div className="exercise-info-cards"><article><h3>Recomendación de técnica</h3><p>{variant?.technique || exercise.techniqueRecommendation || "Todavía no hay una recomendación de técnica."}</p></article>
        {exercise.videoUrl && <article><h3>Video del ejercicio</h3><a className="button button-secondary" href={exercise.videoUrl} target="_blank" rel="noreferrer">Ver video</a></article>}
      </div>
    </>}
    {preview && <DashboardDialog title={`Vista previa · ${exercise.name}${variant ? ` · ${variant.variantName}` : ""}`} close={() => setPreview(false)}>
      {!hasPreview
        ? <p className="exercise-preview-empty"><ImageIcon size={24} aria-hidden /> No hay una imagen disponible para este ejercicio.</p>
        : <ExerciseMediaImage referenceId={previewReference} src={previewUrl}
          className="exercise-preview-image" alt={`Demostración de ${exercise.name}`} />}
    </DashboardDialog>}
    {selected && <DashboardDialog title={`${exercise.name} · ${localDate.format(new Date(selected.date))}`} close={() => setSelected(undefined)}>
      <p>{selected.routineName}</p>
      <ol className="series-list">{selected.sets.map((set, index) => {
        const option = exercise.variants.find(({ variantId }) => variantId === set.variantId);
        return <li className={"incomplete" in set ? "series-incomplete" : undefined} key={index}>
          <span>Serie {index + 1}{option && ` · ${variantLabel(option)}`}</span>
          <strong>{"incomplete" in set ? "Faltan datos" : setLabel(set)}</strong>
        </li>;
      })}</ol>
      <button className="button button-secondary" type="button" onClick={() => { setRecordId(selected.id); setSelected(undefined); }}>
        Ver registro completo de la rutina
      </button>
    </DashboardDialog>}
    {recordId && <WorkoutRecordDialog key={recordId} api={api} record={recordId} staffUid={memberId ? undefined : uid}
      close={() => setRecordId("")} saved={() => { setRevision((value) => value + 1); saved(); }} />}
  </DashboardDialog>;
}
