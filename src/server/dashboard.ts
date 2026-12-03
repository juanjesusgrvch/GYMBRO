import type { DocumentSnapshot, Query, Timestamp } from "firebase-admin/firestore";
import { defaultGymId, type StaffRole } from "@/lib/access";
import type { CollectionEntry, DateOnly, GymMetrics, MemberDetail, MemberRosterPage, MemberRosterQuery, ReceptionDay, RenewalMember, Routine, User } from "@/lib/models";
import { addCalendarDays, gymDate, isExpired } from "@/lib/rules";
import { RequestError } from "./errors";
import { gymCollection } from "./gyms";
import { db } from "./firebase";
import { revealPin } from "./pin-vault";
import { legacyPinOwner, pinKey, pinRef } from "./pins";

const pageSize = 15;
const localMidnight = (date: DateOnly) => new Date(`${date}T00:00:00-03:00`);
const readDate = (doc: DocumentSnapshot) => (doc.get("date") as Timestamp | undefined)?.toDate().toISOString() ?? null;
const age = (user: Pick<User, "age" | "birthYear">) => user.birthYear
  ? Number(gymDate().slice(0, 4)) - user.birthYear : user.age;
const gender = (value: unknown) => {
  const code = String(value ?? "").trim().toUpperCase();
  if (["M", "MASCULINO", "HOMBRE"].includes(code)) return "M";
  if (["F", "FEMENINO", "MUJER"].includes(code)) return "F";
  return code === "X" ? "X" : null;
};

function payment(doc: DocumentSnapshot): CollectionEntry {
  return {
    id: doc.id, userId: doc.get("userId"), date: doc.get("source") === "existing" ? null : readDate(doc),
    plan: doc.get("plan.name") ?? null, amountCents: doc.get("amountCents") ?? null,
    paymentExpiryDate: doc.get("paymentExpiryDate") ?? null, prepaid: ["existing", "prepaid"].includes(doc.get("source")),
  };
}

async function payments(gymId: string, filter: (query: Query) => Query) {
  const result = await filter(gymCollection(gymId, "renewalOperations")).orderBy("date", "desc").get();
  return result.docs.map(payment);
}

function dateRange(query: Query, from: DateOnly, to: DateOnly) {
  return query.where("date", ">=", localMidnight(from)).where("date", "<", localMidnight(to));
}

export async function receptionDay(gymId: string, date: DateOnly): Promise<ReceptionDay> {
  const next = addCalendarDays(date, 1);
  const [attendance, received] = await Promise.all([
    dateRange(gymCollection(gymId, "attendanceLogs"), date, next).orderBy("date", "desc").get(),
    payments(gymId, (query) => dateRange(query, date, next)),
  ]);
  const collected = received.filter((entry) => entry.date !== null);
  const todayPayments = date === gymDate() ? collected : [];
  const ids = [...new Set([...attendance.docs.map((doc) => doc.get("userId") as string), ...todayPayments.map(({ userId }) => userId)])];
  const profiles = gymCollection(gymId, "users");
  const members = ids.length ? await db().getAll(...ids.map((id) => profiles.doc(id)), { fieldMask: ["name"] }) : [];
  const names = new Map(members.map((profile) => [profile.id, profile.get("name") as string ?? "Socio"]));
  return {
    date, receivedTotalCents: collected.reduce((sum, entry) => sum + (entry.amountCents ?? 0), 0),
    visits: attendance.docs.map((doc) => ({
      id: doc.id, userId: doc.get("userId"), name: names.get(doc.get("userId")) ?? "Socio", date: readDate(doc)!,
    })),
    payments: todayPayments.map((entry) => ({ ...entry, name: names.get(entry.userId) ?? "Socio" })),
  };
}

