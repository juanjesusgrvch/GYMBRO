import type { ExerciseFavorite } from "@/lib/models";
import { RequestError } from "./errors";
import { exerciseRefs, readExercise } from "./exercises";
import { db } from "./firebase";
import { gymCollection } from "./gyms";

function favoritesCollection(uid: string, gymId: string) {
  return gymCollection(gymId, "users").doc(uid).collection("exerciseFavorites");
}

async function requireMember(uid: string, gymId: string) {
  const profile = await gymCollection(gymId, "users").doc(uid).get();
  if (!profile.exists || typeof profile.get("loginId") !== "string" || profile.get("archived") === true) {
    throw new RequestError(403, "Esta operación requiere un socio activo.");
  }
}

export async function exerciseFavorites(uid: string, gymId: string): Promise<ExerciseFavorite[]> {
  await requireMember(uid, gymId);
  const snapshot = await favoritesCollection(uid, gymId).get();
  return snapshot.docs.flatMap((doc) => {
    const exerciseId = doc.get("exerciseId");
    const variantId = doc.get("variantId");
    return typeof exerciseId === "string" && typeof variantId === "string" ? [{ exerciseId, variantId }] : [];
  });
}

export async function setExerciseFavorite(uid: string, gymId: string, exerciseId: string, variantId: string, favorite: boolean) {
  await requireMember(uid, gymId);
  const refs = exerciseRefs(exerciseId, gymId);
  const records = await db().getAll(...refs);
  const exercise = readExercise(records[0], records[1]);
  if (!exercise?.variants.some((variant) => variant.variantId === variantId)) {
    throw new RequestError(400, "La variante seleccionada no existe.");
  }
  const reference = favoritesCollection(uid, gymId).doc(`${exerciseId}__${variantId}`);
  if (favorite) await reference.set({ exerciseId, variantId });
  else await reference.delete();
  return { exerciseId, variantId, favorite };
}
