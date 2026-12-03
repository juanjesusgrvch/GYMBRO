import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RoutineSuggestion } from "@/lib/models";
import { normalizeRoutineLabel, routineLevels, type RoutineIcon } from "@/lib/routine-options";
import { exerciseCatalog } from "./exercise-catalog";

const activities: Record<string, { title: string; icon: RoutineIcon }> = {
  PUSH: { title: "Empuje", icon: "tabler:barbell" },
  PULL: { title: "Tracción", icon: "tabler:weight" },
  LEGS: { title: "Piernas", icon: "tabler:walk" },
  PLIOMETRÍA: { title: "Pliometría", icon: "tabler:run" },
  "CORE Y ACONDICIONAMIENTO": { title: "Core y acondicionamiento", icon: "tabler:heartbeat" },
};

let cached: RoutineSuggestion[] | undefined;

export function routineSuggestions(): RoutineSuggestion[] {
  if (cached) return cached;
  const byName = new Map([...exerciseCatalog().values()].map((exercise) => [normalizeRoutineLabel(exercise.name), exercise]));
  const rows = readFileSync(join(process.cwd(), "rutinas.md"), "utf8").split(/\r?\n/);
  const suggestions: RoutineSuggestion[] = [];
  let current: RoutineSuggestion | undefined;
  for (const [index, raw] of rows.entries()) {
    const line = raw.trim();
    if (!line || line === "RUTINAS PREESTABLECIDAS (SEED DATA)") continue;
    const heading = /^(BÁSICO|INTERMEDIO|AVANZADO) - (.+)$/.exec(line);
    if (heading) {
      const level = routineLevels.find((entry) => entry.toUpperCase() === heading[1])!;
      const activity = activities[heading[2]];
      if (!activity) throw new Error(`rutinas.md:${index + 1}: actividad desconocida.`);
      const slug = normalizeRoutineLabel(heading[2]).replaceAll(" ", "-");
      current = { id: `${normalizeRoutineLabel(level)}-${slug}`, title: activity.title, level, icon: activity.icon, exercises: [] };
      suggestions.push(current);
      continue;
    }
    const [combination, reps, recovery] = line.split(" | ");
    const [name, variantName, implement] = combination.split(" - ");
    const exercise = byName.get(normalizeRoutineLabel(name));
    const prescription = /^(\d+)x(.+)$/.exec(reps ?? "");
    const rest = /^Descanso: (?:(\d+)s|N\/A)$/.exec(recovery ?? "");
    if (!current || !exercise || !variantName || !implement || !prescription || !rest) {
      throw new Error(`rutinas.md:${index + 1}: ejercicio o prescripción inválidos.`);
    }
    const variant = exercise.variants.find((item) => item.variantName === variantName && item.implement === implement);
    current.exercises.push({
      baseExerciseId: exercise.id, exerciseName: exercise.name, ...(variant ? { defaultVariantId: variant.variantId } : {}),
      combination: { variantName, implement }, targetSets: Number(prescription[1]), setGoal: prescription[2],
      restSeconds: Number(rest[1] ?? 0),
    });
  }
  cached = suggestions;
  return cached;
}
