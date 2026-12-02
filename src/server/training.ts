import { defaultGymId } from "@/lib/access";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type {
  Exercise, RecordedSet, Routine, TrainingData, VariantProgress, WorkoutLog, WorkoutSet,
} from "@/lib/models";
import { nextRecord } from "@/lib/rules";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection } from "./gyms";

type StoredWorkout = WorkoutLog<Timestamp> & { routineSnapshot: Routine };
type SeriesInput = RecordedSet & { workoutId: string; index: number };

function serializeWorkout({ date, routineSnapshot: _, ...workout }: StoredWorkout): WorkoutLog {
  return { ...workout, date: date.toDate().toISOString() };
}

function activeWorkout(uid: string, routineId: string, gymId: string) {
  return gymCollection(gymId, "activeWorkouts").doc(`${uid}_${routineId}`);
}

export async function startWorkout(uid: string, routineId: string, gymId = defaultGymId): Promise<TrainingData> {
  const store = db();
  const active = activeWorkout(uid, routineId, gymId);
  const routineRef = gymCollection(gymId, "routines").doc(routineId);
  const workouts = gymCollection(gymId, "workoutLogs");
  const fresh = workouts.doc();
  const workout = await store.runTransaction(async (tx) => {
    const [routineDoc, activeDoc] = await tx.getAll(routineRef, active);
    const routine = routineDoc.data() as Routine | undefined;
    if (!routine || routine.userId !== uid) throw new RequestError(404, "Rutina inexistente.");
    if (activeDoc.exists) {
      const current = (await tx.get(workouts.doc(activeDoc.get("workoutId")))).data() as StoredWorkout | undefined;
      if (current && !current.finished && current.userId === uid) return current;
    }
    const next: StoredWorkout = {
      id: fresh.id, userId: uid, routineId, date: Timestamp.now(), exercises: [],
      series: [], finished: false, routineSnapshot: routine,
    };
    tx.create(fresh, next);
    tx.set(active, { workoutId: fresh.id });
    return next;
  });

  const refs = workout.routineSnapshot.exercises.map(({ baseExerciseId }) => gymCollection(gymId, "exerciseBank").doc(baseExerciseId));
  const exercises = (await store.getAll(...refs)).map((doc) => {
    if (!doc.exists) throw new RequestError(409, "Hay un ejercicio que ya no está disponible.");
    return doc.data() as Exercise;
  });

  return { routine: workout.routineSnapshot, exercises, workout: serializeWorkout(workout) };
}

function progressRef(uid: string, exerciseId: string, variantId: string, gymId: string) {
  return gymCollection(gymId, "users").doc(uid).collection("variantProgress").doc(`${exerciseId}_${variantId}`);
}

export async function getProgress(
  uid: string, exerciseId: string, variantId: string, workoutId: string, gymId = defaultGymId
): Promise<VariantProgress> {
  const ref = progressRef(uid, exerciseId, variantId, gymId);
  const [summary, recent] = await Promise.all([
    ref.get(),
    ref.collection("sessions").orderBy("updatedAt", "desc").limit(2).get(),
  ]);
  return {
    last: recent.docs.find((doc) => doc.id !== workoutId)?.get("last") as WorkoutSet | undefined ?? null,
    record: summary.get("record") as WorkoutSet | undefined ?? null,
  };
}

export async function saveSeries(uid: string, input: SeriesInput, gymId = defaultGymId): Promise<WorkoutLog> {
  const { workoutId, exerciseId, variantId, weight, reps, index } = input;
  const store = db();
  const workoutRef = gymCollection(gymId, "workoutLogs").doc(workoutId);
  const exerciseRef = gymCollection(gymId, "exerciseBank").doc(exerciseId);
  const progress = progressRef(uid, exerciseId, variantId, gymId);
  const session = progress.collection("sessions").doc(workoutId);
  return store.runTransaction(async (tx) => {
    const [log, catalog, summary] = await tx.getAll(workoutRef, exerciseRef, progress);
    const workout = log.data() as StoredWorkout | undefined;
    if (!workout || workout.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");

    const existing = workout.series[index];
    if (existing?.exerciseId === exerciseId && existing.variantId === variantId &&
        existing.weight === weight && existing.reps === reps) return serializeWorkout(workout);
    if (workout.finished || index !== workout.series.length) {
      throw new RequestError(409, "El entrenamiento cambió. Recargalo para continuar.");
    }

    const target = workout.routineSnapshot.exercises.find((item) => item.baseExerciseId === exerciseId)?.targetSets;
    const recorded = workout.series.filter((set) => set.exerciseId === exerciseId).length;
    const variant = (catalog.data() as Exercise | undefined)?.variants.find((item) => item.variantId === variantId);
    if (!target || recorded >= target || !variant) throw new RequestError(400, "La serie no corresponde a la rutina.");

    const set = { weight, reps };
    const entry = workout.exercises.find((item) => item.exerciseId === exerciseId && item.variantId === variantId);
    if (entry) entry.sets.push(set);
    else workout.exercises.push({ exerciseId, variantId, variantNameSnapshot: variant.variantName, sets: [set] });
    workout.series.push({ exerciseId, variantId, ...set });
    tx.update(workoutRef, { exercises: workout.exercises, series: workout.series });
    tx.set(progress, {
      last: set, record: nextRecord(summary.get("record") ?? null, set), updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(session, { last: set, updatedAt: FieldValue.serverTimestamp() });
    return serializeWorkout(workout);
  });
}

export async function finishWorkout(uid: string, workoutId: string, gymId = defaultGymId) {
  const store = db();
  const ref = gymCollection(gymId, "workoutLogs").doc(workoutId);
  await store.runTransaction(async (tx) => {
    const log = (await tx.get(ref)).data() as StoredWorkout | undefined;
    if (!log || log.userId !== uid) throw new RequestError(404, "Entrenamiento inexistente.");
    if (log.finished) return;
    const active = activeWorkout(uid, log.routineId, gymId);
    const activeDoc = await tx.get(active);
    if (activeDoc.get("workoutId") === workoutId) tx.delete(active);
    tx.update(ref, { finished: true });
  });
  return { finished: true };
}
