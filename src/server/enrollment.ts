import { randomBytes, randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { gymDate, renewUntil } from "@/lib/rules";
import type { DeskData, EnrollmentPayment, User } from "@/lib/models";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection, requireGym } from "./gyms";
import { legacyPinInUse, pinDigest, pinKey, pinRef, randomPin } from "./pins";

export function signInFeed(gymId: string) {
  return gymCollection(gymId, "desk").doc("sign-ins");
}

export async function newTicket(gymId: string, ticketId: string) {
  await requireGym(gymId);
  const ticket = gymCollection(gymId, "enrollTickets").doc(ticketId);
  const completed = gymCollection(gymId, "completedEnrollments").doc(ticketId);
  const limit = gymCollection(gymId, "accessLimits").doc("enrollment");
  const now = Date.now();
  return db().runTransaction(async (tx) => {
    const [pending, done, throttle] = await tx.getAll(ticket, completed, limit);
    if (done.exists) return { status: "completed" as const };
    if (pending.exists) return { status: "pending" as const };
    const until = (throttle.get("until") as Timestamp | undefined)?.toMillis() ?? 0;
    const count = until > now ? Number(throttle.get("count")) : 0;
    if (count >= 12) throw new RequestError(429, "Hay muchas solicitudes. Consultá en recepción.");
    tx.set(limit, { count: count + 1, until: Timestamp.fromMillis(until > now ? until : now + 10 * 60_000) });
    tx.create(ticket, { createdAt: Timestamp.fromMillis(now) });
    return { status: "pending" as const };
  });
}

export async function desk(gymId: string): Promise<DeskData> {
  const [tickets, feed] = await Promise.all([
    gymCollection(gymId, "enrollTickets").orderBy("createdAt").limit(100).get(),
    signInFeed(gymId).get(),
  ]);
  return {
    tickets: tickets.docs.map((doc) => ({ id: doc.id, createdAt: (doc.get("createdAt") as Timestamp).toDate().toISOString() })),
    signInCount: feed.get("count") ?? 0,
    recentSignIns: feed.get("recent") ?? [],
  };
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
    const ref = pinRef(key);
    if ((await ref.get()).get("uid") || await legacyPinInUse(pin)) continue;
    const now = Date.now();
    const available = await db().runTransaction(async (tx) => {
      const [pending, existing] = await tx.getAll(ticket, ref);
      if (!pending.exists) throw new RequestError(404, "La solicitud ya no está pendiente.");
      if (existing.get("uid") || ((existing.get("reservedUntil") as Timestamp | undefined)?.toMillis() ?? 0) > now) return false;
      const previousKey = pending.get("reservedPinKey") as string | undefined;
      const previous = previousKey && previousKey !== key ? await tx.get(pinRef(previousKey)) : null;
      if (previous?.get("ticketId") === ticketId && previous?.get("gymId") === gymId && !previous?.get("uid")) tx.delete(previous.ref);
      tx.set(ref, { gymId, ticketId, reservedUntil: Timestamp.fromMillis(now + 15 * 60_000) });
      tx.update(ticket, { reservedPinKey: key });
      return true;
    });
    if (available) return { pin };
  }
  throw new RequestError(409, "No pudimos generar un PIN libre. Volvé a intentar.");
}

export async function closeTicket(gymId: string, ticketId: string, profile: { name: string; age: number; service: string; pin: string; payment: EnrollmentPayment; existingMemberId?: string }) {
  const { pin, payment, existingMemberId, ...details } = profile;
  const now = new Date();
  const date = Timestamp.fromDate(now);
  const expiry = payment.source === "new" ? renewUntil(gymDate(now), null, payment.days) : payment.expiryDate;
  const store = db();
  const ticket = gymCollection(gymId, "enrollTickets").doc(ticketId);
  const completed = gymCollection(gymId, "completedEnrollments").doc(ticketId);
  const key = pinKey(pin);
  const assigned = pinRef(key);
  const uid = existingMemberId ?? randomUUID();
  const user = gymCollection(gymId, "users").doc(uid);
  const initialPayment = gymCollection(gymId, "renewalOperations").doc(`${uid}_${ticketId}`);
  const salt = randomBytes(16).toString("hex");
  const hash = (await pinDigest(pin, salt)).toString("hex");
  const existingLegacy = await legacyPinInUse(pin, existingMemberId);

  return store.runTransaction(async (tx) => {
    const [pending, done, taken, current] = await tx.getAll(ticket, completed, assigned, user);
    if (done.exists) {
      const id = done.get("uid") as string;
      if (done.get("pinKey") === key && taken.get("uid") === id && taken.get("active") === true) return { id };
      throw new RequestError(409, "La solicitud ya fue cerrada. Revisá el socio en el panel.");
    }
    if (!pending.exists) throw new RequestError(404, "La solicitud ya no está pendiente.");
    const holdsPin = taken.get("ticketId") === ticketId && taken.get("gymId") === gymId;
    const reserved = ((taken.get("reservedUntil") as Timestamp | undefined)?.toMillis() ?? 0) > Date.now();
    if ((taken.get("uid") && taken.get("uid") !== uid) || (reserved && !holdsPin) || existingLegacy) {
      throw new RequestError(409, "Ese PIN ya está ocupado. Elegí otro o sorteá uno.");
    }
    if (existingMemberId && !current.exists) throw new RequestError(404, "Socio inexistente en este gimnasio.");
    const loginId = current.exists ? current.get("loginId") as string : `socio-${uid.slice(0, 24)}`;
    const credentials = gymCollection(gymId, "memberCredentials").doc(loginId);
    const previousCredential = current.exists ? await tx.get(credentials) : null;
    if (previousCredential?.get("pinKey")) throw new RequestError(409, "Ese socio ya tiene PIN. Podés cambiarlo desde Socios.");
    const previousKey = pending.get("reservedPinKey") as string | undefined;
    const previous = previousKey && previousKey !== key ? await tx.get(pinRef(previousKey)) : null;
    if (previous?.get("ticketId") === ticketId && previous?.get("gymId") === gymId && !previous?.get("uid")) tx.delete(previous.ref);
    if (current.exists) tx.update(user, { ...details, paymentExpiryDate: expiry });
    else tx.create(user, { ...details, id: uid, loginId, gender: null, currentWeight: null, paymentExpiryDate: expiry } satisfies User);
    tx.create(initialPayment, { ...payment, userId: uid, date, paymentExpiryDate: expiry });
    tx.set(credentials, { uid, salt, hash, pinKey: key });
    tx.set(assigned, { uid, gymId, active: true });
    tx.create(completed, { uid, pinKey: key, closedAt: date });
    tx.delete(ticket);
    return { id: uid };
  });
}
