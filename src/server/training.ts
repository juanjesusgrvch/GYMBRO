import { defaultGymId } from "@/lib/access";
import { variantLabel } from "@/lib/exercise-search";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type {
  RecordedSet, Routine, TrainingData, VariantProgress, WorkoutLog, WorkoutSet,
} from "@/lib/models";
import { nextRecord } from "@/lib/rules";
import { seriesUnit } from "@/lib/routine-options";
import { RequestError } from "./errors";
import { exerciseRefs, readExercise } from "./exercises";
import { db } from "./firebase";
import { gymCollection } from "./gyms";

import { allowsWeight, completedExerciseSets } from "@/lib/workout-sets";
import type { WorkoutHistoryPage } from "@/lib/models";

type StoredWorkout = WorkoutLog<Timestamp> & { routineSnapshot: Routine; lastSaveKey?: string; closedByRole?: string; closedReason?: "completed" | "replaced_by_staff"; startedByRole?: string };
type SeriesInput = RecordedSet & { workoutId: string; index: number };
type LiveMeta = { alreadyActive: boolean; ownerUid: string; ownerRole: string; canEdit: boolean };

function isoDate(value: unknown) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
  throw new RequestError(409, "El entrenamiento guardado no tiene una fecha válida.");
}

function serializeWorkout({ date, updatedAt, routineSnapshot: _, lastSaveKey: _key, ...workout }: StoredWorkout): WorkoutLog {
  return { ...workout, date: isoDate(date), ...(updatedAt ? { updatedAt: isoDate(updatedAt) } : {}) };
}

function activeWorkout(uid: string, routineId: string, gymId: string) {
  return gymCollection(gymId, "activeWorkouts").doc(uid);
}

export type WorkoutPatch =
  | { type: "set-series-field"; itemId: string; seriesIndex: number; field: "weight" | "reps" | "completed"; value: number | boolean }
  | { type: "add-series"; itemId: string; weight?: number; reps?: number; variantId?: string }
  | { type: "remove-series"; itemId: string; seriesIndex: number }
  | { type: "set-variant"; itemId: string; variantId: string; implement: string }
  | { type: "replace-exercise"; itemId: string; exerciseId: string; variantId?: string; implement?: string }
  | { type: "remove-exercise"; itemId: string }
  | { type: "add-exercise"; exerciseId: string; variantId?: string; implement?: string };

export async function activeRoutineIds(gymId = defaultGymId): Promise<Record<string, string>> {
  const snapshot = await gymCollection(gymId, "activeWorkouts").get();
  return Object.fromEntries(snapshot.docs.flatMap((doc) => {
    const userId = doc.get("userId");
    const routineId = doc.get("routineId");
    return typeof userId === "string" && typeof routineId === "string" ? [[userId, routineId]] : [];
  }));
}

export async function startWorkout(uid: string, routineId: string, gymId = defaultGymId, actorUid = uid, actorRole = actorUid === uid ? "member" : "instructor", forceReplace = false): Promise<TrainingData | { conflict: true; activeWorkout: WorkoutLog }> {
  const store = db();
  const active = activeWorkout(uid, routineId, gymId);
  const routineRef = gymCollection(gymId, "routines").doc(routineId);
  const workouts = gymCollection(gymId, "workoutLogs");
  const fresh = workouts.doc();
  const workout = await store.runTransaction(async (tx) => {
    let replacedWorkoutRef;
    let replacedActiveRef;
    let replacedRevision = 0;
    const existingActives = await tx.get(gymCollection(gymId, "activeWorkouts").where("userId", "==", uid).limit(10));
    for (const existingActive of existingActives.docs) {
      const existingId = existingActive.get("workoutId") as string | undefined;
      if (!existingId) continue;
      const existing = (await tx.get(workouts.doc(existingId))).data() as StoredWorkout | undefined;
      if (!existing || existing.finished || existing.userId !== uid) continue;
      const ownerUid = (existingActive.get("ownerUid") ?? existingActive.get("editorUid") ?? uid) as string;
      const ownerRole = (existingActive.get("ownerRole") ?? (ownerUid === uid ? "member" : "instructor")) as string;
      if (existing.routineId !== routineId && actorUid !== uid && !forceReplace) {
        return { conflict: true as const, activeWorkout: serializeWorkout(existing) };
      }
      if (existing.routineId !== routineId && actorUid !== uid && forceReplace) {
        replacedWorkoutRef = workouts.doc(existingId);
        replacedActiveRef = existingActive.ref;
        replacedRevision = existing.revision ?? 0;
        continue;
      }
      return Object.assign(existing, { __live: { alreadyActive: true, ownerUid, ownerRole, canEdit: ownerUid === actorUid } satisfies LiveMeta });
    }
    const [routineDoc, activeDoc] = await tx.getAll(routineRef, active);
    const routine = routineDoc.data() as Routine | undefined;
    if (!routine || routine.userId !== uid) throw new RequestError(404, "Rutina inexistente.");
    if (activeDoc.exists) {
      const current = (await tx.get(workouts.doc(activeDoc.get("workoutId")))).data() as StoredWorkout | undefined;
      if (current && !current.finished && current.userId === uid) {
        if ((activeDoc.get("editorUid") ?? uid) !== actorUid) throw new RequestError(409, "Este entrenamiento ya está abierto por otra persona.");
        return current;
      }
    }
    if (replacedWorkoutRef) tx.update(replacedWorkoutRef, { finished: true, closedByRole: actorRole, closedReason: "replaced_by_staff", revision: replacedRevision + 1, updatedAt: Timestamp.now() });
    if (replacedActiveRef) tx.delete(replacedActiveRef);
    const next: StoredWorkout = {
      id: fresh.id, userId: uid, routineId, date: Timestamp.now(), exercises: [],
      series: [], finished: false, revision: 1, routineSnapshot: routine,
    };
    tx.create(fresh, next);
    tx.set(active, { workoutId: fresh.id, sessionId: fresh.id, status: "active", revision: 1, routineName: routine.routineName,
      ownerUid: actorUid, ownerRole: actorRole, editorUid: actorUid, userId: uid, routineId, startedByRole: actorRole, updatedAt: Date.now() });
    return next;
  });

  if ("conflict" in workout) return workout;
  return trainingData(workout, gymId, (workout as StoredWorkout & { __live?: LiveMeta }).__live);
}

