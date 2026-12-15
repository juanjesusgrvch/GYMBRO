import { randomUUID } from "node:crypto";
import type { CatalogExercise, GymMachine, MachineExerciseItem } from "@/lib/models";
import { exerciseFavorites } from "./exercise-favorites";
import { listExercises } from "./exercises";
import { db } from "./firebase";
import { gymCollection, requireGym } from "./gyms";
import { RequestError } from "./errors";
import { hostedGymproOrigin } from "@/lib/reviews";

function machineRef(gymId: string, id: string) { return gymCollection(gymId, "machines").doc(id); }

function publicOrigin() { return process.env.GYMPRO_PUBLIC_ORIGIN || hostedGymproOrigin; }

function machineUrl(gymId: string, id: string) { return new URL(`/maquina/${gymId}/${id}`, publicOrigin()).toString(); }

export async function listMachines(gymId: string): Promise<GymMachine[]> {
  const snapshot = await gymCollection(gymId, "machines").orderBy("name").get();
  return snapshot.docs.map((doc) => ({ id: doc.id, name: doc.get("name"), items: doc.get("items") ?? [], exerciseIds: doc.get("exerciseIds") ?? [],
    createdAt: doc.get("createdAt")?.toDate?.().toISOString(), updatedAt: doc.get("updatedAt")?.toDate?.().toISOString(), url: machineUrl(gymId, doc.id) }));
}

export async function createMachine(gymId: string, name: string) {
  const id = randomUUID();
  const now = new Date();
  await machineRef(gymId, id).set({ id, name, items: [], exerciseIds: [], createdAt: now, updatedAt: now });
  return { id, name, items: [], exerciseIds: [], url: machineUrl(gymId, id) } satisfies GymMachine;
}

export async function deleteMachine(gymId: string, id: string) { await machineRef(gymId, id).delete(); return { id }; }

export async function saveMachineExercises(gymId: string, id: string, items: MachineExerciseItem[], legacyExerciseIds: string[] = []) {
  const ref = machineRef(gymId, id);
  const doc = await ref.get();
  if (!doc.exists) throw new RequestError(404, "Máquina inexistente.");
  const exercises = await listExercises(gymId);
  const exerciseMap = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  for (const item of items) {
    const exercise = exerciseMap.get(item.exerciseId);
    if (!exercise) throw new RequestError(400, `Ejercicio ${item.exerciseId} inexistente.`);
    if (!exercise.variants.some((variant) => variant.variantId === item.variantId)) {
      throw new RequestError(400, `Variante ${item.variantId} inexistente para ${item.exerciseId}.`);
    }
  }
  const unique = [...new Map(items.map((item) => [`${item.exerciseId}:${item.variantId}`, item])).values()];
  await ref.update({ items: unique, exerciseIds: legacyExerciseIds, updatedAt: new Date() });
  return { id, items: unique, exerciseIds: legacyExerciseIds };
}

export async function machinePublic(gymId: string, id: string, uid?: string) {
  const [gym, machineDoc, exercises] = await Promise.all([requireGym(gymId), machineRef(gymId, id).get(), listExercises(gymId)]);
  if (!machineDoc.exists) return null;
  const exerciseMap = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const storedItems = machineDoc.get("items") as MachineExerciseItem[] | undefined;
  const legacyIds = machineDoc.get("exerciseIds") as string[] ?? [];
  const selected = storedItems?.length
    ? [...new Map(storedItems.map((item) => [`${item.exerciseId}:${item.variantId}`, item])).values()].flatMap(({ exerciseId, variantId }) => {
      const exercise = exerciseMap.get(exerciseId);
      const variant = exercise?.variants.find((item) => item.variantId === variantId);
      return exercise && variant ? [{ ...exercise, variants: [variant] }] : [];
    })
    : legacyIds.map((exerciseId) => exerciseMap.get(exerciseId)).filter((item): item is CatalogExercise => Boolean(item));
  const favorites = uid ? await exerciseFavorites(uid, gymId) : [];
  return { gym: { id: gymId, name: gym.name, logoUrl: gym.logoUrl ?? null }, machine: { id, name: machineDoc.get("name"), items: storedItems ?? [], exerciseIds: legacyIds }, exercises: selected, favorites };
}
