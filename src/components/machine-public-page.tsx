"use client";

import { Dumbbell, Image as ImageIcon, Lock, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { CatalogExercise, ExerciseFavorite, GymMachine } from "@/lib/models";
import { api } from "@/lib/api";
import { clientAuth } from "@/lib/firebase-client";
import { ExerciseDialog } from "./exercise-catalog-panel";
import { ExerciseMediaImage } from "./exercise-media-image";

function DashboardDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return <div className="machine-login-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <section className="machine-login-modal" role="dialog" aria-modal="true" aria-labelledby="machine-login-title">
      <button className="machine-login-close" type="button" aria-label="Cerrar" onClick={close}><X size={18} aria-hidden /></button>
      <span className="machine-login-icon"><Lock size={24} aria-hidden /></span>
      <h2 id="machine-login-title">{title}</h2>
      {children}
    </section>
  </div>;
}

export function MachinePublicPage({ gym, machine, exercises }: { gym: { name: string; logoUrl?: string | null }; machine: GymMachine; exercises: CatalogExercise[] }) {
  const [selected, setSelected] = useState<{ exercise: CatalogExercise; variantId: string }>();
  const [loginNotice, setLoginNotice] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  useEffect(() => { let active = true; const load = async () => { const user = clientAuth("default").currentUser; if (!user) return; const token = await user.getIdTokenResult().catch(() => undefined); if (!active || token?.claims.member !== true) return; setMemberId(user.uid); void api<ExerciseFavorite[]>("exercise-favorites").then((items) => { if (active) setFavorites(new Set(items.map(({ exerciseId, variantId }) => `${exerciseId}__${variantId}`))); }).catch(() => {}); }; void load(); return () => { active = false; }; }, []);
  async function toggleFavorite(exerciseId: string, variantId: string) {
    if (!memberId) return;
    const key = `${exerciseId}__${variantId}`;
    const favorite = !favorites.has(key);
    setFavorites((current) => { const next = new Set(current); favorite ? next.add(key) : next.delete(key); return next; });
    try { await api("exercise-favorite-save", { exerciseId, variantId, favorite }); } catch { setFavorites((current) => { const next = new Set(current); favorite ? next.delete(key) : next.add(key); return next; }); }
  }
  return <main className="machine-public-page" data-ui="machine-public-crystal">
    <header className="machine-public-header">{gym.logoUrl ? <img src={gym.logoUrl} alt="" /> : <Dumbbell size={28} aria-hidden />}<span>{gym.name}</span></header>
    <section className="machine-public-hero"><p className="eyebrow">Máquina recomendada</p><h1>{machine.name}</h1><p>Ejercicios sugeridos para entrenar con este equipo.</p></section>
    <section className="machine-public-grid" aria-label="Ejercicios recomendados">{exercises.map((exercise) => {
      const variant = exercise.variants[0];
      return <button className="machine-public-exercise" type="button" key={exercise.id} onClick={() => setSelected({ exercise, variantId: variant?.variantId ?? "" })}>
        {variant?.iconUrl || exercise.iconUrl || variant?.mediaReferenceId || exercise.mediaReferenceId
          ? <ExerciseMediaImage referenceId={variant?.mediaReferenceId ?? exercise.mediaReferenceId} src={variant?.iconUrl ?? exercise.iconUrl} alt="" />
          : <ImageIcon size={32} aria-hidden />}
        <strong>{exercise.name}</strong><span>{variant?.primaryMuscle ?? exercise.muscleGroup}</span>
      </button>;
    })}</section>
    {!exercises.length && <p className="machine-public-empty">Todavía no hay ejercicios asignados a esta máquina.</p>}
    {selected && <ExerciseDialog exercise={selected.exercise} initialVariant={selected.variantId} users={[]} api={api} memberId={memberId || undefined} close={() => setSelected(undefined)} saved={() => {}}
      publicMode favoriteKeys={favorites} onFavorite={toggleFavorite} onLoginRequired={() => setLoginNotice(true)} />}
    {loginNotice && <DashboardDialog title="Iniciá sesión para continuar" close={() => setLoginNotice(false)}>
      <p>Iniciá sesión en el gimnasio para guardar favoritos y ver tu registro de progreso.</p>
      <div className="dialog-actions"><a className="button button-primary" href="/desde-casa">Ir al acceso</a><button className="button button-secondary" type="button" onClick={() => setLoginNotice(false)}>Cerrar</button></div>
    </DashboardDialog>}
  </main>;
}
