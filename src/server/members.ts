import { randomBytes, randomUUID } from "node:crypto";
import { defaultGymId } from "@/lib/access";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { HomeData, Routine, TrainingPlan, TrainingPreferences, User } from "@/lib/models";
import { addCalendarDays, ageFromBirthDate, gymDate, isExpired, renewUntil } from "@/lib/rules";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection, requireGym, validateQr } from "./gyms";
import { gymLinks } from "./gym-links";
import { legacyPinInUse, pinAssignment, pinDigest, pinKey, pinRef } from "./pins";
import { signInFeed } from "./enrollment";
import { listExercises } from "./exercises";
import { revealPin, sealPin } from "./pin-vault";
import { generateHomeCode, HomeCodeCollisionError, reserveHomeCode, validHomeCode } from "./home-codes";
import { memberPhotoUrl } from "./member-photo";

type MemberInput = Pick<User, "loginId"> & Partial<Pick<User, "name" | "gender" | "age" | "birthYear" | "dateOfBirth" | "currentWeight" | "service" | "promotion">> & {
  id?: string;
  pin?: string;
};

export async function saveMember({ id, pin, ...profile }: MemberInput, gymId = defaultGymId) {
  if (pin !== undefined && !/^\d{4,12}$/.test(pin)) throw new RequestError(400, "El PIN debe tener entre 4 y 12 dígitos.");
  const memberId = id ?? randomUUID();
  const store = db();
  const member = gymCollection(gymId, "users").doc(memberId);
  const login = gymCollection(gymId, "memberCredentials").doc(profile.loginId);
  const salt = pin ? randomBytes(16).toString("hex") : null;
  const hash = salt && pin ? (await pinDigest(pin, salt)).toString("hex") : null;
  const sealedPin = pin ? sealPin(pin, gymId, memberId) : null;
  const key = pin ? pinKey(pin) : null;
  const usedByLegacy = pin !== undefined && await legacyPinInUse(gymId, pin, memberId);

  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = generateHomeCode();
    try {
      return await store.runTransaction(async (tx) => {
        const [current, credential] = await tx.getAll(member, login);
        if (id && (!current.exists || current.get("archived") === true)) throw new RequestError(404, "Socio inexistente.");
        if (current.exists && current.get("loginId") !== profile.loginId) {
          throw new RequestError(400, "El identificador de un socio existente es fijo.");
        }
        if (credential.exists && credential.get("uid") !== memberId) {
          throw new RequestError(409, "Ese identificador ya está en uso.");
        }
        if (!current.exists && !credential.exists && !hash) throw new RequestError(400, "Ingresá un PIN para el socio.");
        const previousKey = credential.get("pinKey") as string | undefined;
        const occupied = key ? await pinAssignment(gymId, key, tx) : null;
        const reservedUntil = (occupied?.get("reservedUntil") as Timestamp | undefined)?.toMillis() ?? 0;
        if (usedByLegacy || (occupied?.get("uid") && occupied.get("uid") !== memberId) || reservedUntil > Date.now()) {
          throw new RequestError(409, "Ese PIN ya está ocupado en este gimnasio.");
        }
        const prior = key && previousKey && previousKey !== key ? await pinAssignment(gymId, previousKey, tx) : null;
        const storedCode = current.get("homeCode");
        const hasCode = typeof storedCode === "string" && validHomeCode(storedCode);
        const homeCode = hasCode ? storedCode : candidate;
        if (!hasCode) await reserveHomeCode(tx, homeCode, memberId, gymId);
        const personId = current.get("personId") as string | undefined ?? memberId;
        const storedProfile: Record<string, unknown> = { ...profile };
        if (profile.dateOfBirth === null && current.exists) {
          Object.assign(storedProfile, { age: FieldValue.delete(), birthYear: FieldValue.delete() });
        }
        tx.set(member, { ...storedProfile, id: memberId, personId, role: "client", gymId, homeCode,
          paymentExpiryDate: current.get("paymentExpiryDate") ?? null }, { merge: true });
        if (gymId !== defaultGymId) {
          tx.set(store.collection("users").doc(memberId), { id: memberId, personId, role: "client", gymId }, { merge: true });
        }
        if (key) {
          const assigned = pinRef(gymId, key);
          if (prior?.get("uid") === memberId && prior.get("gymId") === gymId) tx.update(prior.ref, { active: false });
          if (occupied?.get("uid") === memberId && occupied.ref.path !== assigned.path) tx.update(occupied.ref, { active: false });
          tx.set(assigned, { uid: memberId, gymId, active: true });
          tx.set(login, { uid: memberId, salt, hash, pinKey: key, sealedPin });
        }
        return { id: memberId, homeCode };
      });
    } catch (error) {
      if (error instanceof HomeCodeCollisionError) continue;
      throw error;
    }
  }
  throw new RequestError(409, "No pudimos asignar un código personal único. Volvé a intentar.");
}
export async function member(uid: string, gymId = defaultGymId): Promise<User> {
  const snapshot = await gymCollection(gymId, "users").doc(uid).get();
  if (typeof snapshot.get("loginId") !== "string" || snapshot.get("archived") === true) {
    throw new RequestError(403, "Esta cuenta no tiene un perfil de socio habilitado.");
  }
  if (snapshot.get("banned") === true) throw new RequestError(403, "Esta cuenta se encuentra suspendida.");
  return { ...snapshot.data(), personId: snapshot.get("personId") ?? uid, role: "client", gymId } as User;
}

