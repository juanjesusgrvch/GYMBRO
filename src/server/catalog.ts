import { defaultGymId, type StaffRole } from "@/lib/access";
import { createHash, randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import type { AdminData, CatalogExercise, Routine, RoutineExerciseInput, RoutinePreference } from "@/lib/models";
import { gymDate } from "@/lib/rules";
import { defaultRest, normalizeRoutineLabel } from "@/lib/routine-options";
import { RequestError } from "./errors";
import { exerciseRefs, listExercises, readExercise } from "./exercises";
import { db } from "./firebase";
import { checkInUrl, gymCollection, gymQrKey, requireGym } from "./gyms";
import { completedExerciseSets } from "@/lib/workout-sets";
import { completedWorkouts } from "./training";
import { routineSuggestions } from "./routine-suggestions";

export async function adminOverview(gymId = defaultGymId, role: StaffRole = "dev"): Promise<AdminData> {
  const today = gymDate();
  const logs = gymCollection(gymId, "attendanceLogs");
  const midnight = (date: string) => new Date(`${date}T00:00:00-03:00`);
  const visits = (from: string) => logs.where("date", ">=", midnight(from))
    .where("date", "<=", new Date()).count().get();
  const [users, exercises, routines, gym, day, month, qrKey] = await Promise.all([
    gymCollection(gymId, "users").orderBy("name").select("name", "loginId", "archived").get(),
    listExercises(gymId),
    gymCollection(gymId, "routines").orderBy("routineName").get(),
    requireGym(gymId), role !== "instructor" ? visits(today) : null,
    role !== "instructor" ? visits(`${today.slice(0, 7)}-01`) : null,
    role === "dev" ? gymQrKey(gymId) : null,
  ]);
  const roster = users.docs.filter((doc) => typeof doc.get("loginId") === "string" && doc.get("archived") !== true)
    .map((doc) => ({ id: doc.id, name: doc.get("name") as string }));
  const active = new Set(roster.map(({ id }) => id));
  return {
    users: roster,
    exercises,
    routines: routines.docs.map((doc) => doc.data() as Routine).filter(({ userId }) => active.has(userId)),
    today, gym,
    visits: { day: day?.data().count ?? 0, month: month?.data().count ?? 0 },
    ...(qrKey ? { checkInUrl: checkInUrl(gymId, qrKey) } : {}),
  };
}

type RoutineInput = Pick<Routine, "userId" | "routineName" | "icon"> & {
  id?: string;
  editableBy?: string;
  exercises: RoutineExerciseInput[];
};

export async function assignSuggestedRoutines(gymId: string, uid: string, preferences: RoutinePreferenceInput) {
  const member = await gymCollection(gymId, "users").doc(uid).get();
  if (!member.exists || typeof member.get("loginId") !== "string" || member.get("archived") === true) {
    throw new RequestError(404, "Socio inexistente.");
  }
  const existing = (await gymCollection(gymId, "routines").where("userId", "==", uid).get()).docs.map((doc) => doc.data() as Routine);
  const selectedBlocks = new Set(preferences.blocks.map(normalizeRoutineLabel));
  const matches = routineSuggestions().filter((suggestion) => suggestion.level === preferences.level && selectedBlocks.has(normalizeRoutineLabel(suggestion.title)) ||
    suggestion.level === preferences.level && selectedBlocks.has("core") && normalizeRoutineLabel(suggestion.title) === "core y acondicionamiento");
  const assigned: string[] = [];
  for (const suggestion of matches) {
    const routineName = `${suggestion.title} · ${suggestion.level}`;
    if (existing.some((routine) => normalizeRoutineLabel(routine.routineName) === normalizeRoutineLabel(routineName))) continue;
    const result = await saveRoutine({ userId: uid, routineName, icon: suggestion.icon, exercises: suggestion.exercises }, gymId, { uid, member: true });
    assigned.push(result.id);
  }
  return { assigned, count: assigned.length };
}

type RoutinePreferenceInput = { level: "Básico" | "Intermedio" | "Avanzado"; blocks: string[] };

function firestoreSafe<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => firestoreSafe(entry)) as T;
  if (value && typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [key, firestoreSafe(entry)])) as T;
  }
  return value;
}

