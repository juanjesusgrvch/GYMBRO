import { randomUUID } from "node:crypto";
import { Timestamp, type DocumentSnapshot } from "firebase-admin/firestore";
import type { StaffRole } from "@/lib/access";
import type { CatalogExercise, Exercise, ExerciseMediaReference } from "@/lib/models";
import { RequestError } from "./errors";
import { exerciseCatalog } from "./exercise-catalog";
import { localExerciseMediaReferences } from "./exercise-media";
import { db } from "./firebase";
import { gymCollection } from "./gyms";

type StoredExercise = Exercise & Pick<CatalogExercise, "secondaryMuscles" | "categories" | "videoUrl"> & {
  variantIds: string[]; techniqueRecommendation: string; variantDetails?: CatalogExercise["variants"]; updatedAt?: number; version?: number;
};
type Actor = { uid: string; role: StaffRole };
type ExerciseInput = Pick<Exercise, "name" | "muscleGroup" | "iconUrl"> & { videoUrl?: string | null;
  id?: string;
  scope?: "gym" | "global";
  techniqueRecommendation: string;
  categories?: string[];
  variants: { variantId?: string; variantName: string; implement?: string; technique?: string; mediaReferenceId?: string; iconUrl?: string | null; mediaType?: "gif" | "image" }[];
};

function globalExercises() {
  return db().collection("globalExercises");
}

function usableMediaUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.startsWith("https://")) return true;
  const emulator = process.env.NODE_ENV === "development" ? process.env.STORAGE_EMULATOR_HOST?.replace(/\/$/, "") : undefined;
  return Boolean(emulator?.startsWith("http://127.0.0.1:") && value.startsWith(`${emulator}/v0/`));
}