async function trainingData(workout: StoredWorkout, gymId: string, live?: LiveMeta): Promise<TrainingData> {
  if (!workout.routineSnapshot?.exercises || !Array.isArray(workout.series)) {
    throw new RequestError(409, "El entrenamiento guardado no es compatible con esta versión. Iniciá una nueva sesión.");
  }
  const assigned = workout.routineSnapshot.exercises;
  const unique = [...new Map(assigned.map((item) => [item.baseExerciseId, item])).values()];
  const refs = unique.flatMap(({ baseExerciseId }) => exerciseRefs(baseExerciseId, gymId));
  const records = refs.length ? await db().getAll(...refs) : [];
  const exercises = unique.map((item, index) => {
    const current = readExercise(records[index * 2], records[index * 2 + 1]);
    const exercise = current ?? item.exerciseSnapshot;
    if (!exercise) throw new RequestError(409, "Hay un ejercicio que ya no está disponible.");
    const { createdBy: _, ...details } = exercise;
    const known = new Set(details.variants.map(({ variantId }) => variantId));
    return { ...details, variants: [...details.variants, ...(item.exerciseSnapshot?.variants.filter(({ variantId }) => !known.has(variantId)) ?? [])] };
  });
  return { routine: workout.routineSnapshot, exercises, workout: serializeWorkout(workout), ...(live ? { live } : {}) };
}

