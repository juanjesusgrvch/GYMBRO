import type { CatalogExercise, ExerciseVariant } from "./models";

const aliases: Record<string, string> = {
  pectoral: "pecho", pectorales: "pecho", abdominal: "core", abdominales: "core", abdomen: "core",
  dorsal: "espalda", dorsales: "espalda", deltoides: "hombros", hombro: "hombros",
  pantorrilla: "gemelos", pantorrillas: "gemelos", gluteo: "gluteos", femoral: "isquiotibiales",
  femorales: "isquiotibiales", pliometrico: "pliometria", pliometricos: "pliometria",
  pliometrica: "pliometria", pliometricas: "pliometria", saltos: "salto", mancuernas: "mancuerna",
  barras: "barra", discos: "disco", maquinas: "maquina", explosivo: "explosividad", explosiva: "explosividad",
};
const connectors = new Set(["de", "del", "el", "al", "la", "las", "los", "en", "con", "sin", "y", "para", "un", "una"]);
const muscles = new Set(["pecho", "core", "espalda", "hombros", "gemelos", "gluteos", "isquiotibiales",
  "cuadriceps", "biceps", "triceps", "trapecio", "antebrazos", "aductores", "piernas"]);

function terms(text: string) {
  return (text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[a-z0-9]+/g) ?? [])
    .filter((term) => !connectors.has(term)).map((term) => aliases[term] ?? term);
}

export function variantLabel({ variantName, implement }: ExerciseVariant) {
  return implement ? `${variantName} · ${implement}` : variantName;
}

export function searchExercises(exercises: CatalogExercise[], query: string) {
  const requested = [...new Set(terms(query.replace(/\bsin (?:peso|equipo|material(?:es)?|implementos?)\b/gi, "peso corporal")))];
  return exercises.flatMap((exercise) => {
    const variants = exercise.variants.map((variant) => {
      const primary = terms(variant.primaryMuscle ?? exercise.muscleGroup);
      const secondary = terms((variant.secondaryMuscles ?? exercise.secondaryMuscles ?? []).join(" "));
      const categories = terms((exercise.categories ?? []).join(" "));
      const variantCategories = terms((variant.categories ?? []).join(" "));
      const name = terms(exercise.name);
      const detail = terms(variantLabel(variant));
      let score = 0;
      for (const term of requested) {
        const anatomical = requested.length === 1 && muscles.has(term);
        if (primary.includes(term)) score += 10;
        else if (secondary.includes(term)) score += 5;
        else if (categories.includes(term)) score += 8;
        else if (variantCategories.includes(term)) score += 6;
        else if (anatomical) return { variant, score: -1 };
        else if (name.includes(term)) score += 7;
        else if (detail.includes(term)) score += 6;
        else if (term.length >= 3 && [...name, ...detail, ...primary, ...secondary, ...categories, ...variantCategories]
          .some((word) => word.startsWith(term))) score += 2;
        else return { variant, score: -1 };
      }
      return { variant, score };
    }).filter(({ score }) => score >= 0).sort((a, b) => b.score - a.score);
    return variants.length ? [{ exercise, variants: variants.map(({ variant }) => variant), score: variants[0].score }] : [];
  }).sort((a, b) => b.score - a.score);
}
