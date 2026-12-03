import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { defaultGymId, type StaffRole } from "@/lib/access";
import type { Gym, StaffAccount } from "@/lib/models";
import { hostedGymproOrigin } from "@/lib/reviews";
import { RequestError } from "./errors";
import { adminAuth, db } from "./firebase";
import { reserveStaffKey } from "./staff-key-index";

export function gymCollection(gymId: string, name: string) {
  const store = db();
  return gymId === defaultGymId ? store.collection(name) : store.collection("gyms").doc(gymId).collection(name);
}

export async function requireGym(id: string): Promise<Gym> {
  const info = await db().collection("gyms").doc(id).get();
  if (info.exists) return { id, name: info.get("name") as string };
  throw new RequestError(404, "No encontramos este gimnasio.");
}

export async function gyms() {
  const data = await db().collection("gyms").get();
  return data.docs.map((doc) => ({ id: doc.id, name: doc.get("name") as string }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function saveGym(id: string, name: string, createOnly: boolean) {
  const store = db();
  const ref = store.collection("gyms").doc(id);
  await store.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (createOnly && existing.exists) throw new RequestError(409, "Ya existe un gimnasio con ese código.");
    if (!createOnly && !existing.exists) throw new RequestError(404, "No encontramos este gimnasio.");
    tx.set(ref, { name, qrKey: existing.get("qrKey") ?? randomBytes(32).toString("base64url") }, { merge: true });
  });
  return { id };
}

export async function gymQrKey(gymId: string) {
  const store = db();
  const gym = await requireGym(gymId);
  const ref = store.collection("gyms").doc(gymId);
  const current = (await ref.get()).get("qrKey") as string | undefined;
  if (current) return current;
  return store.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (!existing.exists) throw new RequestError(404, "No encontramos este gimnasio.");
    const current = existing.get("qrKey") as string | undefined;
    if (current) return current;
    const qrKey = randomBytes(32).toString("base64url");
    tx.set(ref, { name: gym.name, qrKey }, { merge: true });
    return qrKey;
  });
}

export function validateQr(current: unknown, key: string) {
  if (typeof current !== "string" || Buffer.byteLength(current) !== Buffer.byteLength(key) ||
      !timingSafeEqual(Buffer.from(current), Buffer.from(key))) {
    throw new RequestError(403, "Escaneá el QR actualizado en la entrada de tu gimnasio.");
  }
}

export async function requireQr(gymId: string, key: string) {
  validateQr((await db().collection("gyms").doc(gymId).get()).get("qrKey"), key);
}

export function checkInUrl(gymId: string, qrKey: string) {
  const url = new URL("/asistencia", process.env.GYMPRO_PUBLIC_ORIGIN || hostedGymproOrigin);
  url.searchParams.set("gym", gymId);
  url.searchParams.set("qr", qrKey);
  return url.toString();
}

export async function rotateGymQr(gymId: string, previous: string) {
  const ref = db().collection("gyms").doc(gymId);
  return db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (current.get("qrKey") !== previous) throw new RequestError(409, "El QR cambió. Actualizá el panel para ver el enlace vigente.");
    const key = randomBytes(32).toString("base64url");
    tx.update(ref, { qrKey: key });
    return { url: checkInUrl(gymId, key) };
  });
}

export async function staffAccounts(gymId: string): Promise<StaffAccount[]> {
  const accounts = await gymCollection(gymId, "staffAccounts").orderBy("email").get();
  return accounts.docs.map((doc) => ({
    id: doc.id, email: doc.get("email"), role: doc.get("role"),
  }));
}

function requireStaffEmail(email: string) {
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST;
  const domain = email.split("@").at(-1)?.toLowerCase() ?? "";
  const reserved = /(?:^|\.)(?:localhost|test|example|invalid|example\.com|example\.net|example\.org)$/;
  if (!z.string().email().max(254).safeParse(email).success || (!emulator && reserved.test(domain))) {
    throw new RequestError(400, "Ingresá un correo electrónico real al que la persona tenga acceso.");
  }
}

export async function setupDevAccess(email: string, password: string, rotate = false) {
  requireStaffEmail(email);
  const auth = adminAuth();
  const existing = await auth.getUserByEmail(email).catch((error: { code?: string }) => {
    if (error.code !== "auth/user-not-found") throw error;
    return null;
  });
  if (existing) {
    if (existing.customClaims?.role !== "dev" && existing.customClaims?.role !== "developer") {
      throw new RequestError(409, "Ese correo ya está asignado a otra cuenta. Usá uno exclusivo de Desarrollo.");
    }
    if (rotate) {
      await reserveStaffKey(email, password);
      await auth.updateUser(existing.uid, { password });
      await auth.revokeRefreshTokens(existing.uid);
    }
    const gymId = typeof existing.customClaims.gymId === "string" ? existing.customClaims.gymId : defaultGymId;
    await db().collection("users").doc(existing.uid).set({ id: existing.uid, role: "developer", gymId }, { merge: true });
    if (existing.customClaims.role !== "developer") {
      await auth.setCustomUserClaims(existing.uid, { ...existing.customClaims, role: "developer", gymId });
    }
    return { id: existing.uid };
  }
  if (rotate) throw new RequestError(404, "Primero creá la cuenta de Desarrollo con npm run staff:dev.");
  await reserveStaffKey(email, password);
  const user = await auth.createUser({ email, password, disabled: true });
  const identity = db().collection("users").doc(user.uid);
  try {
    await identity.create({ id: user.uid, role: "developer", gymId: defaultGymId });
    await auth.setCustomUserClaims(user.uid, { role: "developer", gymId: defaultGymId });
    await auth.updateUser(user.uid, { disabled: false });
  } catch (error) {
    await Promise.allSettled([auth.deleteUser(user.uid), identity.delete()]);
    throw error;
  }
  return { id: user.uid };
}

