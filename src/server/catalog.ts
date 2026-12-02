import { defaultGymId } from "@/lib/access";
import { randomUUID } from "node:crypto";
import type { AdminData, Exercise, Routine, User } from "@/lib/models";
import { gymDate } from "@/lib/rules";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection, gymQrKey, requireGym } from "./gyms";

export async function adminOverview(origin: string, gymId = defaultGymId): Promise<AdminData> {
  const today = gymDate();
  const logs = gymCollection(gymId, "attendanceLogs");
  const midnight = (date: string) => new Date(`${date}T00:00:00-03:00`);
  const visits = (from: string) => logs.where("date", ">=", midnight(from))
    .where("date", "<=", new Date()).count().get();
  const [users, exercises, routines, gym, day, month, qrKey] = await Promise.all([
    gymCollection(gymId, "users").orderBy("name").get(),
    gymCollection(gymId, "exerciseBank").orderBy("name").get(),
    gymCollection(gymId, "routines").orderBy("routineName").get(),
    requireGym(gymId), visits(today), visits(`${today.slice(0, 7)}-01`), gymQrKey(gymId),
  ]);
  const url = new URL("/asistencia", process.env.GYMPRO_PUBLIC_ORIGIN || origin);
  url.searchParams.set("gym", gymId);
  url.searchParams.set("qr", qrKey);
  return {
    users: users.docs.map((doc) => doc.data() as User),
    exercises: exercises.docs.map((doc) => doc.data() as Exercise),
    routines: routines.docs.map((doc) => doc.data() as Routine),
    today, gym,
    visits: { day: day.data().count, month: month.data().count },
    checkInUrl: url.toString(),
  };
}

type ExerciseInput = Omit<Exercise, "id" | "variants"> & {
  id?: string;
  variants: { variantId?: string; variantName: string }[];
};

export async function saveExercise({ id, variants, ...fields }: ExerciseInput, gymId = defaultGymId) {
  const store = db();
  const ref = gymCollection(gymId, "exerciseBank").doc(id ?? randomUUID());
  await store.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (id && !doc.exists) throw new RequestError(404, "Ejercicio inexistente.");
    const current = doc.data() as Exercise | undefined;
    const provided = variants.flatMap((variant) => variant.variantId ? [variant.variantId] : []);
    if (new Set(provided).size !== provided.length ||
        provided.length !== (current?.variants.length ?? 0) ||
        current?.variants.some((variant) => !provided.includes(variant.variantId))) {
      throw new RequestError(409, "El catálogo cambió. Recargá el ejercicio antes de editarlo.");
    }
    tx.set(ref, {
      ...fields,
      id: ref.id,
      variants: variants.map(({ variantId, variantName }) => ({ variantId: variantId ?? randomUUID(), variantName })),
    });
  });
  return { id: ref.id };
}

type RoutineInput = Omit<Routine, "id" | "exercises"> & {
  id?: string;
  exercises: Omit<Routine["exercises"][number], "nameSnapshot">[];
};

export async function saveRoutine({ id, userId, routineName, exercises }: RoutineInput, gymId = defaultGymId) {
  const store = db();
  const ref = gymCollection(gymId, "routines").doc(id ?? randomUUID());
  const member = gymCollection(gymId, "users").doc(userId);
  const exerciseRefs = exercises.map(({ baseExerciseId }) => gymCollection(gymId, "exerciseBank").doc(baseExerciseId));
  await store.runTransaction(async (tx) => {
    const [profile, current, ...catalog] = await tx.getAll(member, ref, ...exerciseRefs);
    if (!profile.exists) throw new RequestError(404, "Socio inexistente.");
    if (id && !current.exists) throw new RequestError(404, "Rutina inexistente.");
    if (current.exists && current.get("userId") !== userId) {
      throw new RequestError(400, "Para asignar la rutina a otro socio, creá una rutina nueva.");
    }
    tx.set(ref, {
      id: ref.id, userId, routineName,
      exercises: exercises.map((item, index) => {
        const exercise = catalog[index].data() as Exercise | undefined;
        if (!exercise?.variants.some((variant) => variant.variantId === item.defaultVariantId)) {
          throw new RequestError(400, "Seleccioná una variante válida para cada ejercicio.");
        }
        return { ...item, nameSnapshot: exercise.name };
      }),
    } satisfies Routine);
  });
  return { id: ref.id };
}