export async function routinePreferences(gymId: string, uid: string): Promise<RoutinePreference[]> {
  const user = gymCollection(gymId, "users").doc(uid);
  const profile = await user.get();
  if (typeof profile.get("loginId") !== "string" || profile.get("archived") === true) throw new RequestError(404, "Socio inexistente.");
  const [data, workouts] = await Promise.all([
    user.collection("variantProgress").orderBy("updatedAt", "desc").limit(40).get(),
    completedWorkouts(uid, gymId),
  ]);
  const preferences = data.docs.flatMap((doc) => {
    const [exerciseId, variantId] = doc.id.split("_");
    return exerciseId && variantId ? [{ exerciseId, variantId, date: Number(doc.get("updatedAt")?.toMillis()) }] : [];
  });
  for (const workout of workouts) {
    if (!workout.revision) continue;
    for (const { exerciseId, variantId } of completedExerciseSets(workout.routineSnapshot, workout.series)) {
      preferences.push({ exerciseId, variantId, date: workout.date.toMillis() });
    }
  }
  const seen = new Set<string>();
  return preferences.sort((a, b) => b.date - a.date).flatMap(({ exerciseId, variantId }) => {
    const key = `${exerciseId}/${variantId}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ exerciseId, variantId }];
  }).slice(0, 40);
}

export async function saveRoutine({ id, userId, routineName, icon, exercises, editableBy }: RoutineInput, gymId: string, actor: { uid: string; member: boolean }) {
  if (actor.member && actor.uid !== userId) throw new RequestError(403, "Esta rutina no te pertenece.");
  const store = db();
  const ref = gymCollection(gymId, "routines").doc(id ?? randomUUID());
  const member = gymCollection(gymId, "users").doc(userId);
  const activeRef = gymCollection(gymId, "activeWorkouts").doc(`${userId}_${ref.id}`);
  const workouts = gymCollection(gymId, "workoutLogs");
  const ids = [...new Set(exercises.map(({ baseExerciseId }) => baseExerciseId))];
  const refs = ids.flatMap((baseExerciseId) => exerciseRefs(baseExerciseId, gymId));
  await store.runTransaction(async (tx) => {
    const [profile, current, ...catalog] = await tx.getAll(member, ref, ...refs);
    const activeDoc = await tx.get(activeRef);
    const activeWorkoutRef = activeDoc.exists && typeof activeDoc.get("workoutId") === "string"
      ? workouts.doc(activeDoc.get("workoutId") as string) : null;
    const activeWorkoutDoc = activeWorkoutRef ? await tx.get(activeWorkoutRef) : null;
    const assigned = (current.data() as Routine | undefined)?.exercises;
    if (typeof profile.get("loginId") !== "string" || profile.get("archived") === true) {
      throw new RequestError(404, "Socio inexistente.");
    }
    if (id && !current.exists) throw new RequestError(404, "Rutina inexistente.");
    if (actor.member && current.exists && current.get("createdBy") !== actor.uid && current.get("editableBy") !== actor.uid) {
      throw new RequestError(403, "Solo podés editar las rutinas que creaste.");
    }
    if (current.exists && current.get("userId") !== userId) {
      throw new RequestError(400, "Para asignar la rutina a otro socio, creá una rutina nueva.");
    }
    const resolved = new Map<string, CatalogExercise>();
    const changed = new Set<string>();
    const combinations = new Set<string>();
    for (const [index, baseExerciseId] of ids.entries()) {
      const previous = assigned?.find((entry) => entry.baseExerciseId === baseExerciseId);
      const exercise = readExercise(catalog[index * 2], catalog[index * 2 + 1]) ?? previous?.exerciseSnapshot;
      if (exercise) resolved.set(baseExerciseId, exercise);
    }
    const many = new Map<string, number>();
    for (const { baseExerciseId } of exercises) many.set(baseExerciseId, (many.get(baseExerciseId) ?? 0) + 1);
    const rows = exercises.map(({ baseExerciseId, combination, defaultVariantId, ...fields }) => {
      const exercise = resolved.get(baseExerciseId);
      if (!exercise) throw new RequestError(400, "Seleccioná un ejercicio del catálogo.");
      const same = (a: string | undefined, b: string) => normalizeRoutineLabel(a ?? "") === normalizeRoutineLabel(b);
      let variant = combination
        ? exercise.variants.find((option) => same(option.variantName, combination.variantName) && same(option.implement, combination.implement))
        : exercise.variants.find((option) => option.variantId === defaultVariantId);
      if (combination && !variant) {
        if (exercise.variants.length >= 150) throw new RequestError(400, "Este ejercicio alcanzó su límite de combinaciones.");
        const code = [baseExerciseId, combination.variantName, combination.implement].map(normalizeRoutineLabel);
        variant = { ...combination, variantId: "combo-" + createHash("sha256").update(JSON.stringify(code)).digest("hex").slice(0, 32) };
        resolved.set(baseExerciseId, { ...exercise, scope: "gym", variants: [...exercise.variants, variant] });
        changed.add(baseExerciseId);
      }
      if (!variant) throw new RequestError(400, "Seleccioná una variante válida para cada ejercicio.");
      const key = `${baseExerciseId}:${variant.variantId}`;
      if (combinations.has(key)) throw new RequestError(400, "La misma combinación de ejercicio y variante aparece dos veces.");
      combinations.add(key);
      const previous = assigned?.find((entry) => entry.baseExerciseId === baseExerciseId && entry.defaultVariantId === variant.variantId);
      const slotId = (many.get(baseExerciseId) ?? 0) > 1 ? previous?.slotId ?? randomUUID() : previous?.slotId;
      return {
        ...fields, baseExerciseId, defaultVariantId: variant.variantId, ...(slotId ? { slotId } : {}),
        restSeconds: fields.restSeconds ?? previous?.restSeconds ?? defaultRest(exercise.name, exercise.categories),
      };
    });
    for (const baseExerciseId of changed) {
      const index = ids.indexOf(baseExerciseId);
      const local = catalog[index * 2 + 1];
      const exercise = resolved.get(baseExerciseId)!;
      if (local.exists && local.get("variantIds")) {
        tx.update(local.ref, { variants: exercise.variants.map(({ variantName }) => variantName),
          variantIds: exercise.variants.map(({ variantId }) => variantId), variantDetails: exercise.variants });
      } else {
        tx.set(local.ref, exercise, { merge: true });
      }
    }
    const savedIcon = icon ?? current.get("icon");
    const nextRoutine = {
      id: ref.id, userId, routineName,
      ...(savedIcon ? { icon: savedIcon } : {}),
      ...(current.exists ? (current.get("createdBy") ? { createdBy: current.get("createdBy") } : {}) : { createdBy: actor.uid }),
      ...(editableBy ?? current.get("editableBy") ? { editableBy: editableBy ?? current.get("editableBy") } : {}),
      exercises: rows.map((row) => {
        const { createdBy: _, ...exerciseSnapshot } = resolved.get(row.baseExerciseId)!;
        return { ...row, nameSnapshot: exerciseSnapshot.name, exerciseSnapshot };
      }),
    } satisfies Routine;
    tx.set(ref, firestoreSafe(nextRoutine));
    if (activeWorkoutRef && activeWorkoutDoc?.exists && activeWorkoutDoc.get("finished") !== true) {
      const live = activeWorkoutDoc.data() as { series?: Array<{ exerciseId: string; slotId?: string; weight?: number; reps?: number }>; exercises?: unknown[]; revision?: number };
      const liveSeries = live.series ?? [];
      const currentKeys = new Set(rows.map((row) => `${row.baseExerciseId}/${row.slotId ?? ""}`));
      const retainedSeries = liveSeries.filter((set) => currentKeys.has(`${set.exerciseId}/${set.slotId ?? ""}`)
        || Number(set.weight) > 0 || Number(set.reps) > 0);
      tx.update(activeWorkoutRef, {
        routineSnapshot: firestoreSafe(nextRoutine), series: retainedSeries, exercises: live.exercises ?? [],
        revision: (live.revision ?? 0) + 1, updatedAt: Timestamp.now(),
      });
    }
  });
  return { id: ref.id };
}

export async function deleteRoutine(gymId: string, id: string, userId: string, role: StaffRole) {
  const routine = gymCollection(gymId, "routines").doc(id);
  await db().runTransaction(async (tx) => {
    const refs = [routine, gymCollection(gymId, "users").doc(userId)];
    if (role === "instructor") refs.push(gymCollection(gymId, "attendanceLogs").doc(`${userId}_${gymDate()}`));
    const [entry, member, today] = await tx.getAll(...refs);
    if (!member.exists || typeof member.get("loginId") !== "string" || member.get("archived") === true || (today && !today.exists)) {
      throw new RequestError(403, "Este socio no está disponible para tu rol.");
    }
    if (entry.exists && entry.get("userId") !== userId) throw new RequestError(404, "Rutina inexistente.");
    if (entry.exists) tx.delete(routine);
  });
  return { id };
}
