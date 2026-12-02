import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/[action]/route";
import { GET as reviewImage } from "../src/app/resenas/[gymId]/fondo/[assetId]/route";
import type { ReviewSettings } from "../src/lib/reviews";
import { publicReview } from "../src/server/reviews";
import type { AdminData, DeskData, HomeData, TrainingData, VariantProgress, WorkoutLog } from "../src/lib/models";
import { addCalendarDays, gymDate, renewUntil } from "../src/lib/rules";
import { adminAuth, db, storageBucket } from "../src/server/firebase";
import { checkIn } from "../src/server/members";
import { issueHomeCode } from "../src/server/home-access";
import { gymCollection, saveGym, setupDevAccess } from "../src/server/gyms";

async function request<T>(action: string, body: object = {}, token?: string, expected = 200, gymId?: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (gymId) headers["X-Gym-Id"] = gymId;
  const response = await POST(new NextRequest(`http://localhost:3000/api/${action}`, {
    method: "POST", body: JSON.stringify(body), headers,
  }), { params: Promise.resolve({ action }) });
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data as T;
}

async function firebaseSignIn(method: string, payload: object, expected = 200) {
  const response = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=demo-key`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, returnSecureToken: true }) },
  );
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return String(data.idToken ?? "");
}

assert.ok(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
process.env.FIREBASE_PROJECT_ID = process.env.GCLOUD_PROJECT ?? "demo-gympro";
process.env.PIN_PEPPER = "integration-tests";

function qrKey({ checkInUrl }: AdminData) {
  return new URL(checkInUrl).searchParams.get("qr")!;
}

test("Auth, asistencia, cuotas y progreso separados por variante", async () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `admin-${suffix}@gympro.test`;
  const password = "Gp9!" + randomUUID();
  const admin = await adminAuth().createUser({ email, password });
  await adminAuth().setCustomUserClaims(admin.uid, { admin: true });
  const adminToken = await firebaseSignIn("signInWithPassword", { email, password });

  await request("admin", {}, adminToken, 404);
  assert.equal((await db().collection("gyms").doc("principal").get()).exists, false);
  await saveGym("principal", "Gimnasio principal de prueba", true);

  const loginId = `socia-${suffix}`;
  const profile = { loginId, pin: "0426", name: "Socia de prueba", age: 28, gender: "Femenino", currentWeight: 64 };
  const { id: userId } = await request<{ id: string }>("member", profile, adminToken);
  const { id: stranger } = await request<{ id: string }>("member", { ...profile, loginId: `otra-${suffix}`, pin: "8916" }, adminToken);
  const qr = qrKey(await request<AdminData>("admin", {}, adminToken));
  await request("pin-login", { gymId: "principal", qrKey: qr, pin: "1111" }, undefined, 401);
  const scan = { gymId: "principal", qrKey: qr, pin: "0426" };
  const [{ token }] = await Promise.all([
    request<{ token: string }>("pin-login", scan),
    request<{ token: string }>("pin-login", scan),
  ]);
  const session = await firebaseSignIn("signInWithCustomToken", { token });
  await request("check-in", {}, session, 404);
  assert.equal((await db().collection("attendanceLogs").where("userId", "==", userId).get()).size, 1);
  const initialHome = await request<HomeData>("home", {}, session);
  assert.deepEqual(initialHome.user, { name: profile.name, age: profile.age, currentWeight: profile.currentWeight, paymentExpiryDate: null });
  assert.equal(initialHome.membershipStatus, "unregistered");
  await request("home", {}, undefined, 401);
  await request("home", {}, adminToken, 403);

  const memberRef = db().collection("users").doc(userId);
  for (const [offset, status] of [[4, "active"], [3, "expiring"], [1, "expiring"], [0, "expired"], [-1, "expired"]] as const) {
    const paymentExpiryDate = addCalendarDays(initialHome.today, offset);
    await memberRef.update({ paymentExpiryDate });
    const home = await request<HomeData>("home", {}, session);
    assert.equal(home.membershipStatus, status);
    assert.equal(home.user.paymentExpiryDate, paymentExpiryDate);
  }
  await memberRef.update({ paymentExpiryDate: null });
  assert.equal(initialHome.attendanceToday, true);
  await checkIn(userId, new Date("2026-10-16T02:59:59Z"));
  await checkIn(userId, new Date("2026-10-16T03:00:00Z"));
  assert.equal((await db().collection("attendanceLogs").where("userId", "==", userId).get()).size, 3);

  const renewal = { userId, days: 7, operationId: randomUUID() };
  await request("renew", renewal, session, 403);
  await Promise.all([request("renew", renewal, adminToken), request("renew", renewal, adminToken)]);
  await Promise.all([
    request("renew", { userId, days: 1, operationId: randomUUID() }, adminToken),
    request("renew", { userId, days: 30, operationId: randomUUID() }, adminToken),
  ]);
  const today = gymDate();
  const afterWeek = renewUntil(today, null, 7);
  assert.equal((await request<HomeData>("home", {}, session)).user.paymentExpiryDate,
    renewUntil(today, renewUntil(today, afterWeek, 1), 30));

  const exerciseInput = {
    name: "Press", muscleGroup: "Pecho", techniqueRecommendation: "Controlá el descenso.",
    variants: [{ variantName: "Barra" }, { variantName: "Mancuernas" }],
  };
  const { id: exerciseId } = await request<{ id: string }>("exercise", exerciseInput, adminToken);
  const variants = (await db().collection("exerciseBank").doc(exerciseId).get()).get("variants");
  const bar: string = variants[0].variantId;
  const dumbbells: string = variants[1].variantId;
  const routineInput = { routineName: "Torso", exercises: [{ baseExerciseId: exerciseId, defaultVariantId: bar, targetSets: 3 }] };
  const { id: routineId } = await request<{ id: string }>("routine", { userId, ...routineInput }, adminToken);
  const otherRoutine = await request<{ id: string }>("routine", { userId: stranger, ...routineInput }, adminToken);
  await request("start", { routineId: otherRoutine.id }, session, 404);
  assert.deepEqual((await request<HomeData>("home", {}, session)).routines.map(({ id }) => id), [routineId]);

  const firstSession = await request<TrainingData>("start", { routineId }, session);
  const workoutId = firstSession.workout.id;
  const barSet = { workoutId, exerciseId, variantId: bar, index: 0, weight: 42, reps: 8 };
  await request("series", barSet, session);
  assert.equal((await request<WorkoutLog>("series", barSet, session)).series.length, 1);
  await request("series", { ...barSet, variantId: dumbbells, index: 1, weight: 16, reps: 10 }, session);
  await request("series", { ...barSet, index: 2, weight: 40, reps: 12 }, session);
  assert.equal((await request<TrainingData>("start", { routineId }, session)).workout.series.length, 3);
  await request("finish", { workoutId }, session);
  const next = await request<TrainingData>("start", { routineId }, session);
  assert.notEqual(next.workout.id, workoutId);

  async function progress(variantId: string) {
    return request<VariantProgress>("progress", { workoutId: next.workout.id, exerciseId, variantId }, session);
  }
  assert.deepEqual(await progress(bar), { last: { weight: 40, reps: 12 }, record: { weight: 42, reps: 8 } });
  assert.deepEqual(await progress(dumbbells), { last: { weight: 16, reps: 10 }, record: { weight: 16, reps: 10 } });
});

test("QR, inscripciones y permisos aislados por gimnasio", async () => {
  const suffix = randomUUID().slice(0, 8);
  const password = "Gp9!" + randomUUID();
  const ownerKey = "Gp9!" + randomUUID();
  const instructorKey = "Gp9!" + randomUUID();
  const devEmail = `dev-${suffix}@gympro.test`;
  await setupDevAccess(devEmail, password);
  const devToken = await firebaseSignIn("signInWithPassword", { email: devEmail, password });
  const gymId = `gym-${suffix}`;
  const otherGym = `otro-${suffix}`;
  await request("staff-accounts", {}, devToken, 404, gymId);
  await request("gym-save", { gymId, name: "Gimnasio A", createOnly: true }, devToken);
  await request("gym-save", { gymId, name: "Nombre duplicado", createOnly: true }, devToken, 409);
  await request("gym-save", { gymId: otherGym, name: "Gimnasio B", createOnly: false }, devToken, 404);
  assert.equal((await db().collection("gyms").doc(otherGym).get()).exists, false);
  await request("gym-save", { gymId: otherGym, name: "Gimnasio B", createOnly: true }, devToken);

  const owner = `dueno-${suffix}@gympro.test`;
  const instructor = `instructor-${suffix}@gympro.test`;
  await request("staff-save", { role: "admin", email: owner, password: ownerKey }, devToken, 200, gymId);
  await request("staff-save", { role: "admin", email: `extra-${suffix}@gympro.test`, password: "Gp9!" + randomUUID() }, devToken, 409, gymId);
  const { id: instructorId } = await request<{ id: string }>("staff-save", { role: "instructor", email: instructor, password: instructorKey }, devToken, 200, gymId);
  const newKey = "Gp9!" + randomUUID();
  await request("staff-save", { role: "instructor", email: `otra-${suffix}@gympro.test`, password: ownerKey }, devToken, 409, otherGym);
  await request("staff-key", { uid: instructorId, password: ownerKey }, devToken, 409, gymId);
  await assert.rejects(setupDevAccess(devEmail, ownerKey, true), /reservada/);
  await request("staff-save", { role: "instructor", email: instructor, password: newKey }, devToken, 409, gymId);
  await firebaseSignIn("signInWithPassword", { email: instructor, password: instructorKey });
  await request("staff-key", { uid: instructorId, password: newKey }, devToken, 404, otherGym);
  await request("staff-key", { uid: instructorId, password: newKey }, devToken, 200, gymId);
  await firebaseSignIn("signInWithPassword", { email: instructor, password: instructorKey }, 400);
  const ownerToken = await firebaseSignIn("signInWithPassword", { email: owner, password: ownerKey });
  const instructorToken = await firebaseSignIn("signInWithPassword", { email: instructor, password: newKey });
  await request("staff-key", { uid: instructorId, password }, ownerToken, 403, gymId);
  await request("staff-key", { uid: instructorId, password }, instructorToken, 403, gymId);
  await assert.rejects(setupDevAccess(owner, password), /otra cuenta/);
  await assert.rejects(setupDevAccess(owner, password, true), /otra cuenta/);
  await request("gyms", {}, ownerToken, 403);
  await request("admin", {}, ownerToken, 403, otherGym);
  assert.equal((await request<AdminData>("admin", {}, ownerToken)).gym.name, "Gimnasio A");
  const realGyms = await request<AdminData["gym"][]>("gyms", {}, devToken);
  assert.ok(realGyms.some(({ id }) => id === gymId));
  await request("prototype-save", { name: "Prueba", url: "https://example.com/demo" }, devToken, 200, gymId);
  await request("prototypes", {}, ownerToken, 403);
  await request("desk", {}, ownerToken, 403, otherGym);
  await request("admin", {}, instructorToken, 403, otherGym);

  const review = { name: "Reseñas del gimnasio A", mapsUrl: "https://g.page/r/abc/review" };
  const unpublished = await request<ReviewSettings>("review-settings", {}, ownerToken);
  assert.equal(unpublished.name, "Gimnasio A");
  assert.equal(new URL(unpublished.pageUrl).pathname, `/resenas/${gymId}`);
  assert.equal(await publicReview(gymId), null);
  await request("review-settings", {}, instructorToken, 403);
  await request("review-save", review, instructorToken, 403);
  await request("review-save", review, ownerToken, 403, otherGym);
  await request("review-save", { ...review, mapsUrl: "https://example.com/maps" }, ownerToken, 400);
  const published = await request<ReviewSettings>("review-save", review, ownerToken);
  assert.equal(published.pageUrl, unpublished.pageUrl);
  assert.deepEqual(await publicReview(gymId), { ...review, backgroundUrl: null });
  assert.equal(await publicReview(otherGym), null);
  await request("review-save", { ...review, name: "Reseñas del gimnasio B" }, devToken, 200, otherGym);
  assert.equal((await publicReview(otherGym))?.name, "Reseñas del gimnasio B");

  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    const background = await sharp({
      create: { width: 72, height: 128, channels: 3, background: "#243a1e" },
    }).webp().toBuffer();
    const uploaded = await request<ReviewSettings>("review-save", { ...review, background: background.toString("base64") }, ownerToken);
    const assetId = uploaded.backgroundUrl!.split("/").at(-1)!;
    const assetPath = `review-backgrounds/${gymId}/${assetId}.webp`;
    const url = new Request("http://localhost:3000" + uploaded.backgroundUrl);
    const response = await reviewImage(url, { params: Promise.resolve({ gymId, assetId }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).height, 128);
    assert.equal((await reviewImage(url, { params: Promise.resolve({ gymId: otherGym, assetId }) })).status, 404);

    const bucket = storageBucket();
    const direct = await fetch(`http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${bucket.name}/o/${encodeURIComponent(assetPath)}?alt=media`);
    assert.ok(direct.status === 401 || direct.status === 403, `Acceso directo a Storage: ${direct.status}`);

    const presaved = await request<ReviewSettings>("review-save", { ...review, mapsUrl: "https://maps.app.goo.gl/abc" }, ownerToken);
    assert.equal(presaved.backgroundUrl, uploaded.backgroundUrl);
    const removed = await request<ReviewSettings>("review-save", { ...review, background: null }, ownerToken);
    assert.equal(removed.backgroundUrl, null);
    assert.equal(removed.pageUrl, unpublished.pageUrl);
    assert.equal((await reviewImage(url, { params: Promise.resolve({ gymId, assetId }) })).status, 404);
    assert.equal((await bucket.file(assetPath).exists())[0], false);
  }

  const qr = qrKey(await request<AdminData>("admin", {}, instructorToken));
  const otherQr = qrKey(await request<AdminData>("admin", {}, devToken, 200, otherGym));
  assert.notEqual(qr, otherQr);
  const ticketId = randomUUID().replaceAll("-", "");
  const secondTicketId = randomUUID().replaceAll("-", "");
  await request("enroll-request", { gymId, ticketId }, undefined, 400);
  await request("enroll-request", { gymId, qrKey: otherQr, ticketId }, undefined, 403);
  await request("enroll-request", { gymId, qrKey: qr, ticketId });
  await request("enroll-request", { gymId, qrKey: qr, ticketId });
  await request("enroll-request", { gymId: otherGym, qrKey: otherQr, ticketId: secondTicketId });
  await request("desk", {}, undefined, 401);
  const pending = await request<DeskData>("desk", {}, instructorToken);
  assert.deepEqual(pending.tickets.map(({ id }) => id), [ticketId]);
  await request("enroll-pin", { ticketId: secondTicketId }, instructorToken, 404);
  const { pin } = await request<{ pin: string }>("enroll-pin", { ticketId }, instructorToken);
  const reserved = await request<{ pin: string }>("enroll-pin", { ticketId: secondTicketId }, devToken, 200, otherGym);
  assert.match(pin, /^\d{4}$/);
  assert.notEqual(reserved.pin, pin);

  const details = { ticketId, name: "Persona de prueba", age: 31, service: "Musculación", pin,
    payment: { source: "new", days: 30, amountCents: 350_000 } };
  await request("enroll-close", { ...details, pin: reserved.pin }, instructorToken, 409);
  const { id: userId } = await request<{ id: string }>("enroll-close", details, instructorToken);
  assert.equal((await request<{ id: string }>("enroll-close", details, instructorToken)).id, userId);
  await request("enroll-close", { ...details, ticketId: secondTicketId }, devToken, 409, otherGym);
  assert.deepEqual((await request<DeskData>("desk", {}, instructorToken)).tickets, []);

  await request("pin-login", { gymId, pin }, undefined, 400);
  await request("pin-login", { gymId, qrKey: otherQr, pin }, undefined, 403);
  await request("pin-login", { gymId: otherGym, qrKey: otherQr, pin }, undefined, 401);
  const { code } = await issueHomeCode(userId, gymId);
  await request("home-login", { pin }, undefined, 400);
  await request("home-login", { code, pin: reserved.pin }, undefined, 401);
  const homeLogin = await request<{ token: string }>("home-login", { code, pin });
  const homeSession = await firebaseSignIn("signInWithCustomToken", { token: homeLogin.token });
  const beforeScan = await request<HomeData>("home", {}, homeSession);
  assert.equal(beforeScan.user.name, details.name);
  assert.equal(beforeScan.attendanceToday, false);
  await request("check-in", {}, homeSession, 404);
  assert.equal((await gymCollection(gymId, "attendanceLogs").get()).size, 0);
  assert.equal((await request<DeskData>("desk", {}, instructorToken)).signInCount, 0);

  const body = { gymId, qrKey: qr, pin };
  const { token } = await request<{ token: string }>("pin-login", body);
  const second = await request<{ token: string }>("pin-login", body);
  const session = await firebaseSignIn("signInWithCustomToken", { token });
  const secondSession = await firebaseSignIn("signInWithCustomToken", { token: second.token });
  await request("desk", {}, session, 403);
  await Promise.all([request("home", {}, session), request("home", {}, secondSession)]);
  await request("check-in", {}, session, 404);
  const replacement = await request<{ code: string }>("home-access-code", {}, session);
  await request("home-login", { code, pin }, undefined, 401);
  await request("home-login", { code: replacement.code, pin });
  assert.equal((await gymCollection(gymId, "attendanceLogs").get()).size, 1);
  const activity = await request<DeskData>("desk", {}, instructorToken);
  assert.equal(activity.signInCount, 1);
  assert.deepEqual(activity.recentSignIns, [{ name: details.name, sequence: 1 }]);
  const home = await request<HomeData>("home", {}, session);
  assert.equal(home.user.name, details.name);
  assert.equal(home.attendanceToday, true);
  assert.equal(home.membershipStatus, "active");
  assert.equal(home.user.paymentExpiryDate, renewUntil(home.today, null, 30));
  const payment = await gymCollection(gymId, "renewalOperations").doc(`${userId}_${ticketId}`).get();
  assert.equal(payment.get("amountCents"), 350_000);

  const admin = await request<AdminData>("admin", {}, ownerToken);
  assert.deepEqual(admin.visits, { day: 1, month: 1 });
  assert.equal(admin.users[0].service, details.service);
  assert.equal(new URL(admin.checkInUrl).searchParams.get("gym"), gymId);
  assert.deepEqual((await request<AdminData>("admin", {}, devToken, 200, otherGym)).users, []);
  await request("renew", { userId, operationId: randomUUID(), days: 30 }, instructorToken, 403);

  const exercise = await request<{ id: string }>("exercise", {
    name: "Remo", muscleGroup: "Espalda", techniqueRecommendation: "Controlá el regreso.", variants: [{ variantName: "Polea" }],
  }, ownerToken);
  const catalog = await request<AdminData>("admin", {}, instructorToken);
  const { id: routineId } = await request<{ id: string }>("routine", { userId, routineName: "Día 1", exercises: [{
    baseExerciseId: exercise.id, defaultVariantId: catalog.exercises[0].variants[0].variantId, targetSets: 3,
  }] }, instructorToken);
  assert.deepEqual((await request<HomeData>("home", {}, session)).routines.map(({ id }) => id), [routineId]);
  const training = await request<TrainingData>("start", { routineId }, homeSession);
  assert.equal(training.routine.userId, userId);
  const updated = await request<WorkoutLog>("series", {
    workoutId: training.workout.id, exerciseId: exercise.id, variantId: catalog.exercises[0].variants[0].variantId,
    index: 0, weight: 30, reps: 10,
  }, homeSession);
  assert.equal(updated.series.length, 1);
  assert.equal((await gymCollection(gymId, "attendanceLogs").get()).size, 1);

  const legacy = { id: randomUUID() };
  await gymCollection(otherGym, "users").doc(legacy.id).create({
    id: legacy.id, loginId: "anterior", name: "Socia anterior", gender: "Femenino", currentWeight: 52, age: 28, paymentExpiryDate: null,
  });
  const paid = { ...details, ticketId: secondTicketId, pin: reserved.pin, existingMemberId: legacy.id,
    payment: { source: "existing", expiryDate: addCalendarDays(gymDate(), 12) } };
  await request("enroll-close", { ...paid, payment: { source: "existing", expiryDate: "2026-02-30" } }, devToken, 400, otherGym);
  assert.equal((await request<{ id: string }>("enroll-close", paid, devToken, 200, otherGym)).id, legacy.id);
  const members = (await request<AdminData>("admin", {}, devToken, 200, otherGym)).users;
  assert.equal(members.length, 1);
  assert.equal(members[0].paymentExpiryDate, paid.payment.expiryDate);
  assert.equal(members[0].currentWeight, 52);
  assert.equal((await gymCollection(otherGym, "renewalOperations").doc(`${legacy.id}_${secondTicketId}`).get()).get("amountCents"), undefined);
});

test("Desarrollo se habilita con alta y rotación explícitas", async () => {
  const email = `dev-setup-${randomUUID().slice(0, 8)}@gympro.test`;
  const initialKey = "Gp9!" + randomUUID();
  const replacement = "Gp9!" + randomUUID();
  await assert.rejects(setupDevAccess(email, initialKey, true), /Primero creá/);
  const { id } = await setupDevAccess(email, initialKey);
  assert.equal((await setupDevAccess(email, replacement)).id, id);
  await firebaseSignIn("signInWithPassword", { email, password: initialKey });
  await firebaseSignIn("signInWithPassword", { email, password: replacement }, 400);
  assert.equal((await setupDevAccess(email, replacement, true)).id, id);
  await firebaseSignIn("signInWithPassword", { email, password: initialKey }, 400);
  const token = await firebaseSignIn("signInWithPassword", { email, password: replacement });
  await request("gyms", {}, token);
});
