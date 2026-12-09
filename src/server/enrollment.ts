import { randomBytes, randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { defaultGymId } from "@/lib/access";
import { gymDate, renewUntil } from "@/lib/rules";
import type { DeskData, EnrollmentDraft, EnrollmentPayment, User } from "@/lib/models";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection, requireGym } from "./gyms";
import { legacyPinInUse, pinAssignment, pinDigest, pinKey, pinRef, randomPin } from "./pins";
import { revealPin, sealPin } from "./pin-vault";
import { generateHomeCode, HomeCodeCollisionError, reserveHomeCode } from "./home-codes";

export function signInFeed(gymId: string) {
  return gymCollection(gymId, "desk").doc("sign-ins");
}

export async function newTicket(gymId: string, ticketId: string) {
  await requireGym(gymId);
  const ticket = gymCollection(gymId, "enrollTickets").doc(ticketId);
  const completed = gymCollection(gymId, "completedEnrollments").doc(ticketId);
  return db().runTransaction(async (tx) => {
    const [pending, done] = await tx.getAll(ticket, completed);
    if (done.exists) return { status: "completed" as const };
    if (pending.exists) return { status: "pending" as const };
    tx.create(ticket, { createdAt: Timestamp.now() });
    return { status: "pending" as const };
  });
}

export async function desk(gymId: string): Promise<DeskData> {
  const [tickets, feed] = await Promise.all([
    gymCollection(gymId, "enrollTickets").orderBy("lastFailedAt", "desc").limit(100).get(),
    signInFeed(gymId).get(),
  ]);
  return {
    tickets: tickets.docs.map((doc) => ({ id: doc.id, name: doc.get("draft.name") as string | undefined,
      createdAt: (doc.get("lastFailedAt") as Timestamp).toDate().toISOString() })),
    signInCount: feed.get("count") ?? 0,
    recentSignIns: feed.get("recent") ?? [],
  };
}

export async function rememberFailedEnrollment(gymId: string, ticketId: string, draft: EnrollmentDraft) {
  const { pin, ...fields } = draft;
  let encryptedPin: string | null = null;
  if (/^\d{1,4}$/.test(pin)) {
    try { encryptedPin = sealPin(pin, gymId, ticketId); } catch { /* Keep the remaining fields if the PIN vault is unavailable. */ }
  }
  const ref = gymCollection(gymId, "enrollTickets").doc(ticketId);
  await db().runTransaction(async (tx) => {
    const pending = await tx.get(ref);
    if (pending.exists) tx.update(ref, { lastFailedAt: Timestamp.now(), draft: { ...fields, encryptedPin } });
  });
}

export async function enrollmentDraft(gymId: string, ticketId: string): Promise<EnrollmentDraft> {
  const record = await gymCollection(gymId, "enrollTickets").doc(ticketId).get();
  const saved = record.get("draft") as (Omit<EnrollmentDraft, "pin"> & { encryptedPin?: string }) | undefined;
  if (!saved) throw new RequestError(404, "No encontramos una inscripción pendiente para recuperar.");
  const { encryptedPin, ...fields } = saved;
  let pin = "";
  if (encryptedPin) {
    try { pin = revealPin(encryptedPin, gymId, ticketId); } catch { /* Offer a new PIN if the saved one cannot be read. */ }
  }
  return { ...fields, pin };
}

export async function reservePin(gymId: string, ticketId: string) {
  const ticket = gymCollection(gymId, "enrollTickets").doc(ticketId);
  if (!(await ticket.get()).exists) throw new RequestError(404, "La solicitud ya no está pendiente.");
  const tried = new Set<string>();
  for (let attempt = 0; attempt < 30; attempt++) {
    const pin = randomPin();
    if (tried.has(pin)) continue;
    tried.add(pin);
    const key = pinKey(pin);
    const ref = pinRef(gymId, key);
    if (await legacyPinInUse(gymId, pin)) continue;
    const now = Date.now();
    const available = await db().runTransaction(async (tx) => {
      const pending = await tx.get(ticket);
      if (!pending.exists) throw new RequestError(404, "La solicitud ya no está pendiente.");
      const existing = await pinAssignment(gymId, key, tx);
      if (existing.get("uid") || ((existing.get("reservedUntil") as Timestamp | undefined)?.toMillis() ?? 0) > now) return false;
      const previousKey = pending.get("reservedPinKey") as string | undefined;
      const previous = previousKey && previousKey !== key ? await pinAssignment(gymId, previousKey, tx) : null;
      if (previous?.get("ticketId") === ticketId && previous?.get("gymId") === gymId && !previous?.get("uid")) tx.delete(previous.ref);
      tx.set(ref, { gymId, ticketId, reservedUntil: Timestamp.fromMillis(now + 15 * 60_000) });
      tx.update(ticket, { reservedPinKey: key });
      return true;
    });
    if (available) return { pin };
  }
  throw new RequestError(409, "No pudimos generar un PIN libre. Volvé a intentar.");
}

