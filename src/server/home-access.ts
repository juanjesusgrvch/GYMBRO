import { createHash, timingSafeEqual } from "node:crypto";
import { Timestamp, type DocumentReference } from "firebase-admin/firestore";
import { defaultGymId } from "@/lib/access";
import { RequestError } from "./errors";
import { adminAuth, db } from "./firebase";
import { gymCollection } from "./gyms";
import { pinDigest } from "./pins";

const lockoutThreshold = 5;
const lockoutDurationMs = 15 * 60_000;

function attemptId(code: string) {
  return createHash("sha256").update("gympro-home-login:").update(code).digest("hex");
}

async function assertHomeAccessNotLocked(ref: DocumentReference, now: number) {
  await db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    const lockoutUntil = (current.get("lockoutUntil") as Timestamp | undefined)?.toMillis() ?? 0;
    if (lockoutUntil > now) throw new RequestError(429, "El acceso está bloqueado por 15 minutos. Volvé a intentar más tarde.");
  });
}

async function countFailedAttempt(ref: DocumentReference, now: number) {
  return db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    const lockoutUntil = (current.get("lockoutUntil") as Timestamp | undefined)?.toMillis() ?? 0;
    if (lockoutUntil > now) return true;
    const failures = lockoutUntil > 0 && lockoutUntil <= now ? 0 : Number(current.get("failedAttempts") ?? 0);
    const failedAttempts = failures + 1;
    const locked = failedAttempts >= lockoutThreshold;
    tx.set(ref, {
      failedAttempts,
      lockoutUntil: locked ? Timestamp.fromMillis(now + lockoutDurationMs) : Timestamp.fromMillis(0),
    });
    return locked;
  });
}

export async function homeToken(code: string, pin: string) {
  const store = db();
  const normalizedCode = code.trim().toUpperCase();
  const attemptsRef = store.collection("memberHomeAttempts").doc(attemptId(normalizedCode));
  const now = Date.now();
  await assertHomeAccessNotLocked(attemptsRef, now);

  const matches = await store.collectionGroup("users").where("homeCode", "==", normalizedCode).limit(2).get();
  const profile = matches.size === 1 ? matches.docs[0] : undefined;
  if (profile?.get("banned") === true) throw new RequestError(403, "Esta cuenta se encuentra suspendida.");
  const gymId = typeof profile?.get("gymId") === "string" ? profile.get("gymId") as string : defaultGymId;
  const loginId = profile?.get("loginId");
  let valid = Boolean(profile && loginId && profile.get("archived") !== true);
  let uid = profile?.id;
  if (valid && profile && typeof loginId === "string" && uid) {
    const credentials = await gymCollection(gymId, "memberCredentials").doc(loginId).get();
    const salt = credentials.get("salt");
    const hash = credentials.get("hash");
    if (credentials.get("uid") !== uid || typeof salt !== "string" || typeof hash !== "string" || !/^[a-f0-9]{128}$/i.test(hash)) {
      valid = false;
    } else {
      const supplied = await pinDigest(pin, salt);
      const expected = Buffer.from(hash, "hex");
      valid = supplied.length === expected.length && timingSafeEqual(supplied, expected);
    }
  }

  if (!valid || !profile || !uid) {
    const locked = await countFailedAttempt(attemptsRef, now);
    if (locked) throw new RequestError(429, "Demasiados intentos. El acceso queda bloqueado por 15 minutos.");
    throw new RequestError(401, "Revisá tu código personal y tu PIN.");
  }

  await attemptsRef.delete();
  return { token: await adminAuth().createCustomToken(uid, {
    role: "client", member: true, gymId, homeAccess: true,
  }) };
}
