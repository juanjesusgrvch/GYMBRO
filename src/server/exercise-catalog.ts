import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatalogExercise, ExerciseVariant } from "@/lib/models";

// Cada familia define sus músculos principales, secundarios y tipos de entrenamiento.
const classification: Record<string, [string, string[], string[]]> = {
  "Press de Banca": ["Pecho", ["Tríceps", "Hombros"], ["Fuerza", "Hipertrofia", "Empuje horizontal"]],
  "Aperturas (Flyes)": ["Pecho", ["Hombros"], ["Hipertrofia", "Aislamiento"]],
  Pullover: ["Espalda", ["Pecho"], ["Hipertrofia", "Extensión de hombro"]],
  "Fondos (Dips)": ["Pecho", ["Tríceps", "Hombros"], ["Fuerza", "Calistenia", "Empuje"]],
  Sentadilla: ["Cuádriceps", ["Glúteos", "Aductores", "Core"], ["Fuerza", "Piernas", "Sentadilla"]],
  "Prensa de Piernas": ["Cuádriceps", ["Glúteos", "Aductores"], ["Fuerza", "Hipertrofia", "Piernas"]],
  "Zancadas (Lunges)": ["Cuádriceps", ["Glúteos", "Aductores", "Core"], ["Fuerza", "Piernas", "Unilateral", "Equilibrio"]],
  "Extensión de Cuádriceps": ["Cuádriceps", [], ["Hipertrofia", "Piernas", "Aislamiento"]],
  "Curl de Isquiotibiales": ["Isquiotibiales", [], ["Fuerza", "Hipertrofia", "Piernas", "Aislamiento"]],
  "Peso Muerto": ["Glúteos e isquiotibiales", ["Espalda", "Antebrazos", "Core"], ["Fuerza", "Piernas", "Bisagra de cadera", "Cadena posterior"]],
  "Hip Thrust (Empuje de Cadera)": ["Glúteos", ["Isquiotibiales"], ["Fuerza", "Hipertrofia", "Piernas", "Extensión de cadera"]],
  "KAS Glute Bridge": ["Glúteos", ["Isquiotibiales"], ["Hipertrofia", "Piernas", "Extensión de cadera"]],
  "Elevación de Talones (Gemelos)": ["Gemelos", [], ["Hipertrofia", "Piernas", "Aislamiento"]],
  Dominadas: ["Espalda", ["Bíceps", "Antebrazos", "Core"], ["Fuerza", "Calistenia", "Tracción vertical"]],
  Remo: ["Espalda", ["Bíceps", "Hombros", "Antebrazos"], ["Fuerza", "Hipertrofia", "Tracción horizontal"]],
  "Jalón al Pecho": ["Espalda", ["Bíceps"], ["Hipertrofia", "Tracción vertical"]],
  "Press Militar": ["Hombros", ["Tríceps", "Core"], ["Fuerza", "Hipertrofia", "Empuje vertical"]],
  "Push Press": ["Hombros", ["Tríceps", "Cuádriceps", "Glúteos"], ["Potencia", "Explosividad", "Empuje vertical"]],
  "Press Arnold": ["Hombros", ["Tríceps"], ["Hipertrofia", "Empuje vertical"]],
  "Elevaciones Laterales": ["Hombros", ["Trapecio"], ["Hipertrofia", "Aislamiento", "Deltoides lateral"]],
  "Elevaciones Frontales": ["Hombros", [], ["Hipertrofia", "Aislamiento", "Deltoides anterior"]],
  "Pájaros (Elevaciones Posteriores)": ["Hombros", ["Espalda", "Trapecio"], ["Hipertrofia", "Aislamiento", "Deltoides posterior"]],
  "Face Pull": ["Hombros", ["Espalda", "Trapecio"], ["Tracción", "Deltoides posterior", "Rotación externa"]],
  "Encogimientos de Hombros (Shrugs)": ["Trapecio", ["Antebrazos"], ["Hipertrofia", "Aislamiento"]],
  "Curl de Bíceps": ["Bíceps", ["Antebrazos"], ["Hipertrofia", "Aislamiento", "Brazos"]],
  "Extensión de Tríceps": ["Tríceps", [], ["Hipertrofia", "Aislamiento", "Brazos"]],
  "Press Francés": ["Tríceps", [], ["Hipertrofia", "Aislamiento", "Brazos"]],
  "Fondos (Dips) para Tríceps": ["Tríceps", ["Pecho", "Hombros"], ["Fuerza", "Calistenia", "Empuje", "Brazos"]],
  "Plancha (Plank)": ["Core", ["Hombros", "Glúteos"], ["Estabilidad", "Anti-extensión", "Isometría"]],
  "Crunch Abdominal": ["Core", [], ["Flexión de tronco", "Hipertrofia"]],
  "Elevación de Piernas": ["Core", ["Flexores de cadera"], ["Calistenia", "Estabilidad"]],
  "Rueda Abdominal (Ab Wheel)": ["Core", ["Espalda", "Hombros"], ["Estabilidad", "Anti-extensión", "Fuerza"]],
  "Toes to Bar (T2B)": ["Core", ["Flexores de cadera", "Espalda", "Antebrazos"], ["Calistenia", "Gimnásticos", "CrossFit"]],
  "Flexiones de Brazos (Push-ups)": ["Pecho", ["Tríceps", "Hombros", "Core"], ["Fuerza", "Calistenia", "Empuje"]],
  "Muscle-Up": ["Espalda", ["Pecho", "Tríceps", "Hombros", "Bíceps"], ["Calistenia", "Gimnásticos", "Tracción", "Empuje", "CrossFit"]],
  "Cargada (Clean)": ["Cuádriceps y glúteos", ["Espalda", "Trapecio", "Core"], ["Halterofilia", "Potencia", "Explosividad", "Piernas"]],
  "Arrancada (Snatch)": ["Cuádriceps y glúteos", ["Espalda", "Hombros", "Core"], ["Halterofilia", "Potencia", "Explosividad", "Piernas"]],
  "Envión (Jerk)": ["Hombros y cuádriceps", ["Tríceps", "Glúteos", "Core"], ["Halterofilia", "Potencia", "Explosividad", "Empuje vertical"]],
  Thruster: ["Cuádriceps y hombros", ["Glúteos", "Tríceps", "Core"], ["Potencia", "Acondicionamiento", "CrossFit", "Sentadilla", "Empuje"]],
  "Swing de Pesa Rusa": ["Glúteos e isquiotibiales", ["Core", "Antebrazos"], ["Potencia", "Explosividad", "Bisagra de cadera", "Acondicionamiento"]],
  "Wall Ball (Lanzamiento de Balón)": ["Cuádriceps y hombros", ["Glúteos", "Tríceps", "Core"], ["Acondicionamiento", "Potencia", "CrossFit", "Sentadilla"]],
  "Box Jump (Salto al Cajón)": ["Cuádriceps y glúteos", ["Gemelos", "Core"], ["Pliometría", "Potencia", "Explosividad", "Salto", "Piernas"]],
  "Drop Jump (Salto en Profundidad)": ["Gemelos y cuádriceps", ["Glúteos", "Core"], ["Pliometría", "Potencia", "Explosividad", "Salto reactivo", "Piernas"]],
  "Saltos de Rana (Frog Jumps)": ["Cuádriceps y glúteos", ["Gemelos", "Core"], ["Pliometría", "Potencia", "Explosividad", "Salto", "Piernas"]],
  "Double Unders (Saltos Dobles)": ["Gemelos", ["Antebrazos", "Hombros"], ["Pliometría", "Salto", "Cardio", "Coordinación", "CrossFit"]],
  Burpees: ["Cuerpo completo", ["Pecho", "Cuádriceps", "Glúteos", "Core"], ["Acondicionamiento", "Cardio", "HIIT", "CrossFit"]],
  "Devil Press": ["Cuerpo completo", ["Hombros", "Glúteos", "Pecho", "Core"], ["Potencia", "Acondicionamiento", "CrossFit"]],
  "Slam de Balón": ["Core y espalda", ["Hombros", "Glúteos"], ["Potencia", "Explosividad", "Lanzamiento", "Acondicionamiento"]],
  "Paseo del Granjero (Farmer's Walk)": ["Antebrazos y core", ["Trapecio", "Glúteos"], ["Fuerza", "Agarre", "Transporte de carga", "Estabilidad"]],
  "Remo Ergómetro": ["Piernas y espalda", ["Bíceps", "Core"], ["Cardio", "Resistencia", "Acondicionamiento", "Bajo impacto"]],
  "Ciclismo Indoor": ["Cuádriceps y glúteos", ["Gemelos", "Isquiotibiales"], ["Cardio", "Resistencia", "Bajo impacto", "Piernas"]],
  "Golpeo en Saco (Bag Work)": ["Hombros y core", ["Tríceps", "Piernas"], ["Boxeo", "Cardio", "Potencia", "Coordinación"]],
  "Sombra (Shadowboxing)": ["Hombros y core", ["Piernas", "Tríceps"], ["Boxeo", "Cardio", "Técnica", "Coordinación"]],
  "Desplazamientos (Footwork)": ["Piernas y core", ["Gemelos", "Glúteos"], ["Agilidad", "Velocidad", "Coordinación", "Boxeo"]],
};