export async function workoutRecord(uid: string, workoutId: string, gymId: string) {
  const doc = await gymCollection(gymId, "workoutLogs").doc(workoutId).get();
  const workout = doc.data() as StoredWorkout | undefined;
  if (!workout || workout.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");
  return trainingData(workout, gymId);
}

export async function resumeWorkout(uid: string, routineId: string, gymId: string, actorUid = uid) {
  const active = await activeWorkout(uid, routineId, gymId).get();
  if (!active.exists) return null;
  const workoutId = active.get("workoutId");
  if (typeof workoutId !== "string" || !workoutId) return null;
  const snapshot = await gymCollection(gymId, "workoutLogs").doc(workoutId).get();
  const workout = snapshot.data() as StoredWorkout | undefined;
  if (!workout || workout.userId !== uid || workout.finished) return null;
  const ownerUid = (active.get("ownerUid") ?? active.get("editorUid") ?? uid) as string;
  return trainingData(workout, gymId, {
    alreadyActive: true, ownerUid, ownerRole: (active.get("ownerRole") ?? "member") as string, canEdit: ownerUid === actorUid,
  });
}

export async function resumeAnyWorkout(uid: string, gymId: string, actorUid = uid) {
  const snapshot = await gymCollection(gymId, "activeWorkouts").where("userId", "==", uid).limit(10).get();
  for (const doc of snapshot.docs) {
    const workoutId = doc.get("workoutId") as string | undefined;
    if (!workoutId) continue;
    const snapshot = await gymCollection(gymId, "workoutLogs").doc(workoutId).get();
    const workout = snapshot.data() as StoredWorkout | undefined;
    if (workout && workout.userId === uid && !workout.finished) {
      const ownerUid = (doc.get("ownerUid") ?? doc.get("editorUid") ?? uid) as string;
      return trainingData(workout, gymId, {
        alreadyActive: true, ownerUid, ownerRole: (doc.get("ownerRole") ?? "member") as string, canEdit: ownerUid === actorUid,
      });
    }
  }
  return null;
}

function sessionView(workout: StoredWorkout, active: FirebaseFirestore.DocumentSnapshot) {
  const routineItems = workout.routineSnapshot.exercises;
  return {
    sessionId: (active.get("sessionId") as string | undefined) ?? workout.id,
    routineId: workout.routineId, routineName: workout.routineSnapshot.routineName,
    status: workout.finished ? "finished" : "active", revision: workout.revision ?? 1,
    startedByRole: (active.get("startedByRole") as string | undefined) ?? "client",
    exercises: routineItems.map((item) => {
      const itemId = item.slotId ?? item.baseExerciseId;
      const rows = workout.series.filter((set) => set.exerciseId === item.baseExerciseId && set.slotId === item.slotId);
      return { itemId, exerciseId: item.baseExerciseId, variantId: rows[0]?.variantId ?? item.defaultVariantId,
        implement: rows[0]?.variantId ?? item.defaultVariantId,
        series: rows.map((set, index) => ({ id: `${itemId}-${index}`, weight: set.weight, reps: set.reps, completed: true })) };
    }),
    updatedAt: typeof workout.updatedAt === "string" ? Date.parse(workout.updatedAt) : Date.now(),
  };
}

async function readActiveWorkout(uid: string, gymId: string, sinceRevision?: number, isStaff = false) {
  const activeRef = activeWorkout(uid, "", gymId);
  const activeDoc = await activeRef.get();
  if (!activeDoc.exists || activeDoc.get("status") === "finished") return { state: { active: null } as const };

  const now = Date.now();
  const staffWatchingUntil = Number(activeDoc.get("staffWatchingUntil") ?? 0);
  if (isStaff && staffWatchingUntil < now + 5000) {
    await activeRef.update({ staffWatchingUntil: now + 15000 });
  }
  const collaborative = isStaff || staffWatchingUntil > now;
  const revision = Number(activeDoc.get("revision") ?? 1);
  if (sinceRevision !== undefined && revision === sinceRevision) {
    return { state: { unchanged: true, revision: sinceRevision, collaborative } as const };
  }

  const workoutId = activeDoc.get("workoutId") as string | undefined;
  if (!workoutId) return { state: { active: null } as const };
  const workoutDoc = await gymCollection(gymId, "workoutLogs").doc(workoutId).get();
  const workout = workoutDoc.data() as StoredWorkout | undefined;
  if (!workout || workout.finished) return { state: { active: null } as const };
  const ownerUid = (activeDoc.get("ownerUid") ?? activeDoc.get("editorUid") ?? uid) as string;
  const ownerRole = (activeDoc.get("ownerRole") ?? (ownerUid === uid ? "member" : "instructor")) as string;
  return {
    state: { unchanged: false, active: { ...sessionView(workout, activeDoc), revision }, collaborative } as const,
    workout,
    live: { alreadyActive: true, ownerUid, ownerRole, canEdit: ownerUid === uid } satisfies LiveMeta,
  };
}

export async function activeWorkoutState(uid: string, gymId: string, sinceRevision?: number, isStaff = false) {
  const snapshot = await readActiveWorkout(uid, gymId, sinceRevision, isStaff);
  return snapshot.state;
}

export async function canvasGet(uid: string, gymId: string, sinceRevision?: number, workoutId?: string, isStaff = false) {
  if (workoutId) return workoutRecord(uid, workoutId, gymId);
  const snapshot = await readActiveWorkout(uid, gymId, sinceRevision, isStaff);
  if (!snapshot.workout) return snapshot.state;
  const data = await trainingData(snapshot.workout, gymId, snapshot.live);
  return { ...data, ...snapshot.state };
}

export async function canvasStart(uid: string, routineId: string, gymId: string, actorUid: string, actorRole: string, forceReplace = false) {
  return startWorkout(uid, routineId, gymId, actorUid, actorRole, forceReplace);
}

export async function canvasPatch(uid: string, sessionId: string, op: WorkoutPatch, gymId: string, actorUid: string) {
  return patchWorkout(uid, sessionId, op, gymId, actorUid);
}

export async function canvasFinish(uid: string, sessionId: string, gymId: string, actorUid: string, actorRole: string) {
  const active = await activeWorkout(uid, "", gymId).get();
  const workoutId = active.get("workoutId") as string | undefined;
  if (active.get("sessionId") !== sessionId || !workoutId) return { alreadyFinished: true };
  return finishWorkout(uid, workoutId, gymId, actorUid, actorRole);
}

export async function patchWorkout(uid: string, sessionId: string, op: WorkoutPatch, gymId: string, actorUid = uid) {
  const activeRef = activeWorkout(uid, "", gymId);
  return db().runTransaction(async (tx) => {
    const activeDoc = await tx.get(activeRef);
    const workoutId = activeDoc.get("workoutId") as string | undefined;
    const ref = workoutId ? gymCollection(gymId, "workoutLogs").doc(workoutId) : null;
    const workoutDoc = ref ? await tx.get(ref) : null;
    const workout = workoutDoc?.data() as StoredWorkout | undefined;
    if (!activeDoc.exists || activeDoc.get("status") === "finished" || activeDoc.get("sessionId") !== sessionId || !ref || !workout) {
      return { alreadyFinished: true } as const;
    }
    if (workout.finished) return { alreadyFinished: true } as const;
    if (op.type === "add-exercise") {
      const [global, legacy] = await tx.getAll(...exerciseRefs(op.exerciseId, gymId));
      const exercise = readExercise(global, legacy);
      if (!exercise) throw new RequestError(404, "Ejercicio inexistente en el catálogo.");
      const variant = exercise.variants.find((entry) => entry.variantId === op.variantId) ?? exercise.variants[0];
      workout.routineSnapshot.exercises.push({ baseExerciseId: exercise.id, defaultVariantId: variant.variantId,
        nameSnapshot: exercise.name, targetSets: 1, exerciseSnapshot: exercise });
      const nextRevision = (workout.revision ?? 1) + 1;
      const updatedAt = Timestamp.now();
      workout.revision = nextRevision; workout.updatedAt = updatedAt;
      tx.update(ref, { routineSnapshot: workout.routineSnapshot, revision: nextRevision, updatedAt });
      tx.update(activeRef, { revision: nextRevision, updatedAt: Date.now() });
      return { revision: nextRevision, active: sessionView(workout, activeDoc) };
    }
    let catalogExercise;
    if (op.type === "replace-exercise") {
      const [global, legacy] = await tx.getAll(...exerciseRefs(op.exerciseId, gymId));
      catalogExercise = readExercise(global, legacy);
      if (!catalogExercise) throw new RequestError(404, "Ejercicio inexistente en el catálogo.");
    }
    const item = workout.routineSnapshot.exercises.find((entry) => (entry.slotId ?? entry.baseExerciseId) === op.itemId);
    if (!item) throw new RequestError(404, "Ejercicio inexistente en la sesión.");
    const rows = workout.series.filter((set) => set.exerciseId === item.baseExerciseId && set.slotId === item.slotId);
    if (op.type === "set-series-field") {
      while (rows.length <= op.seriesIndex) {
        const row = {
          exerciseId: item.baseExerciseId,
          ...(item.slotId ? { slotId: item.slotId } : {}),
          variantId: rows[0]?.variantId ?? item.defaultVariantId,
          weight: 0,
          reps: 0,
        };
        workout.series.push(row);
        rows.push(row);
      }
      const row = rows[op.seriesIndex];
      if (op.field === "weight") {
        const weight = Number(op.value);
        row.weight = Number.isFinite(weight) ? weight : 0;
      } else if (op.field === "reps") {
        const reps = Number(op.value);
        row.reps = Number.isFinite(reps) ? Math.max(0, Math.trunc(reps)) : 0;
      }
      else (row as WorkoutSet & { completed?: boolean }).completed = Boolean(op.value);
    } else if (op.type === "add-series") {
      const prev = rows.at(-1);
      workout.series.push({
        exerciseId: item.baseExerciseId,
        ...(item.slotId ? { slotId: item.slotId } : {}),
        variantId: op.variantId ?? prev?.variantId ?? item.defaultVariantId,
        weight: op.weight ?? prev?.weight ?? 0,
        reps: op.reps ?? prev?.reps ?? 0,
      });
    } else if (op.type === "remove-series") {
      const target = rows[op.seriesIndex];
      const index = target ? workout.series.indexOf(target) : -1;
      if (index >= 0) workout.series.splice(index, 1);
    } else if (op.type === "set-variant") {
      item.defaultVariantId = op.variantId;
      for (const set of workout.series) if (set.exerciseId === item.baseExerciseId && set.slotId === item.slotId) set.variantId = op.variantId;
    } else if (op.type === "replace-exercise") {
      const index = workout.routineSnapshot.exercises.indexOf(item);
      const variant = catalogExercise!.variants.find((entry) => entry.variantId === op.variantId) ?? catalogExercise!.variants[0];
      workout.series = workout.series.map((set) => set.exerciseId === item.baseExerciseId && set.slotId === item.slotId
        ? { ...set, exerciseId: catalogExercise!.id, variantId: variant.variantId } : set);
      workout.routineSnapshot.exercises[index] = { ...item, baseExerciseId: catalogExercise!.id, defaultVariantId: variant.variantId,
        nameSnapshot: catalogExercise!.name, exerciseSnapshot: catalogExercise! };
    } else if (op.type === "remove-exercise") {
      workout.routineSnapshot.exercises = workout.routineSnapshot.exercises.filter((entry) => entry !== item);
      workout.series = workout.series.filter((set) => set.exerciseId !== item.baseExerciseId || set.slotId !== item.slotId);
    }
    const nextRevision = (workout.revision ?? 1) + 1;
    const updatedAt = Timestamp.now();
    workout.revision = nextRevision; workout.updatedAt = updatedAt;
    tx.update(ref, { routineSnapshot: workout.routineSnapshot, series: workout.series, revision: nextRevision, updatedAt });
    tx.update(activeRef, { revision: nextRevision, updatedAt: Date.now() });
    return { revision: nextRevision, active: sessionView(workout, activeDoc) };
  });
}

export async function cancelWorkout(uid: string, routineId: string, gymId: string, options: { actorUid?: string; actorRole?: string; workoutId?: string } = {}) {
  const active = activeWorkout(uid, routineId, gymId);
  await db().runTransaction(async (tx) => {
    const activeDoc = await tx.get(active);
    if (!activeDoc.exists) return;
    const workoutId = activeDoc.get("workoutId") as string | undefined;
    if (options.workoutId && workoutId !== options.workoutId) throw new RequestError(409, "El entrenamiento activo cambió. Actualizá el Canvas e intentá de nuevo.");
    if (options.actorUid && options.actorUid !== uid && !["dev", "admin", "instructor"].includes(options.actorRole ?? "")) {
      throw new RequestError(403, "No tenés permisos para cancelar este entrenamiento.");
    }
    if (workoutId) tx.delete(gymCollection(gymId, "workoutLogs").doc(workoutId));
    tx.delete(active);
  });
  return { cancelled: true };
}

export async function completedWorkouts(uid: string, gymId: string) {
  const docs = await gymCollection(gymId, "workoutLogs").where("userId", "==", uid).where("finished", "==", true).get();
  return docs.docs.map((doc) => doc.data() as StoredWorkout)
    .sort((a, b) => b.date.toMillis() - a.date.toMillis() || b.id.localeCompare(a.id));
}

export async function workoutExerciseIds(uid: string, gymId: string) {
  const workouts = await completedWorkouts(uid, gymId);
  return [...new Set(workouts.flatMap((workout) => workout.routineSnapshot.exercises.map(({ baseExerciseId }) => baseExerciseId)))];
}

export async function workoutHistory(uid: string, gymId: string, page: number, exerciseId?: string, variantId?: string): Promise<WorkoutHistoryPage> {
  const workouts = await completedWorkouts(uid, gymId);
  let latest: WorkoutSet | null = null;
  let best: WorkoutSet | null = null;
  const rows = workouts.flatMap((workout) => {
    const allSets = exerciseId ? completedExerciseSets(workout.routineSnapshot, workout.series).filter((set) =>
      set.exerciseId === exerciseId && (!variantId || set.variantId === variantId)) : [];
    const sets = exerciseId ? workout.routineSnapshot.exercises
      .filter((item) => item.baseExerciseId === exerciseId && (!variantId || item.defaultVariantId === variantId
        || workout.series.some((set) => set.exerciseId === exerciseId && set.slotId === item.slotId && set.variantId === variantId)))
      .flatMap((item) => {
        const actual = workout.series.filter((set) => set.exerciseId === exerciseId && set.slotId === item.slotId
          && (!variantId || set.variantId === variantId));
        const chosenVariant = variantId ?? actual[0]?.variantId ?? item.defaultVariantId;
        return [...actual, ...Array.from({ length: Math.max(0, item.targetSets - actual.length) }, () => ({
          exerciseId, variantId: chosenVariant, ...(item.slotId ? { slotId: item.slotId } : {}), incomplete: true as const,
        }))];
      }) : [];
    if (exerciseId && !sets.length) return [];
    if (allSets.length) latest ??= allSets.at(-1)!;
    for (const set of allSets) best = nextRecord(best, set);
    return [{ id: workout.id, date: workout.date.toDate().toISOString(), routineName: workout.routineSnapshot.routineName, sets }];
  });
  const pageCount = Math.max(1, Math.ceil(rows.length / 10));
  const current = Math.min(page, pageCount);
  return { rows: rows.slice((current - 1) * 10, current * 10), page: current, pageCount, total: rows.length, latest, best };
}

export async function saveWorkoutRecord(uid: string, { workoutId, rows, revision, saveKey }: {
  workoutId: string; rows: RecordedSet[]; revision: number; saveKey: string;
}, gymId: string, _staff: boolean, actorUid = uid) {
  const ref = gymCollection(gymId, "workoutLogs").doc(workoutId);
  return db().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    const log = doc.data() as StoredWorkout | undefined;
    if (!log || log.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");
    if (log.lastSaveKey === saveKey) return serializeWorkout(log);
    if (log.finished && (log.revision ?? 0) !== revision) revision = log.revision ?? revision;
    if ((log.revision ?? 0) !== revision) throw new RequestError(409, "El registro cambió. Cerralo y volvé a abrirlo para ver los cambios.");
    const active = activeWorkout(uid, log.routineId, gymId);
    const activeDoc = log.finished ? null : await tx.get(active);
    if (activeDoc?.exists && (activeDoc.get("editorUid") ?? uid) !== actorUid) throw new RequestError(409, "Otra persona está registrando este entrenamiento.");
    const unique = [...new Set(log.routineSnapshot.exercises.map(({ baseExerciseId }) => baseExerciseId))];
    const docs = await tx.getAll(...unique.flatMap((id) => exerciseRefs(id, gymId)));
    const counts = new Map<string, number>();
    const groups = new Map<string, StoredWorkout["exercises"][number]>();
    const series = rows.map(({ exerciseId, variantId, slotId, weight, reps }) => {
      const item = log.routineSnapshot.exercises.find((entry) => entry.baseExerciseId === exerciseId && entry.slotId === slotId);
      const index = unique.indexOf(exerciseId);
      const current = item && readExercise(docs[index * 2], docs[index * 2 + 1]);
      const exercise = current ?? item?.exerciseSnapshot;
      const variant = exercise?.variants.find((entry) => entry.variantId === variantId)
        ?? item?.exerciseSnapshot?.variants.find((entry) => entry.variantId === variantId);
      const slot = slotId ?? exerciseId;
      const count = (counts.get(slot) ?? 0) + 1;
      if (!item || !exercise || !variant || count > 40) throw new RequestError(400, "Revisá las series y las variantes de la rutina.");
      counts.set(slot, count);
      const unit = seriesUnit(item.setGoal);
      const set = { weight: allowsWeight(exercise, variant) ? weight : 0, reps, ...(unit ? { unit } : {}) };
      const key = `${slot}/${variantId}`;
      const group = groups.get(key) ?? { exerciseId, variantId, variantNameSnapshot: variantLabel(variant),
        ...(slotId ? { slotId } : {}), sets: [] };
      group.sets.push(set);
      groups.set(key, group);
      return { exerciseId, variantId, ...(slotId ? { slotId } : {}), ...set };
    });
    const fields = { series, exercises: [...groups.values()], finished: true, revision: Math.max(log.revision ?? 0, revision) + 1, lastSaveKey: saveKey, updatedAt: Timestamp.now() };
    if (activeDoc?.get("workoutId") === workoutId) tx.delete(active);
    tx.update(ref, fields);
    return serializeWorkout({ ...log, ...fields });
  });
}

