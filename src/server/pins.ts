import { createHmac, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { Timestamp } from "firebase-admin/firestore";
import { defaultGymId } from "@/lib/access";
import { RequestError } from "./errors";
import { adminAuth, db } from "./firebase";
import { gymCollection, requireQr } from "./gyms";

const deriveKey = promisify(scrypt);

function pepper() {
  const value = process.env.PIN_PEPPER;
  if (!value) throw new Error("Falta PIN_PEPPER");
  return value;
}

export async function pinDigest(pin: string, salt: string) {
  return (await deriveKey(pin + pepper(), salt, 64)) as Buffer;
}

export function pinKey(pin: string) {
  return createHmac("sha256", pepper()).update("member-pin:").update(pin).digest("hex");
}

export function pinRef(key: string) {
  return db().collection("memberPins").doc(key);
}

export function randomPin() {
  return String(randomInt(10_000)).padStart(4, "0");
}

export async function legacyPinInUse(pin: string, uid?: string) {
  return Boolean(await legacyPinOwner(pin, uid));
}

export async function legacyPinOwner(pin: string, omitUid?: string): Promise<string | undefined> {
  const credentials = await gymCollection(defaultGymId, "memberCredentials").select("uid", "salt", "hash", "pinKey").get();
  const legacy = credentials.docs.filter((doc) => doc.get("pinKey") === undefined &&
    typeof doc.get("uid") === "string" && doc.get("uid") !== omitUid);
  for (let index = 0; index < legacy.length; index += 4) {
    const matches = await Promise.all(legacy.slice(index, index + 4).map(async (doc) => {
      const candidate = await pinDigest(pin, doc.get("salt"));
      const hash = Buffer.from(doc.get("hash"), "hex");
      return candidate.length === hash.length && timingSafeEqual(candidate, hash) ? doc.get("uid") as string : undefined;
    }));
    const owner = matches.find(Boolean);
    if (owner) return owner;
  }
  return undefined;
}

export async function qrToken(gymId: string, qrKey: string, pin: string) {
  await requireQr(gymId, qrKey);
  const attempts = gymCollection(gymId, "accessLimits").doc("pin");
  const key = pinRef(pinKey(pin));
  const now = Date.now();
  const uid = await db().runTransaction(async (tx) => {
    const [limit, assigned] = await tx.getAll(attempts, key);
    const reset = (limit.get("until") as Timestamp | undefined)?.toMillis() ?? 0;
    const failures = reset > now ? Number(limit.get("count")) : 0;
    if (failures >= 8) throw new RequestError(429, "Demasiados intentos. Probá en unos minutos.");
    if (assigned.get("gymId") === gymId && assigned.get("active") === true) return assigned.get("uid") as string;
    tx.set(attempts, { count: failures + 1, until: Timestamp.fromMillis(reset > now ? reset : now + 5 * 60_000) });
    return null;
  });
  if (!uid) throw new RequestError(401, "Revisá tu PIN o pedí ayuda en recepción.");
  const profile = await gymCollection(gymId, "users").doc(uid).get();
  if (!profile.exists || profile.get("archived") === true) {
    throw new RequestError(401, "Revisá tu PIN o pedí ayuda en recepción.");
  }
  return { uid, token: await adminAuth().createCustomToken(uid, { role: "client", member: true, gymId, qr: true }) };
}