export async function ensureMemberHomeCode(uid: string, gymId = defaultGymId) {
  let profile = await member(uid, gymId);
  if (!profile.homeCode) {
    await saveMember({ id: uid, loginId: profile.loginId }, gymId);
    profile = await member(uid, gymId);
  }
  return profile;
}

export async function memberAccount(uid: string, gymId = defaultGymId) {
  const profile = await ensureMemberHomeCode(uid, gymId);
  const credential = await gymCollection(gymId, "memberCredentials").doc(profile.loginId).get();
  const encrypted = credential.get("sealedPin");
  return {
    name: profile.name,
    dateOfBirth: profile.dateOfBirth ?? null,
    homeCode: profile.homeCode,
    pin: typeof encrypted === "string" && credential.get("uid") === uid ? revealPin(encrypted, gymId, uid) : null,
    photoUrl: await memberPhotoUrl(profile.photoPath),
  };
}

export async function saveMemberAccount(uid: string, gymId: string, name: string, pin: string, dateOfBirth?: User["dateOfBirth"] | null) {
  const profile = await member(uid, gymId);
  await saveMember({ id: uid, loginId: profile.loginId, name, pin, ...(dateOfBirth !== undefined ? { dateOfBirth } : {}) }, gymId);
  return memberAccount(uid, gymId);
}

export async function archiveMember(gymId: string, uid: string) {
  const ref = gymCollection(gymId, "users").doc(uid);
  await db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    const login = current.get("loginId");
    if (typeof login !== "string") throw new RequestError(404, "No encontramos este socio.");
    if (current.get("archived") === true) return;
    const credential = await tx.get(gymCollection(gymId, "memberCredentials").doc(login));
    const key = credential.get("pinKey");
    const assignment = typeof key === "string" ? await pinAssignment(gymId, key, tx) : null;
    if (assignment?.get("uid") === uid && assignment.get("gymId") === gymId) tx.update(assignment.ref, { active: false });
    tx.update(ref, { archived: true, archivedAt: Timestamp.now() });
  });
  return { id: uid };
}

export async function setMemberBan(gymId: string, uid: string, banned: boolean) {
  const ref = gymCollection(gymId, "users").doc(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists || snapshot.get("archived") === true) throw new RequestError(404, "Socio inexistente.");
  await ref.update({ banned });
  return { banned };
}