export async function saveCollaborativeWorkoutRecord(uid: string, input: {
  workoutId: string; rows: RecordedSet[]; revision: number; saveKey: string; editFinished?: boolean;
  replacements?: { itemId: string; exerciseId: string; variantId?: string }[];
}, gymId: string) {
  const ref = gymCollection(gymId, "workoutLogs").doc(input.workoutId);
  return db().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    const log = doc.data() as StoredWorkout | undefined;
    if (!log || log.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");
    if (log.finished && !input.editFinished) return { ...serializeWorkout(log), alreadyFinished: true };
    if (log.finished && log.lastSaveKey === input.saveKey) return serializeWorkout(log);

    if (log.finished && input.editFinished) {
      const replacementEntries = input.replacements ?? [];
      const replacementMap = new Map(replacementEntries.map((replacement) => [replacement.itemId, replacement]));
      if (replacementMap.size !== replacementEntries.length) throw new RequestError(400, "Hay ejercicios repetidos en los cambios.");

      const exerciseIds = [...new Set(replacementEntries.map(({ exerciseId }) => exerciseId))];
      const references = exerciseIds.flatMap((exerciseId) => exerciseRefs(exerciseId, gymId));
      const exerciseRecords = references.length ? await tx.getAll(...references) : [];
      const catalog = new Map(exerciseIds.map((exerciseId, index) => {
        const exercise = readExercise(exerciseRecords[index * 2], exerciseRecords[index * 2 + 1]);
        if (!exercise) throw new RequestError(404, "Ejercicio inexistente en el catálogo.");
        return [exerciseId, exercise] as const;
      }));
      const applied = new Set<string>();
      const routineSnapshot: Routine = {
        ...log.routineSnapshot,
        exercises: log.routineSnapshot.exercises.map((item) => {
          const itemId = item.slotId ?? item.baseExerciseId;
          const replacement = replacementMap.get(itemId);
          if (!replacement) return item;
          const exercise = catalog.get(replacement.exerciseId)!;
          const variant = exercise.variants.find(({ variantId }) => variantId === replacement.variantId) ?? exercise.variants[0];
          if (!variant) throw new RequestError(400, "El ejercicio elegido no tiene variantes disponibles.");
          applied.add(itemId);
          return {
            ...item,
            baseExerciseId: exercise.id,
            nameSnapshot: exercise.name,
            defaultVariantId: variant.variantId,
            exerciseSnapshot: exercise,
          };
        }),
      };
      if (applied.size !== replacementMap.size) throw new RequestError(400, "No encontramos uno de los ejercicios del registro.");

      const groups = new Map<string, StoredWorkout["exercises"][number]>();
      const series = input.rows.map((row) => {
        const routineItem = routineSnapshot.exercises.find((item) =>
          item.baseExerciseId === row.exerciseId && item.slotId === row.slotId);
        if (!routineItem) throw new RequestError(400, "Revisá las series y las variantes de la rutina.");
        const variant = routineItem.exerciseSnapshot?.variants.find((entry) => entry.variantId === row.variantId);
        if (!variant) throw new RequestError(400, "Revisá las series y las variantes de la rutina.");
        if (!Number.isInteger(row.reps) || row.reps < 1 || row.reps > 1000) {
          throw new RequestError(400, "Ingresá una cantidad válida de repeticiones.");
        }
        const weight = Number.isFinite(row.weight) ? row.weight : 0;
        const unit = seriesUnit(routineItem.setGoal);
        const set = { weight, reps: row.reps, ...(unit ? { unit } : {}) };
        const groupKey = JSON.stringify([row.exerciseId, row.slotId ?? "", row.variantId]);
        const group = groups.get(groupKey) ?? {
          exerciseId: row.exerciseId, variantId: row.variantId,
          variantNameSnapshot: variantLabel(variant), ...(row.slotId ? { slotId: row.slotId } : {}), sets: [],
        };
        group.sets.push(set);
        groups.set(groupKey, group);
        return { exerciseId: row.exerciseId, variantId: row.variantId, ...(row.slotId ? { slotId: row.slotId } : {}), ...set };
      });
      const updatedAt = Timestamp.now();
      const fields = {
        routineSnapshot, series, exercises: [...groups.values()], finished: true,
        revision: (log.revision ?? 0) + 1, lastSaveKey: input.saveKey, updatedAt,
      };
      tx.update(ref, fields);
      return serializeWorkout({ ...log, ...fields });
    }
    const groups = new Map<string, StoredWorkout["exercises"][number]>();
    const series = input.rows.map((row) => {
      const routineItem = log.routineSnapshot.exercises.find((item) =>
        item.baseExerciseId === row.exerciseId && item.slotId === row.slotId);
      if (!routineItem) throw new RequestError(400, "RevisÃ¡ las series y las variantes de la rutina.");
      const weight = Number.isFinite(row.weight) ? row.weight : 0;
      const unit = seriesUnit(routineItem.setGoal);
      const set = { weight, reps: row.reps, ...(unit ? { unit } : {}) };
      const groupKey = JSON.stringify([row.exerciseId, row.slotId ?? "", row.variantId]);
      const variant = routineItem.exerciseSnapshot?.variants.find((entry) => entry.variantId === row.variantId);
      const group = groups.get(groupKey) ?? {
        exerciseId: row.exerciseId,
        variantId: row.variantId,
        variantNameSnapshot: variant ? variantLabel(variant) : row.variantId,
        ...(row.slotId ? { slotId: row.slotId } : {}),
        sets: [],
      };
      group.sets.push(set);
      groups.set(groupKey, group);
      return {
        exerciseId: row.exerciseId,
        variantId: row.variantId,
        ...(row.slotId ? { slotId: row.slotId } : {}),
        ...set,
      };
    });
    const updatedAt = Timestamp.now();
    const fields = { series, exercises: [...groups.values()], finished: true, revision: Math.max(log.revision ?? 0, input.revision) + 1, lastSaveKey: input.saveKey, updatedAt };
    const active = activeWorkout(uid, log.routineId, gymId);
    const activeDoc = await tx.get(active);
    if (activeDoc.exists && activeDoc.get("workoutId") === input.workoutId) tx.delete(active);
    tx.update(ref, fields);
    return serializeWorkout({ ...log, ...fields });
  });
}

