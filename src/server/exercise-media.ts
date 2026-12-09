import { existsSync, readFileSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ExerciseMediaReference } from "@/lib/models";
import { RequestError } from "./errors";

type DatasetExercise = {
  id: string; name: string; image: string; body_part?: string; target?: string; equipment?: string;
  category?: string; secondary_muscles?: string[];
};
let dataset: DatasetExercise[] | undefined;
let references: ExerciseMediaReference[] | undefined;

function readDataset() {
  if (dataset) return dataset;
  const root = join(process.cwd(), "data-migration");
  const source = join(root, "data", "exercises.json");
  if (!existsSync(source)) throw new RequestError(404, "No encontramos las referencias locales.");
  dataset = JSON.parse(readFileSync(source, "utf8")) as DatasetExercise[];
  return dataset;
}

export function localExerciseMediaReferences() {
  if (process.env.NODE_ENV !== "development") throw new RequestError(404, "Referencias locales no disponibles.");
  if (references) return references;
  references = readDataset().flatMap((item) => {
    const muscleGroup = item.target || item.body_part || "General";
    const equipment = item.equipment || "Peso corporal";
    const reference = {
      id: item.id, name: item.name, muscleGroup, categories: [item.category, item.body_part, item.target, equipment]
        .filter((value): value is string => Boolean(value)),
      variants: [{ variantId: `dataset-${item.id}`, variantName: equipment, implement: equipment,
        primaryMuscle: muscleGroup, secondaryMuscles: item.secondary_muscles ?? [] }],
    };
    const gifName = `${basename(item.image, extname(item.image))}.gif`;
    const gifPath = join(process.cwd(), "data-migration", "videos", gifName);
    return [
      { ...reference, mediaType: "image" as const },
      ...(existsSync(gifPath) ? [{ ...reference, id: `${item.id}-gif`, mediaType: "gif" as const }] : []),
    ];
  });
  return references;
}

export function localExerciseMedia(id: string) {
  if (process.env.NODE_ENV !== "development") throw new RequestError(404, "Imagen no encontrada.");
  const gif = id.endsWith("-gif");
  const exerciseId = gif ? id.slice(0, -4) : id;
  const exercise = readDataset().find((item) => item.id === exerciseId);
  if (!exercise) throw new RequestError(404, "No encontramos esa imagen de referencia.");
  const relativePath = gif
    ? join("videos", `${basename(exercise.image, extname(exercise.image))}.gif`)
    : exercise.image;
  const root = resolve(process.cwd(), "data-migration");
  const path = resolve(root, relativePath);
  const fromRoot = relative(root, path);
  if (!fromRoot || fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot) || !existsSync(path)) {
    throw new RequestError(404, "No encontramos esa imagen de referencia.");
  }
  const extension = extname(path).toLowerCase();
  const contentType = extension === ".png" ? "image/png" : extension === ".gif" ? "image/gif" : "image/jpeg";
  return { bytes: readFileSync(path), contentType };
}

export function localExerciseMediaBatch(ids: string[]) {
  return Object.fromEntries(ids.map((id) => {
    const media = localExerciseMedia(id);
    return [id, `data:${media.contentType};base64,${media.bytes.toString("base64")}`];
  }));
}