export async function home(uid: string, gymId = defaultGymId): Promise<HomeData> {
  const today = gymDate();
  const { name, age, birthYear, dateOfBirth, currentWeight = null, paymentExpiryDate = null, trainingPreferences, photoPath } = await member(uid, gymId);
  const [routines, attendance, exercises, gym, links] = await Promise.all([
    gymCollection(gymId, "routines").where("userId", "==", uid).get(),
    gymCollection(gymId, "attendanceLogs").doc(`${uid}_${today}`).get(),
    listExercises(gymId),
    requireGym(gymId),
    gymLinks(gymId),
  ]);
  let membershipStatus: HomeData["membershipStatus"] = "active";
  if (paymentExpiryDate === null) membershipStatus = "unregistered";
  else if (isExpired(paymentExpiryDate, today)) membershipStatus = "expired";
  else if (paymentExpiryDate <= addCalendarDays(today, 3)) membershipStatus = "expiring";

  return {
    gym,
    links,
    user: { name, photoUrl: await memberPhotoUrl(photoPath), age: dateOfBirth ? ageFromBirthDate(dateOfBirth, today) : birthYear ? Number(today.slice(0, 4)) - birthYear : age, currentWeight, paymentExpiryDate, trainingPreferences },
    today,
    membershipStatus,
    attendanceToday: attendance.exists,
    exercises: exercises.map(({ createdBy: _, ...exercise }) => exercise),
    routines: routines.docs.map((doc) => doc.data() as Routine)
      .sort((a, b) => a.routineName.localeCompare(b.routineName, "es")),
  };
}

export async function saveTrainingPreferences(uid: string, gymId: string, preferences: TrainingPreferences) {
  const ref = gymCollection(gymId, "users").doc(uid);
  const profile = await ref.get();
  if (!profile.exists || profile.get("archived") === true) throw new RequestError(404, "Socio inexistente.");
  await ref.update({ trainingPreferences: preferences });
  return preferences;
}

export async function memberAttendance(uid: string, gymId: string) {
  const today = gymDate();
  const attendance = await gymCollection(gymId, "attendanceLogs").doc(`${uid}_${today}`).get();
  return { today, attendanceToday: attendance.exists };
}

export async function checkIn(uid: string, now = new Date(), gymId = defaultGymId, qrKey?: string) {
  const { name } = await member(uid, gymId);
  return recordVisit(uid, name, now, gymId, qrKey);
}

async function recordVisit(uid: string, name: string, now: Date, gymId: string, qrKey?: string) {
  const today = gymDate(now);
  const id = `${uid}_${today}`;
  const store = db();
  const ref = gymCollection(gymId, "attendanceLogs").doc(id);
  await store.runTransaction(async (tx) => {
    if (qrKey) validateQr((await tx.get(store.collection("gyms").doc(gymId))).get("qrKey"), qrKey);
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

export async function renew(uid: string, payment: { amountCents: number; plan: TrainingPlan }, operationId: string,
  now = new Date(), gymId = defaultGymId) {
  const store = db();
  const memberRef = gymCollection(gymId, "users").doc(uid);
  const operation = gymCollection(gymId, "renewalOperations").doc(`${uid}_${operationId}`);
  const today = gymDate(now);
  const days = payment.plan.days;
  return store.runTransaction(async (tx) => {
    const [profile, previous] = await tx.getAll(memberRef, operation);
    if (typeof profile.get("loginId") !== "string" || profile.get("archived") === true) throw new RequestError(404, "Socio inexistente.");
    if (previous.exists) {
      if (previous.get("plan.id") !== payment.plan.id || previous.get("amountCents") !== payment.amountCents) {
        throw new RequestError(409, "Esta operación ya registró un cobro con otros datos.");
      }
      return { paymentExpiryDate: (profile.data() as User).paymentExpiryDate };
    }
    const expiry = renewUntil(today, (profile.data() as User).paymentExpiryDate, days);
    tx.update(memberRef, { paymentExpiryDate: expiry, lastPlanId: payment.plan.id });
    tx.create(operation, { userId: uid, days, ...payment, paymentExpiryDate: expiry, date: Timestamp.fromDate(now) });
    return { paymentExpiryDate: expiry };
  });
}