function variantClassification(exercise: string, variant: string): Partial<ExerciseVariant> {
  if (exercise === "Flexiones de Brazos (Push-ups)" && variant.startsWith("Pino")) {
    return { primaryMuscle: "Hombros", secondaryMuscles: ["Tríceps", "Core"], categories: ["Empuje vertical", "Gimnásticos"] };
  }
  if (exercise === "Burpees" && variant !== "Clásicos") return { categories: ["Salto", "Pliometría"] };
  if (exercise === "Plancha (Plank)" && variant === "Lateral") return { categories: ["Oblicuos", "Anti-flexión lateral"] };
  if (exercise === "Peso Muerto" && variant === "Sumo") return { secondaryMuscles: ["Aductores", "Cuádriceps", "Espalda", "Core"] };
  return {};
}

function catalogId(prefix: string, ...labels: string[]) {
  return prefix + createHash("sha256").update(JSON.stringify(labels)).digest("hex").slice(0, 32);
}

let catalog: Map<string, CatalogExercise> | undefined;

export function exerciseCatalog() {
  if (catalog) return catalog;
  const entries = new Map<string, CatalogExercise>();
  const combinations = new Set<string>();
  const source = readFileSync(join(process.cwd(), "ejercicios.md"), "utf8");
  for (const [index, row] of source.split(/\r?\n/).entries()) {
    if (!row.trim()) continue;
    const fields = row.split(" - ").map((field) => field.trim().normalize("NFC"));
    const [name, variantName, implement] = fields;
    if (fields.length !== 3 || !name || !variantName || !implement || !Object.hasOwn(classification, name)) {
      throw new Error(`ejercicios.md:${index + 1}: revisá el formato y la clasificación del ejercicio.`);
    }
    const id = catalogId("base-", name);
    const variantId = catalogId("opcion-", name, variantName, implement);
    if (combinations.has(variantId)) throw new Error(`ejercicios.md:${index + 1}: combinación repetida.`);
    combinations.add(variantId);
    let exercise = entries.get(id);
    if (!exercise) {
      const [muscleGroup, secondaryMuscles, categories] = classification[name];
      exercise = { id, name, muscleGroup, secondaryMuscles, categories, variants: [], techniqueRecommendation: "" };
      entries.set(id, exercise);
    }
    exercise.variants.push({ variantId, variantName, implement, ...variantClassification(name, variantName) });
  }
  catalog = entries;
  return entries;
}
