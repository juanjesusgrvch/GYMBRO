import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { cert, deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import type { ServiceAccount } from "firebase-admin";

type DatasetExercise = {
  id: string;
  name: string;
  category: string;
  body_part: string;
  equipment: string;
  instructions: Record<string, string>;
  instruction_steps?: Record<string, string[]>;
  muscle_group: string;
  secondary_muscles: string[];
  target: string;
  image: string;
  gif_url: string;
  attribution?: string;
};

const projectRoot = process.cwd();
const datasetRoot = join(projectRoot, "data-migration");
const datasetFile = join(datasetRoot, "data", "exercises.json");
const serviceAccountFile = join(projectRoot, "serviceAccountKey.json");
const concurrency = 4;
const delayBetweenChunksMs = 250;

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`El dataset contiene un ejercicio sin el campo ${field}.`);
  }
  return value.trim();
}

function localMediaPath(relativePath: string): string {
  const mediaPath = resolve(datasetRoot, relativePath);
  const fromRoot = relative(datasetRoot, mediaPath);
  if (!fromRoot || fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
    throw new Error("El dataset contiene una ruta de imagen fuera de data-migration.");
  }
  return mediaPath;
}

function mediaFor(exercise: DatasetExercise) {
  // GIF primero para conservar la animación; usa la miniatura si falta el GIF.
  for (const relativePath of [exercise.gif_url, exercise.image]) {
    if (typeof relativePath === "string" && relativePath && existsSync(localMediaPath(relativePath))) {
      return { path: localMediaPath(relativePath) };
    }
  }
  throw new Error(`No se encontró el GIF ni la miniatura del ejercicio ${exercise.id}.`);
}

function mapExercise(source: DatasetExercise, iconUrl: string) {
  const id = requiredString(source.id, "id");
  const name = requiredString(source.name, "name");
  const equipment = requiredString(source.equipment, "equipment");
  const target = requiredString(source.target || source.body_part, "target/body_part");
  const esInstructions = source.instructions?.es?.trim();
  const instructions = esInstructions || source.instructions?.en?.trim() || "";
  const secondaryMuscles = Array.isArray(source.secondary_muscles)
    ? source.secondary_muscles.filter((muscle) => typeof muscle === "string" && muscle.trim()).map((muscle) => muscle.trim())
    : [];

  return {
    id,
    name,
    muscleGroup: target,
    techniqueRecommendation: instructions,
    variants: [{
      variantId: `dataset-${id}`,
      variantName: equipment,
      implement: equipment,
      primaryMuscle: target,
      secondaryMuscles,
      categories: [source.category, source.body_part].filter((value): value is string => typeof value === "string" && value.length > 0),
    }],
    secondaryMuscles,
    categories: [source.category, source.body_part, equipment].filter((value): value is string => typeof value === "string" && value.length > 0),
    iconUrl,
    // Datos de referencia útiles para conservar instrucciones multilingües y atribución.
    instructions: source.instructions ?? {},
    instructionSteps: source.instruction_steps ?? {},
    equipment,
    target,
    attribution: source.attribution ?? "",
    createdBy: "dataset-import",
    authorRole: "developer",
    createdAt: new Date(),
  };
}

async function pause(ms: number) {
  await new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function main() {
  if (!existsSync(serviceAccountFile)) {
    throw new Error("No se encontró serviceAccountKey.json en la raíz del proyecto.");
  }

  const parsed: unknown = JSON.parse(await readFile(datasetFile, "utf8"));
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(`No se encontró un array de ejercicios válido en ${datasetFile}.`);
  }
  const exercises = parsed as DatasetExercise[];
  const seenIds = new Set<string>();
  for (const exercise of exercises) {
    const id = requiredString(exercise.id, "id");
    if (seenIds.has(id)) throw new Error(`El ID ${id} está duplicado en exercises.json.`);
    seenIds.add(id);
    mediaFor(exercise);
  }

  const serviceAccount = JSON.parse(await readFile(serviceAccountFile, "utf8")) as ServiceAccount & {
    project_id?: string;
    storageBucket?: string;
    storage_bucket?: string;
  };
  const serviceProjectId = serviceAccount.projectId || serviceAccount.project_id;
  const configuredProjectId = process.env.FIREBASE_PROJECT_ID;
  if (configuredProjectId && serviceProjectId && configuredProjectId !== serviceProjectId) {
    throw new Error("FIREBASE_PROJECT_ID no coincide con el proyecto de serviceAccountKey.json.");
  }
  const projectId = configuredProjectId || serviceProjectId;
  if (!projectId) throw new Error("No se pudo determinar el project ID desde la cuenta de servicio.");

  const bucketName = process.env.FIREBASE_STORAGE_BUCKET
    || serviceAccount.storageBucket
    || serviceAccount.storage_bucket
    || `${projectId}.firebasestorage.app`;

  const app = initializeApp({
    credential: cert(serviceAccount),
    projectId,
    storageBucket: bucketName,
  });
  const db = getFirestore(app);
  const bucket = getStorage(app).bucket();

  console.log(`Proyecto: ${projectId}`);
  console.log(`Bucket: ${bucket.name}`);
  if (process.argv.includes("--dry-run")) {
    console.log(`Previsualización correcta: ${exercises.length} ejercicios y sus archivos locales están listos. No se subió ningún archivo.`);
    await deleteApp(app);
    return;
  }

  console.log(`Importando ${exercises.length} ejercicios en ${concurrency} archivos por lote...`);

  for (let offset = 0; offset < exercises.length; offset += concurrency) {
    const chunk = exercises.slice(offset, offset + concurrency);
    const entries = await Promise.all(chunk.map(async (source) => {
      const id = requiredString(source.id, "id");
      const media = mediaFor(source);
      const storagePath = `exercises/${id}${extname(media.path).toLowerCase()}`;
      const extension = extname(media.path).toLowerCase();
      const contentType = extension === ".gif" ? "image/gif"
        : extension === ".png" ? "image/png" : "image/jpeg";
      const downloadToken = randomUUID();
      const file = bucket.file(storagePath);
      await file.save(await readFile(media.path), {
        resumable: false,
        metadata: {
          contentType,
          cacheControl: "public,max-age=31536000",
          metadata: { firebaseStorageDownloadTokens: downloadToken },
        },
      });

      const iconUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;
      return { id, data: mapExercise(source, iconUrl) };
    }));

    const batch = db.batch();
    for (const entry of entries) {
      batch.set(db.collection("globalExercises").doc(entry.id), entry.data);
    }
    await batch.commit();

    const completed = Math.min(offset + chunk.length, exercises.length);
    console.log(`Subiendo ${completed}/${exercises.length}...`);
    if (completed < exercises.length) await pause(delayBetweenChunksMs);
  }

  console.log(`Migración completada: ${exercises.length} ejercicios.`);
  await deleteApp(app);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Error inesperado.";
  console.error(`Falló la migración de ejercicios: ${message}`);
  process.exitCode = 1;
});
