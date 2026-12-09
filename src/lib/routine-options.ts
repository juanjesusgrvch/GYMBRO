export const routineIcons = [
  "tabler:barbell", "tabler:weight", "tabler:run", "tabler:walk", "tabler:bike",
  "tabler:stretching", "tabler:karate", "tabler:ball-basketball", "tabler:heartbeat",
  "tabler:hand-stop", "tabler:lungs", "tabler:bone",
] as const;
export type RoutineIcon = typeof routineIcons[number];
export const routineLevels = ["Básico", "Intermedio", "Avanzado"] as const;
export type RoutineLevel = typeof routineLevels[number];
export const trainingBlocks = ["Empuje", "Tracción", "Piernas", "Core", "Cardio"] as const;
export type TrainingBlock = typeof trainingBlocks[number];

export function normalizeRoutineLabel(value: string) {
  return value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ").toLocaleLowerCase("es");
}

export function defaultRest(name: string, categories: string[] = []) {
  if (/sentadilla|peso muerto|press de banca|arrancada|envion|cargada/.test(normalizeRoutineLabel(name))) return 120;
  return categories.some((category) => /cardio|acondicionamiento|aislamiento/.test(normalizeRoutineLabel(category))) ? 60 : 90;
}

export function seriesUnit(goal?: string): "min" | "s" | "m" | "pasos" | undefined {
  if (/^\d+\s*min\b/i.test(goal ?? "")) return "min";
  if (/^\d+\s*s\b/i.test(goal ?? "")) return "s";
  if (/^\d+\s*m(?:etros)?\b/i.test(goal ?? "")) return "m";
  if (/^\d+\s+pasos\b/i.test(goal ?? "")) return "pasos";
  return undefined;
}