export async function grantExistingDevAccess(uid: string, email: string) {
  requireStaffEmail(email);
  const auth = adminAuth();
  const user = await auth.getUser(uid).catch((error: { code?: string }) => {
    if (error.code !== "auth/user-not-found") throw error;
    throw new RequestError(404, "El UID no existe en Authentication para este proyecto.");
  });
  if (user.disabled || user.email?.toLowerCase() !== email) {
    throw new RequestError(409, "El UID debe corresponder a una cuenta activa con ese correo.");
  }
  if (!user.providerData.some(({ providerId }) => providerId === "password")) {
    throw new RequestError(409, "La cuenta tiene que admitir el ingreso por correo y clave.");
  }
  const claims = user.customClaims ?? {};
  if (claims.member === true || claims.admin === true ||
    (claims.role !== undefined && claims.role !== "dev" && claims.role !== "developer")) {
    throw new RequestError(409, "Esta cuenta ya tiene otro acceso asignado en GYMPRO.");
  }
  if (claims.role !== "developer") {
    await auth.setCustomUserClaims(uid, { ...claims, role: "developer" });
  }
  return { id: uid };
}

export async function rotateStaffKey(gymId: string, uid: string, password: string) {
  const record = await gymCollection(gymId, "staffAccounts").doc(uid).get();
  if (!record.exists) throw new RequestError(404, "El acceso no pertenece a este gimnasio.");
  const role = record.get("role");
  const auth = adminAuth();
  const user = await auth.getUser(uid).catch((error: { code?: string }) => {
    if (error.code !== "auth/user-not-found") throw error;
    throw new RequestError(404, "No encontramos esa cuenta en Firebase.");
  });
  const claims = user.customClaims;
  const legacyOwner = role === "admin" && gymId === defaultGymId && claims?.admin === true && claims.role === undefined;
  if ((role !== "admin" && role !== "instructor") || (!legacyOwner && (claims?.role !== role || claims?.gymId !== gymId))) {
    throw new RequestError(403, "El rol de esta cuenta no coincide con el gimnasio.");
  }
  if (!user.email || user.email.toLowerCase() !== String(record.get("email")).toLowerCase()) {
    throw new RequestError(409, "El correo de Firebase no coincide con el acceso registrado.");
  }
  await reserveStaffKey(user.email, password);
  await auth.updateUser(uid, { password });
  await auth.revokeRefreshTokens(uid);
  return { id: uid };
}

export async function provisionStaff(gymId: string, role: Exclude<StaffRole, "dev">, email: string, password: string) {
  requireStaffEmail(email);
  const auth = adminAuth();
  const account = await auth.getUserByEmail(email).catch((error: { code?: string }) => {
    if (error.code !== "auth/user-not-found") throw error;
    return null;
  });
  if (account) {
    const claims = account.customClaims;
    const legacyOwner = role === "admin" && gymId === defaultGymId && claims?.admin === true && claims.role === undefined;
    if (!legacyOwner) {
      const sameAccess = claims?.role === role && claims.gymId === gymId;
      throw new RequestError(409, sameAccess
        ? "Esta cuenta ya existe. Usá Cambiar clave junto al acceso."
        : "Ese correo ya pertenece a otra cuenta. Usá un correo distinto.");
    }
  }
  await reserveStaffKey(email, password);
  const user = account ?? await auth.createUser({ email, password, disabled: true });
  const identity = db().collection("users").doc(user.uid);
  const directory = gymCollection(gymId, "staffAccounts").doc(user.uid);
  const owner = role === "admin" ? gymCollection(gymId, "staffSettings").doc("owner") : null;
  try {
    if (owner) await db().runTransaction(async (tx) => {
      const record = await tx.get(owner);
      if (record.exists && record.get("email") !== email) {
        throw new RequestError(409, "Este gimnasio ya tiene una cuenta de dueño.");
      }
      if (!record.exists) tx.create(owner, { email, uid: user.uid });
    });
    if (account) {
      await auth.updateUser(user.uid, { password });
      await auth.revokeRefreshTokens(user.uid);
    }
    await auth.setCustomUserClaims(user.uid, { role, gymId });
    const batch = db().batch();
    batch.set(directory, { email, role });
    batch.set(identity, { id: user.uid, role, gymId }, { merge: true });
    await batch.commit();
    if (!account) await auth.updateUser(user.uid, { disabled: false });
  } catch (error) {
    if (!account) {
      await Promise.allSettled([
        auth.deleteUser(user.uid), directory.delete(), identity.delete(), owner && db().runTransaction(async (tx) => {
          const record = await tx.get(owner);
          if (record.get("uid") === user.uid) tx.delete(owner);
        }),
      ]);
    }
    throw error;
  }
  return { id: user.uid };
}
