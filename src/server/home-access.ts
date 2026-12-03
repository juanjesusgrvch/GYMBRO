import { createHash, randomBytes } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { homeCodePattern } from "@/lib/access";
import { RequestError } from "./errors";
import { adminAuth, db } from "./firebase";
import { gymCollection } from "./gyms";
import { pinKey, pinRef } from "./pins";

function homeCodeId(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export async function issueHomeCode(uid: string, gymId: string, code = randomBytes(16).toString("base64url")) {
  if (!homeCodePattern.test(code)) throw new RequestError(400, "El código personal tiene un formato inválido.");
  const store = db();
  const codes = store.collection("memberHomeCodes");
  const key = homeCodeId(code);
  const candidate = codes.doc(key);
  const accessRef = gymCollection(gymId, "memberHomeAccess").doc(uid);
  const user = gymCollection(gymId, "users").doc(uid);

  await store.runTransaction(async (tx) => {
    const [profile, current, existing] = await tx.getAll(user, accessRef, candidate);
    if (!profile.exists || profile.get("archived") === true) throw new RequestError(403, "Esta cuenta no tiene un perfil de socio habilitado.");
    if (existing.exists && (existing.get("uid") !== uid || existing.get("gymId") !== gymId)) {
      throw new RequestError(409, "No se pudo asignar el código. Volvé a generar uno.");
    }
    const previous = current.get("key") as string | undefined;
    if (previous && previous !== key) tx.delete(codes.doc(previous));
    tx.set(candidate, { uid, gymId });
    tx.set(accessRef, { key });
  });

  return { code };
}

export async function homeToken(code: string, pin: string) {
  const store = db();
  const key = homeCodeId(code);
  const accessRef = store.collection("memberHomeCodes").doc(key);
  const attemptsRef = store.collection("memberHomeAttempts").doc(key);
  const now = Date.now();

  const identity = await store.runTransaction(async (tx) => {
    const access = await tx.get(accessRef);
    if (!access.exists) return null;
    const [assigned, attempts] = await tx.getAll(pinRef(pinKey(pin)), attemptsRef);
    const until = (attempts.get("until") as Timestamp | undefined)?.toMillis() ?? 0;
    const failures = until > now ? Number(attempts.get("count")) : 0;
    if (failures >= 8) throw new RequestError(429, "Demasiados intentos. Volvé a probar en unos minutos.");

    const uid = access.get("uid") as string;
    const gymId = access.get("gymId") as string;
    if (assigned.get("uid") === uid && assigned.get("gymId") === gymId && assigned.get("active") === true) {
      const profile = await tx.get(gymCollection(gymId, "users").doc(uid));
      if (profile.exists && profile.get("archived") !== true) return { uid, gymId };
    }
    tx.set(attemptsRef, { count: failures + 1, until: Timestamp.fromMillis(until > now ? until : now + 5 * 60_000) });
    return null;
  });

  if (!identity) throw new RequestError(401, "Revisá tu código personal y tu PIN.");
  return { token: await adminAuth().createCustomToken(identity.uid, { role: "client", member: true, gymId: identity.gymId, homeAccess: true }) };
}
