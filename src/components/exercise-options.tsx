"use client";

import type { CatalogExercise } from "@/lib/models";
import { HaloTabs, HaloTabsIndicator, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";

export function ExerciseOptions({ exercise, value, onChange, disabled, initial }: {
  exercise?: CatalogExercise; value: string; onChange: (variantId: string) => void; disabled?: boolean; initial?: boolean;
}) {
  const selected = exercise?.variants.find(({ variantId }) => variantId === value);
  const label = initial ? "Variante inicial" : "Variante";
  if (!exercise) return <label>{label}<span className="muted">Seleccioná un ejercicio primero.</span></label>;

  const variantNames = [...new Set(exercise.variants.map(({ variantName }) => variantName))];
  const options = exercise.variants.filter(({ variantName }) => variantName === selected?.variantName);
  function chooseName(name: string) {
    const variants = exercise!.variants.filter(({ variantName }) => variantName === name);
    const match = variants.find(({ implement }) => implement === selected?.implement) ?? variants[0];
    if (match) onChange(match.variantId);
  }

  return <div className="exercise-options exercise-options-tabs">
    <div className="exercise-option-group"><span className="field-caption">{label}</span>
      <HaloTabs value={selected?.variantName ?? ""} onValueChange={(next) => { if (next) chooseName(String(next)); }}>
        <HaloTabsList variant="pill" className="exercise-halo-tabs">
          {variantNames.map((name) => <HaloTabsTrigger key={name} value={name} disabled={disabled}>{name}</HaloTabsTrigger>)}
          <HaloTabsIndicator variant="pill" />
        </HaloTabsList>
      </HaloTabs>
    </div>
    {options.some(({ implement }) => implement?.trim()) && <div className="exercise-option-group"><span className="field-caption">Implemento</span>
      <HaloTabs value={selected?.variantId ?? ""} onValueChange={(next) => { if (next) onChange(String(next)); }}>
        <HaloTabsList variant="pill" className="exercise-halo-tabs exercise-implement-tabs">
          {options.filter(({ implement }) => implement?.trim()).map(({ variantId, implement }) => <HaloTabsTrigger key={variantId} value={variantId} disabled={disabled}>{implement}</HaloTabsTrigger>)}
          <HaloTabsIndicator variant="pill" />
        </HaloTabsList>
      </HaloTabs>
    </div>}
  </div>;
}
