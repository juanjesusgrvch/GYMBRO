import { Timestamp } from "firebase-admin/firestore";
import { defaultGymId } from "@/lib/access";
import { RequestError } from "./errors";
import { adminAuth, db } from "./firebase";
import { gymCollection } from "./gyms";
import { activePinOwner, pinAssignment, pinKey } from "./pins";

export async function homeToken(pin: string) {
  const store = db();
  const key = pinKey(pin);
  const attemptsRef = store.collection("memberHomeAttempts").doc(key);
  const now = Date.now();
  await store.runTransaction(async (tx) => {
    const attempts = await tx.get(attemptsRef);
    const until = (attempts.get("until") as Timestamp | undefined)?.toMillis() ?? 0;
    const failures = until > now ? Number(attempts.get("count")) : 0;
    if (failures >= 8) throw new RequestError(429, "Demasiados intentos. Volvé a probar en unos minutos.");
  });

  const registeredGyms = (await store.collection("gyms").get()).docs.map((gym) => gym.id);
  const gymIds = [...new Set([defaultGymId, ...registeredGyms])];
  const matches = (await Promise.all(gymIds.map(async (gymId) => {
    const uid = activePinOwner(await pinAssignment(gymId, key), gymId);
    if (!uid) return null;
    const profile = await gymCollection(gymId, "users").doc(uid).get();
    return profile.exists && profile.get("archived") !== true ? { uid, gymId } : null;
  }))).filter((match): match is { uid: string; gymId: string } => match !== null);

  if (matches.length !== 1) {
    await store.runTransaction(async (tx) => {
      const attempts = await tx.get(attemptsRef);
      const until = (attempts.get("until") as Timestamp | undefined)?.toMillis() ?? 0;
      const failures = until > now ? Number(attempts.get("count")) : 0;
      tx.set(attemptsRef, { count: failures + 1, until: Timestamp.fromMillis(until > now ? until : now + 5 * 60_000) });
    });
    throw new RequestError(401, "Revisá tu PIN o pedí ayuda en recepción.");
  }
  const identity = matches[0];
  return { token: await adminAuth().createCustomToken(identity.uid, { role: "client", member: true, gymId: identity.gymId, homeAccess: true }) };
}