export async function closeTicket(gymId: string, ticketId: string, profile: { name: string; age?: number; birthYear?: number;
  dateOfBirth?: User["dateOfBirth"]; gender: User["gender"]; pin: string; payment: EnrollmentPayment }) {
  const { pin, payment, ...details } = profile;
  const now = new Date();
  const paidOn = payment.paidOn ?? gymDate(now);
  if (paidOn > gymDate(now)) throw new RequestError(400, "La fecha que abonó no puede ser futura.");
  const date = Timestamp.fromDate(payment.paidOn ? new Date(`${paidOn}T00:00:00-03:00`) : now);
  const expiry = renewUntil(paidOn, null, payment.plan.days);
  const store = db();
  const ticket = gymCollection(gymId, "enrollTickets").doc(ticketId);
  const completed = gymCollection(gymId, "completedEnrollments").doc(ticketId);
  const key = pinKey(pin);
  const assigned = pinRef(gymId, key);
  const uid = randomUUID();
  const user = gymCollection(gymId, "users").doc(uid);
  const initialPayment = gymCollection(gymId, "renewalOperations").doc(`${uid}_${ticketId}`);
  const salt = randomBytes(16).toString("hex");
  const hash = (await pinDigest(pin, salt)).toString("hex");
  const existingLegacy = await legacyPinInUse(gymId, pin);

  for (let attempt = 0; attempt < 20; attempt++) {
    const homeCode = generateHomeCode();
    try {
      return await store.runTransaction(async (tx) => {
        const [pending, done] = await tx.getAll(ticket, completed);
        const taken = await pinAssignment(gymId, key, tx);
        if (done.exists) {
          const doneUid = done.get("uid") as string;
          if (done.get("pinKey") === key && taken.get("uid") === doneUid && taken.get("active") === true) {
            return { id: doneUid, homeCode: done.get("homeCode") as string | undefined };
          }
          throw new RequestError(409, "La solicitud ya fue cerrada. Revisá el socio en el panel.");
        }
        if (!pending.exists) throw new RequestError(404, "La solicitud ya no está pendiente.");
        const holdsPin = taken.get("ticketId") === ticketId && taken.get("gymId") === gymId;
        const reserved = ((taken.get("reservedUntil") as Timestamp | undefined)?.toMillis() ?? 0) > Date.now();
        if ((taken.get("uid") && taken.get("uid") !== uid) || (reserved && !holdsPin) || existingLegacy) {
          throw new RequestError(409, "Ese PIN ya está ocupado en este gimnasio. Elegí otro o sorteá uno.");
        }
        const loginId = `socio-${uid.slice(0, 24)}`;
        const credentials = gymCollection(gymId, "memberCredentials").doc(loginId);
        const previousKey = pending.get("reservedPinKey") as string | undefined;
        const previous = previousKey && previousKey !== key ? await pinAssignment(gymId, previousKey, tx) : null;
        await reserveHomeCode(tx, homeCode, uid, gymId);
        if (previous?.get("ticketId") === ticketId && previous?.get("gymId") === gymId && !previous?.get("uid")) tx.delete(previous.ref);
        const enrolled: User = { ...details, id: uid, personId: uid, loginId, role: "client", gymId, homeCode,
          currentWeight: null, paymentExpiryDate: expiry };
        tx.create(user, { ...enrolled, lastPlanId: payment.plan.id });
        if (gymId !== defaultGymId) {
          tx.set(store.collection("users").doc(uid), { id: uid, personId: enrolled.personId, role: "client", gymId }, { merge: true });
        }
        tx.create(initialPayment, { ...payment, paidOn, days: payment.plan.days, userId: uid, date, recordedAt: Timestamp.fromDate(now), paymentExpiryDate: expiry });
        tx.set(credentials, { uid, salt, hash, pinKey: key, sealedPin: sealPin(pin, gymId, uid) });
        tx.set(assigned, { uid, gymId, active: true });
        tx.create(completed, { uid, pinKey: key, homeCode, closedAt: date });
        tx.delete(ticket);
        return { id: uid, homeCode };
      });
    } catch (error) {
      if (error instanceof HomeCodeCollisionError) continue;
      throw error;
    }
  }
  throw new RequestError(409, "No pudimos asignar un código personal único. Volvé a intentar.");
}
