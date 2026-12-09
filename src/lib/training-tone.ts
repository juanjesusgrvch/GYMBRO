import { normalizeRoutineLabel } from "./routine-options";

export type TrainingTone = "legs" | "push" | "pull" | "neutral";

export function trainingTone(values: (string | undefined | null)[]): TrainingTone {
  const text = normalizeRoutineLabel(values.filter(Boolean).join(" "));
  if (/pierna|glute|cuadricep|isquiotibial|gemelo|pantorrilla|legs|lower body|sentadilla|zancada/.test(text)) return "legs";
  if (/pecho|pectoral|hombro|deltoide|triceps|push|empuje|press de banca/.test(text)) return "push";
  if (/espalda|dorsal|bicep|trapecio|romboide|pull|traccion|remo/.test(text)) return "pull";
  return "neutral";
}