export async function renewalMember(gymId: string, lookup: { uid: string } | { pin: string }): Promise<RenewalMember> {
  const uid = "uid" in lookup ? lookup.uid : await memberIdFromPin(gymId, lookup.pin);
  if (!uid) throw new RequestError(404, "No encontramos un socio dado de alta con ese PIN.");
  const [profile, prior] = await Promise.all([
    gymCollection(gymId, "users").doc(uid).get(),
    payments(gymId, (query) => query.where("userId", "==", uid).limit(1)),
  ]);
  if (typeof profile.get("loginId") !== "string" || profile.get("archived") === true) {
    throw new RequestError(404, "No encontramos un socio dado de alta.");
  }
  return { id: uid, name: profile.get("name"), paymentExpiryDate: profile.get("paymentExpiryDate") ?? null, lastPayment: prior[0] ?? null };
}

async function memberIdFromPin(gymId: string, pin: string): Promise<string | undefined> {
  const assigned = await pinRef(pinKey(pin)).get();
  if (assigned.get("active") === true && assigned.get("gymId") === gymId) return assigned.get("uid");
  return gymId === defaultGymId ? legacyPinOwner(pin) : undefined;
}

export async function receptionMonth(gymId: string, from: DateOnly, to: DateOnly) {
  const logs = await dateRange(gymCollection(gymId, "attendanceLogs"), from, to).get();
  const counts: Record<string, number> = {};
  for (const log of logs.docs) {
    const date = readDate(log);
    if (date) {
      const day = gymDate(new Date(date));
      counts[day] = (counts[day] ?? 0) + 1;
    }
  }
  return counts;
}

async function registeredMembers(gymId: string) {
  const data = await gymCollection(gymId, "users").orderBy("name")
    .select("name", "loginId", "archived", "paymentExpiryDate", "age", "birthYear", "gender", "lastPlanId").get();
  return data.docs.filter((doc) => typeof doc.get("loginId") === "string");
}

const normalizeName = (value: string) => value.trim().toLocaleLowerCase("es").normalize("NFD").replace(/\p{Diacritic}/gu, "");

async function legacyPlans(gymId: string, members: Set<string>) {
  const latest = new Map<string, { date: number; operation: string; plan: string | null }>();
  if (!members.size) return latest;
  const ledger = await gymCollection(gymId, "renewalOperations").select("userId", "plan.id", "date", "recordedAt").get();
  for (const receipt of ledger.docs) {
    const uid = receipt.get("userId") as string;
    if (!members.has(uid)) continue;
    const timestamp = (receipt.get("recordedAt") ?? receipt.get("date")) as Timestamp | undefined;
    const date = timestamp?.toMillis() ?? 0;
    const prior = latest.get(uid);
    if (!prior || date > prior.date || (date === prior.date && receipt.id > prior.operation)) {
      latest.set(uid, { date, operation: receipt.id, plan: receipt.get("plan.id") ?? null });
    }
  }
  return latest;
}

export async function dashboardRoster(gymId: string, filters: MemberRosterQuery): Promise<MemberRosterPage> {
  const today = gymDate();
  const pinMember = filters.pin ? await memberIdFromPin(gymId, filters.pin) : undefined;
  const candidates = filters.pin
    ? pinMember ? [await gymCollection(gymId, "users").doc(pinMember).get()] : []
    : await registeredMembers(gymId);
  const name = normalizeName(filters.name ?? "");
  let matches = candidates.filter((doc) => {
    if (typeof doc.get("loginId") !== "string" || doc.get("archived") === true) return false;
    if (name && !normalizeName(String(doc.get("name") ?? "")).includes(name)) return false;
    if (filters.gender && gender(doc.get("gender")) !== filters.gender) return false;
    if (!filters.status) return true;
    const expiry = doc.get("paymentExpiryDate") as DateOnly | null;
    if (!expiry) return false;
    const expired = isExpired(expiry, today);
    if (filters.status === "expired") return expired;
    return !expired && (filters.status !== "expiring" || expiry < addCalendarDays(today, 3));
  });
  if (filters.planId) {
    const withoutSnapshot = new Set(matches.filter((doc) => doc.get("lastPlanId") === undefined).map((doc) => doc.id));
    const previous = await legacyPlans(gymId, withoutSnapshot);
    matches = matches.filter((doc) => (doc.get("lastPlanId") ?? previous.get(doc.id)?.plan) === filters.planId);
  }
  const perPage = 10;
  const total = matches.length;
  const pageCount = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(filters.page, pageCount);
  const start = (page - 1) * perPage;
  const rows = matches.slice(start, start + perPage).map((doc) => ({
    id: doc.id, name: doc.get("name") as string, paymentExpiryDate: doc.get("paymentExpiryDate") as DateOnly | null ?? null,
  }));
  return { page, pageCount, total, rows };
}

