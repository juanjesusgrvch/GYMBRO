import type { CatalogExercise, ExerciseVariant, RecordedSet, Routine } from "./models";
import { normalizeRoutineLabel } from "./routine-options";

const bodyweightEquipment = new Set([
  "anillas", "barra de dominadas", "cajon pliometrico", "discos deslizantes", "escalera de agilidad",
  "maquina de remo", "paralelas", "pared", "rueda abdominal", "saco pesado",
]);

export function allowsWeight(exercise: CatalogExercise, variant?: ExerciseVariant) {
  const name = normalizeRoutineLabel(variant?.variantName ?? "");
  if (/lastrad|con lastre/.test(name)) return true;
  const implement = normalizeRoutineLabel(variant?.implement ?? "");
  if (implement) return !bodyweightEquipment.has(implement) &&
    !/peso corporal|^sin (equipo|material|implemento|peso|lastre)|^ningun|colchoneta|banda elastica|cuerda (de salto|de saltar)|cinta de correr|bicicleta/.test(implement);
  return !exercise.categories?.some((category) => normalizeRoutineLabel(category) === "cardio");
}

export function completedExerciseSets(routine: Routine, sets: RecordedSet[]) {
  return routine.exercises.flatMap((item) => {
    const rows = sets.filter((set) => set.exerciseId === item.baseExerciseId && set.slotId === item.slotId);
    return rows.length >= item.targetSets ? rows : [];
  });
}
