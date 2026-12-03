import { randomUUID } from "node:crypto";
import { Timestamp, type DocumentSnapshot } from "firebase-admin/firestore";
import type { StaffRole } from "@/lib/access";
import type { CatalogExercise, Exercise } from "@/lib/models";
import { RequestError } from "./errors";
import { exerciseCatalog } from "./exercise-catalog";
import { db } from "./firebase";
import { gymCollection } from "./gyms";

type StoredExercise = Exercise & Pick<CatalogExercise, "secondaryMuscles" | "categories"> & {
  variantIds: string[]; techniqueRecommendation: string; variantDetails?: CatalogExercise["variants"];
};
type Actor = { uid: string; role: StaffRole };
type ExerciseInput = Pick<Exercise, "name" | "muscleGroup" | "iconUrl"> & {
  id?: string;
  scope?: "gym" | "global";
  techniqueRecommendation: string;
  variants: { variantId?: string; variantName: string }[];
};

function globalExercises() {
  return db().collection("globalExercises");
}

export function exerciseRefs(id: string, gymId: string) {
  return [globalExercises().doc(id), gymCollection(gymId, "exerciseBank").doc(id)] as const;
}

function catalogExercise(doc: DocumentSnapshot, scope: "gym" | "global"): CatalogExercise {
  const exercise = doc.data() as StoredExercise | CatalogExercise;
  if (!("variantIds" in exercise)) return { ...exercise, scope };
  const { id, name, muscleGroup, techniqueRecommendation, createdBy, variants, variantIds, variantDetails, secondaryMuscles, categories } = exercise;
  return { id, name, muscleGroup, techniqueRecommendation, createdBy, scope,
    ...(secondaryMuscles ? { secondaryMuscles } : {}), ...(categories ? { categories } : {}),
    variants: variantDetails ?? variants.map((variantName, index) => ({ variantName, variantId: variantIds[index] })) };
}

export function readExercise(global: DocumentSnapshot, legacy: DocumentSnapshot): CatalogExercise | undefined {
  if (legacy.exists) return catalogExercise(legacy, "gym");
  return readGlobal(global);
}

function readGlobal(global: DocumentSnapshot): CatalogExercise | undefined {
  return global.exists ? catalogExercise(global, "global") : exerciseCatalog().get(global.id);
}

export async function listGlobalExercises() {
  const global = await globalExercises().get();
  const entries = new Map(exerciseCatalog());
  for (const doc of global.docs) entries.set(doc.id, catalogExercise(doc, "global"));
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function listExercises(gymId: string) {
  const [global, legacy] = await Promise.all([globalExercises().get(), gymCollection(gymId, "exerciseBank").get()]);
  const entries = new Map(exerciseCatalog());
  for (const doc of global.docs) entries.set(doc.id, catalogExercise(doc, "global"));
  for (const doc of legacy.docs) entries.set(doc.id, catalogExercise(doc, "gym"));
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function saveExercise(actor: Actor, { id, scope, variants, iconUrl, ...fields }: ExerciseInput, gymId: string) {
  if (actor.role !== "dev" && scope === "global") throw new RequestError(403, "Solo Desarrollo puede editar el catálogo general.");
  const exerciseId = id ?? randomUUID();
  const [global, local] = exerciseRefs(exerciseId, gymId);
  await db().runTransaction(async (tx) => {
    const [globalDoc, localDoc] = await tx.getAll(global, local);
    const general = actor.role === "dev" && (scope === "global" || (scope === undefined && !localDoc.exists));
    const ref = general ? global : local;
    const current = id ? (general ? readGlobal(globalDoc) : readExercise(globalDoc, localDoc)) : undefined;
    if (id && !current) throw new RequestError(404, "Ejercicio inexistente.");
    const previousIds = current?.variants.map(({ variantId }) => variantId) ?? [];
    const provided = variants.flatMap(({ variantId }) => variantId ? [variantId] : []);
    if (new Set(provided).size !== previousIds.length || provided.length !== previousIds.length ||
      previousIds.some((variantId) => !provided.includes(variantId))) {
      throw new RequestError(409, "El catálogo cambió. Recargá el ejercicio antes de editarlo.");
    }
    const details = variants.map(({ variantId, variantName }) => ({
      ...current?.variants.find((variant) => variant.variantId === variantId),
      variantId: variantId ?? randomUUID(), variantName,
    }));
    const existing = (ref === local ? localDoc : globalDoc).data() as StoredExercise | undefined;
    const entry: StoredExercise = {
      ...fields, id: ref.id, iconUrl: iconUrl === undefined ? existing?.iconUrl ?? null : iconUrl,
      variants: variants.map(({ variantName }) => variantName),
      variantIds: details.map(({ variantId }) => variantId),
      variantDetails: details,
      ...(current?.secondaryMuscles ? { secondaryMuscles: current.secondaryMuscles } : {}),
      ...(current?.categories ? { categories: current.categories } : {}),
      createdBy: current?.createdBy ?? actor.uid,
      authorRole: existing?.authorRole ?? (actor.role === "dev" ? "developer" : actor.role),
      createdAt: existing?.createdAt ?? Timestamp.now(),
    };
    tx.set(ref, entry);
  });
  return { id: exerciseId };
}

export async function deleteExercise(actor: Actor, id: string, gymId: string, scope?: "gym" | "global") {
  if (actor.role !== "dev") throw new RequestError(403, "Solo Desarrollo puede eliminar ejercicios.");
  const [global, local] = exerciseRefs(id, gymId);
  await db().runTransaction(async (tx) => {
    const [globalDoc, localDoc] = await tx.getAll(global, local);
    if (scope !== "global" && localDoc.exists) tx.delete(local);
    else if (scope !== "gym" && globalDoc.exists) tx.delete(global);
  });
  return { id };
}