function exerciseMediaType(url: string): "gif" | "image" {
  return /\.gif(?:[?#]|$)/i.test(url) ? "gif" : "image";
}

export function exerciseRefs(id: string, gymId: string) {
  return [globalExercises().doc(id), gymCollection(gymId, "exerciseBank").doc(id)] as const;
}

function catalogExercise(doc: DocumentSnapshot, scope: "gym" | "global"): CatalogExercise {
  const exercise = doc.data() as StoredExercise | CatalogExercise;
  if (!("variantIds" in exercise)) return { ...exercise, scope };
  const { id, name, muscleGroup, techniqueRecommendation, iconUrl, videoUrl, mediaReferenceId, createdBy, variants, variantIds, variantDetails, secondaryMuscles, categories } = exercise;
  return { id, name, muscleGroup, techniqueRecommendation, iconUrl, videoUrl, mediaReferenceId, createdBy, scope,
    ...(secondaryMuscles ? { secondaryMuscles } : {}), ...(categories ? { categories } : {}),
    variants: variantDetails ?? variants.map((variantName, index) => ({ variantName, variantId: variantIds[index] })) };
}

export function readExercise(global: DocumentSnapshot, legacy: DocumentSnapshot): CatalogExercise | undefined {
  if (legacy.exists) return catalogExercise(legacy, "gym");
  return readGlobal(global);
}

export function mediaReferenceDocumentId(referenceId: string) {
  return referenceId.endsWith("-gif") ? referenceId.slice(0, -4) : referenceId;
}

function readGlobal(global: DocumentSnapshot): CatalogExercise | undefined {
  if (!global.exists || global.get("createdBy") === "dataset-import") return exerciseCatalog().get(global.id);
  return catalogExercise(global, "global");
}

export async function listGlobalExercises() {
  const global = await globalExercises().get();
  const entries = new Map(exerciseCatalog());
  for (const doc of global.docs) {
    if (doc.get("createdBy") !== "dataset-import") entries.set(doc.id, catalogExercise(doc, "global"));
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function listExercises(gymId: string) {
  const [global, legacy] = await Promise.all([globalExercises().get(), gymCollection(gymId, "exerciseBank").get()]);
  const entries = new Map(exerciseCatalog());
  for (const doc of global.docs) {
    if (doc.get("createdBy") !== "dataset-import") entries.set(doc.id, catalogExercise(doc, "global"));
  }
  for (const doc of legacy.docs) entries.set(doc.id, catalogExercise(doc, "gym"));
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function listExerciseMediaReferences(): Promise<ExerciseMediaReference[]> {
  if (process.env.NODE_ENV === "development") return localExerciseMediaReferences();
  const snapshot = await globalExercises().where("createdBy", "==", "dataset-import").get();
  return snapshot.docs.flatMap((doc) => {
    const iconUrl = doc.get("iconUrl");
    if (typeof iconUrl !== "string" || !iconUrl) return [];
    const item = catalogExercise(doc, "global");
    return [{ id: item.id, name: item.name, muscleGroup: item.muscleGroup, iconUrl, mediaType: exerciseMediaType(iconUrl),
      categories: item.categories ?? [], variants: item.variants }];
  }).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function saveExercise(actor: Actor, { id, scope, variants, iconUrl, categories = [], ...fields }: ExerciseInput, gymId: string) {
  if (actor.role !== "dev" && scope === "global") throw new RequestError(403, "Solo Desarrollo puede editar el catálogo general.");
  const exerciseId = id ?? randomUUID();
  const [global, local] = exerciseRefs(exerciseId, gymId);
  const result = await db().runTransaction(async (tx) => {
    const [globalDoc, localDoc] = await tx.getAll(global, local);
    const general = actor.role === "dev" && (scope === "global" || (scope === undefined && !localDoc.exists));
    const ref = general ? global : local;
    if (ref === global && globalDoc.get("createdBy") === "dataset-import") {
      throw new RequestError(409, "Las fichas importadas se conservan solo como referencias de imágenes.");
    }
    const current = id ? (general ? readGlobal(globalDoc) : readExercise(globalDoc, localDoc)) : undefined;
    if (id && !current) throw new RequestError(404, "Ejercicio inexistente.");
    const previousIds = current?.variants.map(({ variantId }) => variantId) ?? [];
    const provided = variants.flatMap(({ variantId }) => variantId ? [variantId] : []);
    if (new Set(provided).size !== previousIds.length || provided.length !== previousIds.length ||
      previousIds.some((variantId) => !provided.includes(variantId))) {
      throw new RequestError(409, "El catálogo cambió. Recargá el ejercicio antes de editarlo.");
    }
    const details = variants.map(({ variantId, variantName, technique, mediaReferenceId, iconUrl, mediaType }) => {
      const previous = current?.variants.find((variant) => variant.variantId === variantId);
      const { technique: _previousTechnique, ...previousWithoutTechnique } = previous ?? {};
      return {
      ...previousWithoutTechnique,
      variantId: variantId ?? randomUUID(), variantName,
      ...(variants.find((entry) => entry.variantId === variantId)?.implement ? { implement: variants.find((entry) => entry.variantId === variantId)?.implement } : {}),
      ...(technique?.trim() ? { technique: technique.trim() } : {}),
      ...(mediaReferenceId ? { mediaReferenceId } : previous?.mediaReferenceId ? { mediaReferenceId: previous.mediaReferenceId } : {}),
      ...(iconUrl !== undefined ? { iconUrl } : previous?.iconUrl !== undefined ? { iconUrl: previous.iconUrl } : {}),
      ...(mediaType ? { mediaType } : previous?.mediaType ? { mediaType: previous.mediaType } : {}),
      };
    });
    const existing = (ref === local ? localDoc : globalDoc).data() as StoredExercise | undefined;
    const updatedAt = Timestamp.now();
    const version = (existing?.version ?? 0) + 1;
    const entry: StoredExercise = {
      ...fields, id: ref.id, iconUrl: iconUrl === undefined ? existing?.iconUrl ?? null : iconUrl,
      ...(existing?.mediaReferenceId ? { mediaReferenceId: existing.mediaReferenceId } : {}),
      variants: variants.map(({ variantName }) => variantName),
      variantIds: details.map(({ variantId }) => variantId),
      variantDetails: details,
      ...(current?.secondaryMuscles ? { secondaryMuscles: current.secondaryMuscles } : {}),
      categories,
      createdBy: current?.createdBy ?? actor.uid,
      authorRole: existing?.authorRole ?? (actor.role === "dev" ? "developer" : actor.role),
      createdAt: existing?.createdAt ?? updatedAt,
      updatedAt: updatedAt.toMillis(), version,
    };
    tx.set(ref, entry);
    return { id: exerciseId, updatedAt: entry.updatedAt, version, exercise: { ...entry, scope: ref === global ? "global" as const : "gym" as const } };
  });
  return result;
}

export async function setGlobalExerciseMediaReference(actor: Actor, exerciseId: string, variantId: string, referenceId: string, gymId: string, scope: "gym" | "global" = "global") {
  const targetScope = scope === "global" && actor.role !== "dev" ? "gym" : scope;
  if (targetScope === "gym") scope = "gym";
  if (scope === "global" && actor.role !== "dev") throw new RequestError(403, "Solo Desarrollo puede cambiar medios del catálogo general.");
  const exercises = globalExercises();
  const target = targetScope === "global" ? exercises.doc(exerciseId) : gymCollection(gymId, "exerciseBank").doc(exerciseId);
  const source = exercises.doc(exerciseId);
  const mediaType = referenceId.endsWith("-gif") ? "gif" : "image";
  const referenceDocId = mediaReferenceDocumentId(referenceId);
  const reference = exercises.doc(referenceDocId);
  const baseExercise = exerciseCatalog().get(exerciseId);
  const localReference = process.env.NODE_ENV === "development"
    ? localExerciseMediaReferences().find(({ id }) => id === referenceId)
    : undefined;
  const createdAt = Timestamp.now();
  const result = await db().runTransaction(async (tx) => {
    const snapshots = await tx.getAll(target, reference, ...(targetScope === "gym" ? [source] : []));
    const targetSnapshot = snapshots[0];
    const referenceSnapshot = snapshots[1];
    const sourceSnapshot = targetScope === "gym" ? snapshots[2] : targetSnapshot;
    if (!targetSnapshot.exists && !baseExercise && !sourceSnapshot?.exists) {
      throw new RequestError(404, `No encontramos el ejercicio ${exerciseId}.`);
    }
    if (!localReference && !referenceSnapshot.exists) throw new RequestError(404, `No encontramos la referencia ${referenceId}.`);
    if (targetScope === "global" && targetSnapshot.get("createdBy") === "dataset-import") {
      throw new RequestError(409, "Las fichas importadas solo se usan para buscar imágenes.");
    }
    if (!localReference && referenceSnapshot.get("createdBy") !== "dataset-import") {
      throw new RequestError(400, "Elegí una imagen del catálogo de referencias importadas.");
    }
    const referenceUrl = localReference?.iconUrl ?? referenceSnapshot.get("iconUrl");
    if (!localReference && !usableMediaUrl(referenceUrl)) {
      throw new RequestError(400, "El ejercicio elegido no tiene una imagen de referencia disponible.");
    }
    if (targetScope === "gym" && targetSnapshot.exists && actor.role !== "dev" && targetSnapshot.get("createdBy") !== actor.uid) {
      throw new RequestError(403, "Solo podés cambiar ejercicios del gimnasio que hayas creado.");
    }
    const existingExercise = targetSnapshot.exists ? catalogExercise(targetSnapshot, targetScope)
      : baseExercise ?? (sourceSnapshot?.exists ? catalogExercise(sourceSnapshot, "global") : undefined);
    const variant = existingExercise?.variants.find((item) => item.variantId === variantId);
    if (!existingExercise) throw new RequestError(404, `No encontramos el ejercicio ${exerciseId}.`);
    if (!variant) throw new RequestError(404, `No encontramos la variante ${variantId} del ejercicio ${exerciseId}.`);
    const variantDetails = existingExercise.variants.map((item) => item.variantId === variantId
      ? { ...item, iconUrl: referenceUrl ?? null, mediaReferenceId: referenceId,
        mediaType: localReference?.mediaType ?? (mediaType === "gif" ? "gif" as const : exerciseMediaType(referenceUrl)) } : item);
    if (targetSnapshot.exists) {
      tx.update(target, { variantDetails, updatedAt: createdAt });
    } else if (existingExercise) {
      const { id, name, muscleGroup, techniqueRecommendation, variants, secondaryMuscles, categories } = existingExercise;
      const entry: StoredExercise = {
        id, name, muscleGroup, techniqueRecommendation, iconUrl: null,
        variants: variants.map(({ variantName }) => variantName),
        variantIds: variants.map(({ variantId }) => variantId), variantDetails,
        secondaryMuscles, categories, createdBy: actor.uid, authorRole: actor.role === "dev" ? "developer" : actor.role, createdAt,
      };
      tx.set(target, entry, { merge: true });
    }
    return { id: exerciseId, variantId, referenceId, updatedAt: createdAt.toMillis() };
  });
  return result;
}

export async function deleteExercise(actor: Actor, id: string, gymId: string, scope?: "gym" | "global") {
  if (actor.role !== "dev") throw new RequestError(403, "Solo Desarrollo puede eliminar ejercicios.");
  const [global, local] = exerciseRefs(id, gymId);
  await db().runTransaction(async (tx) => {
    const [globalDoc, localDoc] = await tx.getAll(global, local);
    if (scope !== "global" && localDoc.exists) tx.delete(local);
    else if (scope !== "gym" && globalDoc.exists) {
      if (globalDoc.get("createdBy") === "dataset-import") {
        throw new RequestError(409, "Las fichas importadas se conservan solo como referencias de imágenes.");
      }
      tx.delete(global);
    }
  });
  return { id };
}