function progressRef(uid: string, exerciseId: string, variantId: string, gymId: string) {
  return gymCollection(gymId, "users").doc(uid).collection("variantProgress").doc(`${exerciseId}_${variantId}`);
}

export async function getProgress(
  uid: string, exerciseId: string, variantId: string, workoutId: string, gymId = defaultGymId, includeHistory = false
): Promise<VariantProgress> {
  const log = await gymCollection(gymId, "workoutLogs").doc(workoutId).get();
  const workout = log.data() as StoredWorkout | undefined;
  if (!workout || workout.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");

  const assigned = workout.routineSnapshot.exercises.find((item) => item.baseExerciseId === exerciseId);
  if (!assigned) throw new RequestError(404, "Ejercicio inexistente en esta rutina.");

  const [global, legacy] = await db().getAll(...exerciseRefs(exerciseId, gymId));
  const exercise = readExercise(global, legacy) ?? assigned.exerciseSnapshot;
  if (!exercise?.variants.some((variant) => variant.variantId === variantId)) {
    throw new RequestError(404, "Variante inexistente en esta rutina.");
  }

  const ref = progressRef(uid, exerciseId, variantId, gymId);
  const [summary, recent] = await Promise.all([
    ref.get(),
    ref.collection("sessions").orderBy("updatedAt", "desc").limit(includeHistory ? 11 : 2).get(),
  ]);
  const past = recent.docs.filter((doc) => doc.id !== workoutId);
  return {
    last: past[0]?.get("last") as WorkoutSet | undefined ?? null,
    record: summary.get("record") as WorkoutSet | undefined ?? null,
    ...(includeHistory ? { history: past.slice(0, 10).map((doc) => ({
      date: (doc.get("updatedAt") as Timestamp | undefined)?.toDate().toISOString() ?? null,
      sets: ((doc.get("sets") ?? [doc.get("last")]) as (WorkoutSet | undefined)[]).flatMap((set) =>
        set ? [{ weight: set.weight, reps: set.reps, ...(set.unit ? { unit: set.unit } : {}) }] : []),
    })) } : {}),
  };
}

export async function saveSeries(uid: string, input: SeriesInput, gymId = defaultGymId, actorUid = uid): Promise<WorkoutLog & { alreadyFinished?: boolean }> {
  const { workoutId, exerciseId, variantId, weight, reps, index, slotId } = input;
  const store = db();
  const workoutRef = gymCollection(gymId, "workoutLogs").doc(workoutId);
  const refs = exerciseRefs(exerciseId, gymId);
  const progress = progressRef(uid, exerciseId, variantId, gymId);
  const session = progress.collection("sessions").doc(workoutId);
  return store.runTransaction(async (tx) => {
    const [log, global, legacy, summary] = await tx.getAll(workoutRef, ...refs, progress);
    const workout = log.data() as StoredWorkout | undefined;
    if (!workout || workout.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");
    const activeDoc = await tx.get(activeWorkout(uid, workout.routineId, gymId));
    const ownerUid = (activeDoc.get("ownerUid") ?? activeDoc.get("editorUid") ?? uid) as string;
    if (!activeDoc.exists || activeDoc.get("workoutId") !== workoutId) {
      throw new RequestError(409, "Esta sesiÃ³n estÃ¡ siendo registrada por otra persona. EstÃ¡s en modo observaciÃ³n.");
    }

    const candidates = workout.routineSnapshot.exercises.filter((item) => item.baseExerciseId === exerciseId);
    const target = slotId ? candidates.find((item) => item.slotId === slotId)
      : candidates.length === 1 ? candidates[0] : candidates.find((item) => item.defaultVariantId === variantId);
    if (workout.finished) return { ...serializeWorkout(workout), alreadyFinished: true };
    const existing = workout.series[index];
    if (existing && (existing.exerciseId !== exerciseId || existing.slotId !== target?.slotId)) {
      throw new RequestError(409, "El entrenamiento cambiÃ³. Recargalo para continuar.");
    }
    if (!existing && index !== workout.series.length) {
      throw new RequestError(409, "El entrenamiento cambió. Recargalo para continuar.");
    }
    if (target && existing?.exerciseId === exerciseId && existing.slotId === target.slotId && existing.variantId === variantId &&
        existing.weight === weight && existing.reps === reps) return serializeWorkout(workout);

    const recorded = workout.series.filter((set, position) => position !== index && set.exerciseId === exerciseId && set.slotId === target?.slotId).length;
    const variant = (readExercise(global, legacy) ?? target?.exerciseSnapshot)?.variants.find((item) => item.variantId === variantId);
    if (!target || recorded >= target.targetSets || !variant) throw new RequestError(400, "La serie no corresponde a la rutina.");

    const unit = seriesUnit(target.setGoal);
    const set: WorkoutSet = { weight, reps, ...(unit ? { unit } : {}) };
    const slot = target.slotId ? { slotId: target.slotId } : {};
    const nextSeries = { exerciseId, variantId, ...slot, ...set };
    if (existing) workout.series[index] = nextSeries;
    else workout.series.push(nextSeries);
    const groups = new Map<string, StoredWorkout["exercises"][number]>();
    for (const row of workout.series) {
      const rowVariant = (readExercise(global, legacy) ?? target.exerciseSnapshot)?.variants.find((item) => item.variantId === row.variantId);
      const groupKey = `${row.exerciseId}/${row.slotId ?? ""}/${row.variantId}`;
      const group = groups.get(groupKey) ?? {
        exerciseId: row.exerciseId, variantId: row.variantId, ...(row.slotId ? { slotId: row.slotId } : {}),
        variantNameSnapshot: rowVariant ? variantLabel(rowVariant) : row.variantId, sets: [],
      };
      group.sets.push({ weight: row.weight, reps: row.reps, ...(row.unit ? { unit: row.unit } : {}) });
      groups.set(groupKey, group);
    }
    workout.exercises = [...groups.values()];
    workout.revision = (workout.revision ?? 0) + 1;
    const updatedAt = Timestamp.now();
    workout.updatedAt = updatedAt;
    tx.update(workoutRef, { exercises: workout.exercises, series: workout.series, revision: workout.revision, updatedAt });
    tx.set(progress, {
      last: set, record: nextRecord(summary.get("record") ?? null, set), updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(session, { last: set, sets: FieldValue.arrayUnion({ ...set, index }), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return serializeWorkout(workout);
  });
}

export async function finishWorkout(uid: string, workoutId: string, gymId = defaultGymId, _actorUid = uid, actorRole = _actorUid === uid ? "member" : "instructor") {
  const store = db();
  const ref = gymCollection(gymId, "workoutLogs").doc(workoutId);
  const result = await store.runTransaction(async (tx) => {
    const log = (await tx.get(ref)).data() as StoredWorkout | undefined;
    if (!log || log.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");
    if (log.finished) return { finished: true, alreadyFinished: true };
    const active = activeWorkout(uid, log.routineId, gymId);
    const activeDoc = await tx.get(active);
    if (activeDoc.get("workoutId") === workoutId) tx.delete(active);
    tx.update(ref, { finished: true, closedByRole: actorRole, closedReason: "completed", revision: (log.revision ?? 0) + 1, updatedAt: Timestamp.now() });
    return { finished: true };
  });
  return result;
}
