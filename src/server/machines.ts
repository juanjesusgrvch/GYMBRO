import { randomUUID } from "node:crypto";
import type { CatalogExercise, GymMachine } from "@/lib/models";
import { exerciseFavorites } from "./exercise-favorites";
import { listExercises } from "./exercises";
import { db } from "./firebase";
import { gymCollection, requireGym } from "./gyms";
import { RequestError } from "./errors";

function machineRef(gymId: string, id: string) { return gymCollection(gymId, "machines").doc(id); }

function publicOrigin() { return process.env.GYMPRO_PUBLIC_ORIGIN || "http://localhost:3000"; }

function machineUrl(gymId: string, id: string) { return new URL(`/maquina/${gymId}/${id}`, publicOrigin()).toString(); }

export async function listMachines(gymId: string): Promise<GymMachine[]> {
  const snapshot = await gymCollection(gymId, "machines").orderBy("name").get();
  return snapshot.docs.map((doc) => ({ id: doc.id, name: doc.get("name"), exerciseIds: doc.get("exerciseIds") ?? [],
    createdAt: doc.get("createdAt")?.toDate?.().toISOString(), updatedAt: doc.get("updatedAt")?.toDate?.().toISOString(), url: machineUrl(gymId, doc.id) }));
}

export async function createMachine(gymId: string, name: string) {
  const id = randomUUID();
  const now = new Date();
  await machineRef(gymId, id).set({ id, name, exerciseIds: [], createdAt: now, updatedAt: now });
  return { id, name, exerciseIds: [], url: machineUrl(gymId, id) } satisfies GymMachine;
}

export async function deleteMachine(gymId: string, id: string) { await machineRef(gymId, id).delete(); return { id }; }

export async function saveMachineExercises(gymId: string, id: string, exerciseIds: string[]) {
  const ref = machineRef(gymId, id);
  const doc = await ref.get();
  if (!doc.exists) throw new RequestError(404, "Máquina inexistente.");
  await ref.update({ exerciseIds, updatedAt: new Date() });
  return { id, exerciseIds };
}

export async function machinePublic(gymId: string, id: string, uid?: string) {
  const [gym, machineDoc, exercises] = await Promise.all([requireGym(gymId), machineRef(gymId, id).get(), listExercises(gymId)]);
  if (!machineDoc.exists) return null;
  const exerciseMap = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const selected = (machineDoc.get("exerciseIds") as string[] ?? []).map((exerciseId) => exerciseMap.get(exerciseId)).filter((item): item is CatalogExercise => Boolean(item));
  const favorites = uid ? await exerciseFavorites(uid, gymId) : [];
  return { gym: { id: gymId, name: gym.name, logoUrl: gym.logoUrl ?? null }, machine: { id, name: machineDoc.get("name"), exerciseIds: machineDoc.get("exerciseIds") ?? [] }, exercises: selected, favorites };
}
