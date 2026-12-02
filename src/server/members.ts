import { randomBytes, randomUUID } from "node:crypto";
import { defaultGymId } from "@/lib/access";
import { Timestamp } from "firebase-admin/firestore";
import type { HomeData, RenewalDays, Routine, User } from "@/lib/models";
import { addCalendarDays, gymDate, isExpired, renewUntil } from "@/lib/rules";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection } from "./gyms";
import { legacyPinInUse, pinDigest, pinKey, pinRef } from "./pins";
import { signInFeed } from "./enrollment";

type MemberInput = Pick<User, "loginId" | "name" | "gender" | "age" | "currentWeight" | "service" | "promotion"> & {
  id?: string;
  pin?: string;
};

export async function saveMember({ id, pin, ...profile }: MemberInput, gymId = defaultGymId) {
  if (pin !== undefined && !/^\d{4}$/.test(pin)) throw new RequestError(400, "El PIN debe tener cuatro dígitos.");
  const memberId = id ?? randomUUID();
  const store = db();
  const member = gymCollection(gymId, "users").doc(memberId);
  const login = gymCollection(gymId, "memberCredentials").doc(profile.loginId);
  const salt = pin ? randomBytes(16).toString("hex") : null;
  const hash = salt && pin ? (await pinDigest(pin, salt)).toString("hex") : null;
  const key = pin?.length === 4 ? pinKey(pin) : null;
  const assigned = key ? pinRef(key) : null;
  const usedByLegacy = pin?.length === 4 && await legacyPinInUse(pin, memberId);

  await store.runTransaction(async (tx) => {
    const [current, credential] = await tx.getAll(member, login);
    if (id && !current.exists) throw new RequestError(404, "Socio inexistente.");
    if (current.exists && current.get("loginId") !== profile.loginId) {
      throw new RequestError(400, "El identificador de un socio existente es fijo.");
    }
    if (credential.exists && credential.get("uid") !== memberId) {
      throw new RequestError(409, "Ese identificador ya está en uso.");
    }
    if (!credential.exists && !hash) throw new RequestError(400, "Ingresá un PIN para el socio.");
    const previousKey = credential.get("pinKey") as string | undefined;
    const occupied = assigned ? await tx.get(assigned) : null;
    const reservedUntil = (occupied?.get("reservedUntil") as Timestamp | undefined)?.toMillis() ?? 0;
    if (usedByLegacy || (occupied?.get("uid") && occupied.get("uid") !== memberId) || reservedUntil > Date.now()) {
      throw new RequestError(409, "Ese PIN ya está ocupado.");
    }
    tx.set(member, { ...profile, id: memberId, paymentExpiryDate: current.get("paymentExpiryDate") ?? null }, { merge: true });
    if (hash) {
      if (previousKey && previousKey !== key) tx.update(pinRef(previousKey), { active: false });
      if (assigned) tx.set(assigned, { uid: memberId, gymId, active: true });
      tx.set(login, { uid: memberId, salt, hash, pinKey: key });
    }
  });
  return { id: memberId };
}

export async function member(uid: string, gymId = defaultGymId): Promise<User> {
  const snapshot = await gymCollection(gymId, "users").doc(uid).get();
  if (!snapshot.exists) throw new RequestError(403, "Esta cuenta no tiene un perfil de socio.");
  return snapshot.data() as User;
}

export async function home(uid: string, gymId = defaultGymId): Promise<HomeData> {
  const today = gymDate();
  const { name, age, currentWeight = null, paymentExpiryDate = null } = await member(uid, gymId);
  const [routines, attendance] = await Promise.all([
    gymCollection(gymId, "routines").where("userId", "==", uid).get(),
    gymCollection(gymId, "attendanceLogs").doc(`${uid}_${today}`).get(),
  ]);
  let membershipStatus: HomeData["membershipStatus"] = "active";
  if (paymentExpiryDate === null) membershipStatus = "unregistered";
  else if (isExpired(paymentExpiryDate, today)) membershipStatus = "expired";
  else if (paymentExpiryDate <= addCalendarDays(today, 3)) membershipStatus = "expiring";

  return {
    user: { name, age, currentWeight, paymentExpiryDate },
    today,
    membershipStatus,
    attendanceToday: attendance.exists,
    routines: routines.docs.map((doc) => doc.data() as Routine)
      .sort((a, b) => a.routineName.localeCompare(b.routineName, "es")),
  };
}

export async function checkIn(uid: string, now = new Date(), gymId = defaultGymId) {
  const { name } = await member(uid, gymId);
  return recordVisit(uid, name, now, gymId);
}

async function recordVisit(uid: string, name: string, now: Date, gymId: string) {
  const today = gymDate(now);
  const id = `${uid}_${today}`;
  const store = db();
  const ref = gymCollection(gymId, "attendanceLogs").doc(id);
  await store.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists) return;
    const feed = await tx.get(signInFeed(gymId));
    const count = Number(feed.get("count") ?? 0) + 1;
    const recent = (feed.get("recent") ?? []) as { name: string; sequence: number }[];
    tx.create(ref, { id, userId: uid, date: Timestamp.fromDate(now) });
    tx.set(feed.ref, { count, recent: [{ name, sequence: count }, ...recent].slice(0, 3) }, { merge: true });
  });
  return { id, today };
}

export async function renew(uid: string, days: RenewalDays, operationId: string, now = new Date(), gymId = defaultGymId) {
  const store = db();
  const memberRef = gymCollection(gymId, "users").doc(uid);
  const operation = gymCollection(gymId, "renewalOperations").doc(`${uid}_${operationId}`);
  const today = gymDate(now);
  return store.runTransaction(async (tx) => {
    const [profile, previous] = await tx.getAll(memberRef, operation);
    if (!profile.exists) throw new RequestError(404, "Socio inexistente.");
    if (previous.exists) {
      return { paymentExpiryDate: (profile.data() as User).paymentExpiryDate };
    }
    const expiry = renewUntil(today, (profile.data() as User).paymentExpiryDate, days);
    tx.update(memberRef, { paymentExpiryDate: expiry });
    tx.create(operation, { userId: uid, days, paymentExpiryDate: expiry, date: Timestamp.fromDate(now) });
    return { paymentExpiryDate: expiry };
  });
}