async function accessibleMember(gymId: string, uid: string, role?: StaffRole) {
  const refs = [gymCollection(gymId, "users").doc(uid).get()];
  if (role === "instructor") refs.push(gymCollection(gymId, "attendanceLogs").doc(`${uid}_${gymDate()}`).get());
  const [profile, visit] = await Promise.all(refs);
  if (typeof profile.get("loginId") !== "string" || profile.get("archived") === true || (visit && !visit.exists)) {
    throw new RequestError(403, "Este socio no está disponible para tu rol.");
  }
  return profile.data() as User;
}

export async function dashboardMember(gymId: string, uid: string, role: StaffRole, page: number): Promise<MemberDetail> {
  const user = await accessibleMember(gymId, uid);
  const member = { id: uid, name: user.name, age: age(user), birthYear: user.birthYear,
    gender: gender(user.gender), paymentExpiryDate: user.paymentExpiryDate ?? null };
  const docs = await gymCollection(gymId, "routines").where("userId", "==", uid).get();
  const routines = docs.docs.map((doc) => doc.data() as Routine).sort((a, b) => a.routineName.localeCompare(b.routineName, "es"));
  if (role === "instructor") {
    const visit = await gymCollection(gymId, "attendanceLogs").doc(`${uid}_${gymDate()}`).get();
    return { member, routines, canRevealPin: visit.exists };
  }
  const offset = page * pageSize;
  const [attendance, paid] = await Promise.all([
    gymCollection(gymId, "attendanceLogs").where("userId", "==", uid).orderBy("date", "desc").offset(offset).limit(pageSize + 1).get(),
    payments(gymId, (query) => query.where("userId", "==", uid).offset(offset).limit(pageSize + 1)),
  ]);
  return { member, routines, canRevealPin: true, history: {
    visits: attendance.docs.slice(0, pageSize).flatMap((doc) => readDate(doc) ?? []),
    payments: paid.slice(0, pageSize),
    next: attendance.size > pageSize || paid.length > pageSize ? page + 1 : null,
  } };
}

export async function dashboardPin(gymId: string, uid: string, role: StaffRole) {
  const profile = await accessibleMember(gymId, uid, role);
  const credential = await gymCollection(gymId, "memberCredentials").doc(profile.loginId).get();
  const encrypted = credential.get("sealedPin");
  return { pin: typeof encrypted === "string" && credential.get("uid") === uid ? revealPin(encrypted, gymId, uid) : null };
}

export async function dashboardMetrics(gymId: string): Promise<GymMetrics> {
  const users = await registeredMembers(gymId);
  const ages: GymMetrics["ages"] = [
    { from: 15, to: 19, m: 0, f: 0 }, { from: 20, to: 29, m: 0, f: 0 },
    { from: 30, to: 39, m: 0, f: 0 }, { from: 40, to: null, m: 0, f: 0 },
  ];
  for (const doc of users) {
    const years = age(doc.data() as User);
    const code = gender(doc.get("gender"));
    if (!Number.isFinite(years)) continue;
    const range = ages.find(({ from, to }) => years >= from && (to === null || years <= to));
    if (range && code === "M") range.m++;
    if (range && code === "F") range.f++;
  }
  return { total: users.length, ages };
}
