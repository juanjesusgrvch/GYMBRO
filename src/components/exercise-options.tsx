import type { CatalogExercise } from "@/lib/models";

export function ExerciseOptions({ exercise, value, onChange, disabled, initial }: {
  exercise?: CatalogExercise;
  value: string;
  onChange: (variantId: string) => void;
  disabled?: boolean;
  initial?: boolean;
}) {
  if (!exercise?.variants.some(({ implement }) => implement)) {
    return <label>{initial ? "Variante inicial" : "Variante"}
      <select required value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {!exercise && <option value="" disabled>Elegí un ejercicio</option>}
        {exercise?.variants.map(({ variantId, variantName }) => <option key={variantId} value={variantId}>{variantName}</option>)}
      </select>
    </label>;
  }
  const selected = exercise?.variants.find(({ variantId }) => variantId === value);
  const variantNames = [...new Set(exercise?.variants.map(({ variantName }) => variantName))];
  const options = exercise?.variants.filter(({ variantName }) => variantName === selected?.variantName) ?? [];
  return <div className="exercise-options">
    <label>{initial ? "Variante inicial" : "Variante"}
      <select required value={selected?.variantName ?? ""} disabled={disabled} onChange={(event) => {
        const name = event.target.value;
        const previousImplement = selected?.implement;
        const variants = exercise?.variants.filter(({ variantName }) => variantName === name) ?? [];
        const choice = variants.find(({ implement }) => implement === previousImplement) ?? variants[0];
        if (choice) onChange(choice.variantId);
      }}>
        {!selected && <option value="" disabled>Elegí un ejercicio</option>}
        {variantNames.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>
    {options.some(({ implement }) => implement) && <label>Implemento
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map(({ variantId, implement }) => <option key={variantId} value={variantId}>{implement ?? "Sin especificar"}</option>)}
      </select>
    </label>}
  </div>;
}
