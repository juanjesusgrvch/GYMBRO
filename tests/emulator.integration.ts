import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/[action]/route";
import { GET as reviewImage } from "../src/app/resenas/[gymId]/fondo/[assetId]/route";
import { hostedGymproOrigin, type ReviewSettings } from "../src/lib/reviews";
import { publicReview } from "../src/server/reviews";
import { prototypeReview } from "../src/server/prototypes";
import type { AdminData, DeskData, EnrollmentDraft, GymMetrics, HomeData, HostedPrototype, MemberDetail, MemberRosterPage, PrototypeInventoryData, ReceptionDay, RenewalMember, RoutinePreference, RoutineSuggestion, TrainingData, VariantProgress, WorkoutHistoryPage, WorkoutLog } from "../src/lib/models";
import { addCalendarDays, gymDate, renewUntil } from "../src/lib/rules";
import { adminAuth, db, storageBucket } from "../src/server/firebase";
import { checkIn } from "../src/server/members";
import { grantExistingDevAccess, gymCollection, gymQrKey, saveGym, setupDevAccess } from "../src/server/gyms";
import { pinKey, pinRef } from "../src/server/pins";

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

async function expectDirectFirestoreDenied(path: string, method: string, token?: string, fields?: object) {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.FIREBASE_PROJECT_ID;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`http://${host}/v1/projects/${project}/databases/(default)/documents/${path}`, {
    method, headers, body: fields ? JSON.stringify({ fields }) : undefined,
  });
  assert.equal(response.status, 403, `${method} ${path}`);
  const data = await response.json();
  assert.equal(data.error?.status, "PERMISSION_DENIED");
}

function qrKey({ checkInUrl }: AdminData) {
  assert.ok(checkInUrl);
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
  assert.equal((await request<AdminData>("admin", {}, adminToken)).checkInUrl, undefined);
  const qr = await gymQrKey("principal");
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
  const builtInPress = (await request<AdminData>("admin", {}, adminToken)).exercises.find(({ name }) => name === "Press de Banca")!;
  const dumbbellBench = builtInPress.variants.find(({ variantName, implement }) => variantName === "Plano" && implement === "Mancuernas")!;
  const libraryRoutine = await request<{ id: string }>("routine", {
    userId: stranger, routineName: "Catálogo base",
    exercises: [{ baseExerciseId: builtInPress.id, defaultVariantId: dumbbellBench.variantId, targetSets: 3 }],
  }, adminToken);
  assert.equal((await db().collection("routines").doc(libraryRoutine.id).get()).get("exercises")[0].defaultVariantId, dumbbellBench.variantId);
  assert.deepEqual(initialHome.user, { name: profile.name, age: profile.age, currentWeight: profile.currentWeight, paymentExpiryDate: null });
  assert.equal(initialHome.membershipStatus, "unregistered");
  await request("home", {}, undefined, 401);
  await request("home", {}, adminToken, 403);

  const memberRef = db().collection("users").doc(userId);
  await expectDirectFirestoreDenied(`users/${stranger}`, "GET");
  await expectDirectFirestoreDenied(`users/${stranger}`, "GET", session);
  await expectDirectFirestoreDenied(`users/${userId}?updateMask.fieldPaths=role`, "PATCH", session, {
    role: { stringValue: "admin" },
  });
  assert.equal((await memberRef.get()).get("role"), "client");
  await expectDirectFirestoreDenied("routines", "GET", session);
  await expectDirectFirestoreDenied("attendanceLogs?documentId=direct-test", "POST", session, {
    userId: { stringValue: userId },
  });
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

  const renewal = { userId, planId: "week", amountCents: 1000, operationId: randomUUID() };
  await request("renew", renewal, session, 403);
  await Promise.all([request("renew", renewal, adminToken), request("renew", renewal, adminToken)]);
  await Promise.all([
    request("renew", { userId, planId: "day", amountCents: 1000, operationId: randomUUID() }, adminToken),
    request("renew", { userId, planId: "month", amountCents: 1000, operationId: randomUUID() }, adminToken),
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
  const exercise = await gymCollection("principal", "exerciseBank").doc(exerciseId).get();
  assert.deepEqual(exercise.get("variants"), ["Barra", "Mancuernas"]);
  assert.equal(exercise.get("createdBy"), admin.uid);
  assert.equal(exercise.get("authorRole"), "admin");
  await expectDirectFirestoreDenied(`exerciseBank/${exerciseId}`, "GET", session);
  await expectDirectFirestoreDenied("globalExercises?documentId=direct-test", "POST", adminToken, {
    name: { stringValue: "Ejercicio de prueba" },
    createdBy: { stringValue: admin.uid },
  });
  assert.equal((await memberRef.get()).get("role"), "client");
  const [bar, dumbbells] = exercise.get("variantIds") as string[];
  await request("exercise", exerciseInput, session, 403);
  await request("exercise-delete", { id: exerciseId }, session, 403);
  const routineInput = { routineName: "Torso", exercises: [{ baseExerciseId: exerciseId, defaultVariantId: bar, targetSets: 3 }] };
  const { id: routineId } = await request<{ id: string }>("routine", { userId, ...routineInput }, adminToken);
  const otherRoutine = await request<{ id: string }>("routine", { userId: stranger, ...routineInput }, adminToken);
  await request("start", { routineId: otherRoutine.id }, session, 404);
  assert.deepEqual((await request<HomeData>("home", {}, session)).routines.map(({ id }) => id), [routineId]);

  const firstSession = await request<TrainingData>("start", { routineId }, session);
  const workoutId = firstSession.workout.id;
  await expectDirectFirestoreDenied(`workoutLogs/${workoutId}`, "GET", session);
  await request("progress", { workoutId, exerciseId: builtInPress.id, variantId: dumbbellBench.variantId }, session, 404);
  await request("progress", { workoutId, exerciseId, variantId: "inexistente" }, session, 404);
  const otherLogin = await request<{ token: string }>("pin-login", { gymId: "principal", qrKey: qr, pin: "8916" });
  const otherSession = await firebaseSignIn("signInWithCustomToken", { token: otherLogin.token });
  await request("progress", { workoutId, exerciseId, variantId: bar }, otherSession, 404);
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
  await request("exercise-delete", { id: exerciseId }, adminToken, 403);
  await exercise.ref.delete();
  assert.equal((await request<TrainingData>("start", { routineId }, session)).exercises[0].name, "Press");
  await request("series", { ...barSet, workoutId: next.workout.id }, session);
});

test("Canvas expande series y permite finalizar después de un patch del instructor", async () => {
  const suffix = randomUUID().slice(0, 8);
  const devEmail = `canvas-dev-${suffix}@gympro.test`;
  const devPassword = "Gp9!" + randomUUID();
  await setupDevAccess(devEmail, devPassword);
  const devToken = await firebaseSignIn("signInWithPassword", { email: devEmail, password: devPassword });
  const gymId = `canvas-${suffix}`;
  await request("gym-save", { gymId, name: "Gimnasio Canvas", createOnly: true }, devToken);

  const pin = String(1000 + Math.floor(Math.random() * 9000));
  const { id: userId } = await request<{ id: string }>("member", {
    loginId: `canvas-${suffix}`, pin, name: "Socio Canvas", age: 30, gender: "Otro",
  }, devToken, 200, gymId);
  const { token } = await request<{ token: string }>("pin-login", { gymId, qrKey: await gymQrKey(gymId), pin });
  const memberToken = await firebaseSignIn("signInWithCustomToken", { token });

  const instructorEmail = `canvas-instructor-${suffix}@gympro.test`;
  const instructorPassword = "Gp9!" + randomUUID();
  await request("staff-save", { role: "instructor", email: instructorEmail, password: instructorPassword }, devToken, 200, gymId);
  const instructorToken = await firebaseSignIn("signInWithPassword", { email: instructorEmail, password: instructorPassword });
  const { id: exerciseId } = await request<{ id: string }>("exercise", {
    name: "Press Canvas", muscleGroup: "Pecho", variants: [{ variantName: "Barra" }],
  }, devToken, 200, gymId);
  const catalog = await request<AdminData>("admin", {}, devToken, 200, gymId);
  const variantId = catalog.exercises.find(({ id }) => id === exerciseId)!.variants[0].variantId;
  const { id: routineId } = await request<{ id: string }>("routine", {
    userId, routineName: "Rutina Canvas", exercises: [{ baseExerciseId: exerciseId, defaultVariantId: variantId, targetSets: 3 }],
  }, devToken, 200, gymId);

  const started = await request<TrainingData>("canvas-start", { routineId }, memberToken);
  const itemId = started.routine.exercises[0].slotId ?? exerciseId;
  let revision = started.workout.revision ?? 0;
  for (const seriesIndex of [0, 2]) {
    const patched = await request<{ revision: number; active: { exercises: { exerciseId: string; series: unknown[] }[] } }>("canvas-patch", {
      sessionId: started.workout.id,
      op: { type: "set-series-field", itemId, seriesIndex, field: "reps", value: 8 + seriesIndex },
    }, memberToken);
    assert.equal(patched.revision, revision + 1);
    assert.equal(patched.active.exercises.find((entry) => entry.exerciseId === exerciseId)?.series.length, seriesIndex + 1);
    revision = patched.revision;
  }
  const instructorPatch = await request<{ revision: number }>("canvas-patch", {
    uid: userId, sessionId: started.workout.id,
    op: { type: "set-series-field", itemId, seriesIndex: 1, field: "reps", value: 9 },
  }, instructorToken, 200, gymId);
  const saved = await request<WorkoutLog & { alreadyFinished?: boolean }>("canvas-finish", {
    sessionId: started.workout.id, revision: instructorPatch.revision, saveKey: randomUUID(),
    rows: [8, 9, 10].map((reps) => ({ exerciseId, variantId, reps })),
  }, memberToken);
  assert.equal(saved.finished, true);
  assert.equal(saved.series.length, 3);
  assert.ok((saved.revision ?? 0) > instructorPatch.revision);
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
  await expectDirectFirestoreDenied(`gyms/${gymId}/staffAccounts/${instructorId}`, "GET", devToken);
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
  const globalInput = { name: "Remo global", muscleGroup: "Espalda", variants: ["Barra"], createdBy: "otro-uid" };
  const globalExercise = await request<{ id: string }>("exercise", globalInput, devToken, 200, gymId);
  const globalRef = db().collection("globalExercises").doc(globalExercise.id);
  const author = (await adminAuth().verifyIdToken(devToken)).uid;
  assert.equal((await globalRef.get()).get("createdBy"), author);
  assert.equal((await db().collection("users").doc(instructorId).get()).get("role"), "instructor");
  const [variantId] = (await globalRef.get()).get("variantIds") as string[];
  const edit = { ...globalInput, id: globalExercise.id, variants: [{ variantId, variantName: "Polea" }] };
  await request("exercise", { ...edit, name: "Remo local" }, instructorToken);
  await request("exercise", { ...edit, name: "Remo local del gimnasio A" }, ownerToken);
  await request("exercise-delete", { id: globalExercise.id }, ownerToken, 403);
  const a = await request<AdminData>("admin", {}, ownerToken);
  const b = await request<AdminData>("admin", {}, devToken, 200, otherGym);
  assert.equal(a.exercises.find(({ id }) => id === globalExercise.id)?.name, "Remo local del gimnasio A");
  assert.equal(a.exercises.find(({ id }) => id === globalExercise.id)?.variants[0].variantId, variantId);
  assert.equal(b.exercises.find(({ id }) => id === globalExercise.id)?.name, "Remo global");
  await request("exercise-global-catalog", {}, instructorToken, 403);
  await request("exercise", { ...edit, scope: "global" }, ownerToken, 403);
  await request("exercise", { ...edit, scope: "global", name: "Remo general actualizado" }, devToken, 200, gymId);
  assert.equal((await globalRef.get()).get("name"), "Remo general actualizado");
  assert.equal((await request<AdminData>("admin", {}, ownerToken)).exercises.find(({ id }) => id === globalExercise.id)?.name,
    "Remo local del gimnasio A");
  const local = await request<{ id: string }>("exercise", globalInput, instructorToken);
  assert.equal((await gymCollection(gymId, "exerciseBank").doc(local.id).get()).get("createdBy"), instructorId);
  assert.equal((await request<AdminData>("admin", {}, devToken, 200, otherGym)).exercises.some(({ id }) => id === local.id), false);
  await request("exercise-delete", local, instructorToken, 403);
  await request("exercise-delete", local, devToken, 200, gymId);
  await request("staff-key", { uid: instructorId, password }, ownerToken, 403, gymId);
  await request("staff-key", { uid: instructorId, password }, instructorToken, 403, gymId);
  await assert.rejects(setupDevAccess(owner, password), /otra cuenta/);
  await assert.rejects(setupDevAccess(owner, password, true), /otra cuenta/);
  await request("gyms", {}, ownerToken, 403);
  await request("admin", {}, ownerToken, 403, otherGym);
  assert.equal((await request<AdminData>("admin", {}, ownerToken)).gym.name, "Gimnasio A");
  const realGyms = await request<AdminData["gym"][]>("gyms", {}, devToken);
  assert.ok(realGyms.some(({ id }) => id === gymId));
  await request("prototypes", {}, ownerToken, 403);
  await request("prototype-save", {}, ownerToken, 403, gymId);
  await request("desk", {}, ownerToken, 403, otherGym);
  await request("admin", {}, instructorToken, 403, otherGym);

  const review = { name: "Reseñas del gimnasio A", mapsUrl: "https://g.page/r/abc/review" };
  const unpublished = await request<ReviewSettings>("review-settings", {}, ownerToken);
  assert.equal(unpublished.name, "Gimnasio A");
  assert.equal(new URL(unpublished.pageUrl).pathname, `/resenas/${gymId}`);
  assert.equal(new URL(unpublished.pageUrl).origin, "https://gymbro--gympro-ce7eb.us-east4.hosted.app");
  assert.equal(await publicReview(gymId), null);
  await request("review-settings", {}, instructorToken, 403);
  await request("review-save", review, instructorToken, 403);
  await request("review-save", review, ownerToken, 403, otherGym);
  await request("review-save", review, ownerToken, 403);
  await request("review-maps-save", review, ownerToken, 403);
  await request("prototype-delete", { id: randomUUID() }, ownerToken, 403);
  await request("review-save", { ...review, mapsUrl: "https://example.com/maps" }, devToken, 400, gymId);
  const published = await request<ReviewSettings>("review-save", review, devToken, 200, gymId);
  assert.equal(published.pageUrl, unpublished.pageUrl);
  assert.deepEqual(await publicReview(gymId), { ...review, backgroundUrl: null });
  assert.equal(await publicReview(otherGym), null);
  await request("review-save", { ...review, name: "Reseñas del gimnasio B" }, devToken, 200, otherGym);
  assert.equal((await publicReview(otherGym))?.name, "Reseñas del gimnasio B");

  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    const background = await sharp({
      create: { width: 72, height: 128, channels: 3, background: "#243a1e" },
    }).webp().toBuffer();
    const uploaded = await request<ReviewSettings>("review-save", { ...review, background: background.toString("base64") }, devToken, 200, gymId);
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

    const presaved = await request<ReviewSettings>("review-maps-save", { mapsUrl: "https://maps.app.goo.gl/abc" }, devToken, 200, gymId);
    assert.equal(presaved.backgroundUrl, uploaded.backgroundUrl);
    assert.equal(presaved.name, review.name);
    const removed = await request<ReviewSettings>("review-save", { ...review, background: null }, devToken, 200, gymId);
    assert.equal(removed.backgroundUrl, null);
    assert.equal(removed.pageUrl, unpublished.pageUrl);
    assert.equal((await reviewImage(url, { params: Promise.resolve({ gymId, assetId }) })).status, 404);
    assert.equal((await bucket.file(assetPath).exists())[0], false);
  }

  assert.equal((await request<AdminData>("admin", {}, instructorToken)).checkInUrl, undefined);
  const devPanel = await request<AdminData>("admin", {}, devToken, 200, gymId);
  const qr = qrKey(devPanel);
  const entryUrl = new URL(devPanel.checkInUrl!);
  assert.equal(entryUrl.origin, new URL(process.env.GYMPRO_PUBLIC_ORIGIN || hostedGymproOrigin).origin);
  assert.equal(entryUrl.pathname, "/asistencia");
  assert.equal(entryUrl.searchParams.get("gym"), gymId);
  const otherQr = qrKey(await request<AdminData>("admin", {}, devToken, 200, otherGym));
  assert.notEqual(qr, otherQr);
  await request("gym-qr-rotate", { previous: qr }, ownerToken, 403);
  await request("gym-qr-rotate", { previous: qr }, instructorToken, 403);
  const links = { whatsapp: "https://wa.me/5491112345678", facebook: "", instagram: "https://www.instagram.com/gymdemo/",
    tiktok: "", maps: "https://maps.app.goo.gl/demo" };
  await request("gym-links-save", links, instructorToken, 403);
  await request("gym-links-save", links, ownerToken, 403, otherGym);
  await request("gym-links-save", { ...links, instagram: "https://instagram.com.example.invalid/gymdemo/" }, ownerToken, 400);
  const visibleLinks = { whatsapp: links.whatsapp, instagram: links.instagram, maps: links.maps };
  assert.deepEqual(await request("gym-links-save", links, ownerToken), visibleLinks);
  assert.deepEqual(await request("gym-links", {}, devToken, 200, gymId), visibleLinks);
  assert.deepEqual(await request("gym-links", {}, devToken, 200, otherGym), { maps: review.mapsUrl });
  assert.notEqual((await publicReview(gymId))?.mapsUrl, links.maps);
  await expectDirectFirestoreDenied(`gyms/${gymId}/gymLinks/public`, "GET", ownerToken);
  const ticketId = randomUUID().replaceAll("-", "");
  const secondTicketId = randomUUID().replaceAll("-", "");
  const blockingTicket = randomUUID().replaceAll("-", "");
  await request("enroll-request", { gymId, qrKey: qr, ticketId }, undefined, 410);
  await request("enroll-open", { ticketId }, undefined, 401);
  await request("enroll-open", { ticketId }, instructorToken);
  await request("enroll-open", { ticketId }, instructorToken);
  await request("enroll-open", { ticketId: secondTicketId }, devToken, 200, otherGym);
  await request("desk", {}, undefined, 401);
  const pending = await request<DeskData>("desk", {}, instructorToken);
  assert.deepEqual(pending.tickets, []);
  await request("enroll-pin", { ticketId: secondTicketId }, instructorToken, 404);
  await request("enroll-open", { ticketId: blockingTicket }, instructorToken);
  const { pin } = await request<{ pin: string }>("enroll-pin", { ticketId }, instructorToken);
  await request<{ pin: string }>("enroll-pin", { ticketId: secondTicketId }, devToken, 200, otherGym);
  const blocked = await request<{ pin: string }>("enroll-pin", { ticketId: blockingTicket }, instructorToken);
  assert.match(pin, /^\d{4}$/);
  assert.notEqual(blocked.pin, pin);

  const draft: EnrollmentDraft = { name: "Persona de prueba", birthYear: String(Number(gymDate().slice(0, 4)) - 31), gender: "M",
    pin, source: "new", planId: "month", amount: "3500", paidOn: "" };
  const details = { ticketId, draft };
  const rejected = { ...draft, pin: blocked.pin };
  await request("enroll-close", { ticketId, draft: rejected }, instructorToken, 409);
  assert.deepEqual((await request<DeskData>("desk", {}, instructorToken)).tickets.map(({ id }) => id), [ticketId]);
  assert.deepEqual(await request<EnrollmentDraft>("enroll-draft", { ticketId }, instructorToken), rejected);
  assert.equal((await gymCollection(gymId, "enrollTickets").doc(ticketId).get()).get("draft.pin"), undefined);
  const { id: userId, homeCode } = await request<{ id: string; homeCode: string }>("enroll-close", details, instructorToken);
  assert.match(homeCode, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal((await request<{ id: string }>("enroll-close", details, instructorToken)).id, userId);
  assert.deepEqual((await request<DeskData>("desk", {}, instructorToken)).tickets, []);

  // Simulate a member whose assignment was written before PINs were scoped by gym.
  const oldPin = db().collection("memberPins").doc(pinKey(pin));
  const scopedPin = pinRef(gymId, pinKey(pin));
  const previousAssignment = (await scopedPin.get()).data()!;
  await db().batch().create(oldPin, previousAssignment).delete(scopedPin).commit();

  await request("pin-login", { gymId, pin }, undefined, 400);
  await request("pin-login", { gymId, qrKey: otherQr, pin }, undefined, 403);
  await request("pin-login", { gymId: otherGym, qrKey: otherQr, pin }, undefined, 401);
  await request("home-login", { pin }, undefined, 400);
  await request("home-login", { code: homeCode, pin: blocked.pin }, undefined, 401);
  const homeLogin = await request<{ token: string }>("home-login", { code: homeCode, pin });
  const homeSession = await firebaseSignIn("signInWithCustomToken", { token: homeLogin.token });
  const account = await request<{ name: string; homeCode: string; pin: string }>("member-account", {}, homeSession);
  assert.deepEqual(account, { name: draft.name, homeCode, pin });
  const beforeScan = await request<HomeData>("home", {}, homeSession);
  assert.equal(beforeScan.user.name, draft.name);
  assert.deepEqual(beforeScan.gym, { id: gymId, name: "Gimnasio A" });
  assert.deepEqual(beforeScan.links, visibleLinks);
  assert.equal(beforeScan.attendanceToday, false);
  await request("qr-entry-status", { gymId, qrKey: qr }, undefined, 401);
  assert.deepEqual(await request("qr-entry-status", { gymId, qrKey: qr }, homeSession), { attendanceToday: false });
  await request("check-in", {}, homeSession, 404);
  assert.equal((await gymCollection(gymId, "attendanceLogs").get()).size, 0);
  assert.equal((await request<DeskData>("desk", {}, instructorToken)).signInCount, 0);

  const body = { gymId, qrKey: qr, pin };
  const { token } = await request<{ token: string }>("pin-login", body);
  const second = await request<{ token: string }>("pin-login", body);
  const session = await firebaseSignIn("signInWithCustomToken", { token });
  const secondSession = await firebaseSignIn("signInWithCustomToken", { token: second.token });
  const entry = await request<{ attendanceToday: boolean }>("qr-entry-status", { gymId, qrKey: qr }, session);
  assert.equal(entry.attendanceToday, true);
  assert.deepEqual(await request("qr-entry-status", { gymId: otherGym, qrKey: otherQr }, session), { attendanceToday: false });
  assert.deepEqual(await request("qr-entry-status", { gymId, qrKey: qr }, homeSession), { attendanceToday: false });
  assert.deepEqual(await request("member-attendance", {}, homeSession), entry);

  const rotated = new URL((await request<{ url: string }>("gym-qr-rotate", { previous: qr }, devToken, 200, gymId)).url);
  assert.equal(rotated.origin, entryUrl.origin);
  assert.notEqual(rotated.searchParams.get("qr"), qr);
  await request("gym-qr-rotate", { previous: qr }, devToken, 409, gymId);
  await request("qr-entry-status", { gymId, qrKey: qr }, session, 403);
  await request("pin-login", body, undefined, 403);
  assert.deepEqual(await request("qr-entry-status", { gymId, qrKey: rotated.searchParams.get("qr") }, session), entry);
  assert.equal(qrKey(await request<AdminData>("admin", {}, devToken, 200, otherGym)), otherQr);
  await request("desk", {}, session, 403);
  await Promise.all([request("home", {}, session), request("home", {}, secondSession)]);
  await request("check-in", {}, session, 404);
  await request("home-login", { code: homeCode, pin });
  assert.equal((await gymCollection(gymId, "attendanceLogs").get()).size, 1);
  const activity = await request<DeskData>("desk", {}, instructorToken);
  assert.equal(activity.signInCount, 1);
  assert.deepEqual(activity.recentSignIns, [{ name: draft.name, sequence: 1 }]);
  const home = await request<HomeData>("home", {}, session);
  assert.equal(home.user.name, draft.name);
  assert.equal(home.attendanceToday, true);
  assert.equal(home.membershipStatus, "active");
  assert.equal(home.user.paymentExpiryDate, renewUntil(home.today, null, 30));
  const payment = await gymCollection(gymId, "renewalOperations").doc(`${userId}_${ticketId}`).get();
  assert.equal(payment.get("amountCents"), 350_000);

  const admin = await request<AdminData>("admin", {}, ownerToken);
  assert.deepEqual(admin.visits, { day: 1, month: 1 });
  assert.deepEqual(admin.users[0], { id: userId, name: draft.name });
  assert.equal(admin.checkInUrl, undefined);
  assert.deepEqual((await request<AdminData>("admin", {}, devToken, 200, otherGym)).users, []);
  await request("renew", { userId, operationId: randomUUID(), planId: "month", amountCents: 1500 }, instructorToken);

  const exercise = await request<{ id: string }>("exercise", {
    name: "Remo", muscleGroup: "Espalda", techniqueRecommendation: "Controlá el regreso.", variants: [{ variantName: "Polea" }],
  }, ownerToken);
  const catalog = await request<AdminData>("admin", {}, instructorToken);
  const { id: routineId } = await request<{ id: string }>("routine", { userId, routineName: "Día 1", exercises: [{
    baseExerciseId: exercise.id, defaultVariantId: catalog.exercises.find(({ id }) => id === exercise.id)!.variants[0].variantId, targetSets: 3,
  }] }, instructorToken);
  assert.deepEqual((await request<HomeData>("home", {}, session)).routines.map(({ id }) => id), [routineId]);
  const training = await request<TrainingData>("start", { routineId }, homeSession);
  assert.equal(training.routine.userId, userId);
  const updated = await request<WorkoutLog>("series", {
    workoutId: training.workout.id, exerciseId: exercise.id, variantId: catalog.exercises.find(({ id }) => id === exercise.id)!.variants[0].variantId,
    index: 0, weight: 30, reps: 10,
  }, homeSession);
  assert.equal(updated.series.length, 1);
  const staffActiveSave = await request<WorkoutLog>("staff-workout-save", {
    uid: userId, workoutId: training.workout.id, revision: updated.revision, saveKey: randomUUID(),
    rows: [{ exerciseId: exercise.id, variantId: catalog.exercises.find(({ id }) => id === exercise.id)!.variants[0].variantId,
      reps: 5 }],
  }, instructorToken);
  assert.equal(staffActiveSave.series.at(-1)?.weight, 0);
  assert.equal((await request<WorkoutLog>("workout-record", { workoutId: training.workout.id }, homeSession)).series.at(-1)?.reps, 5);

  assert.equal((await gymCollection(gymId, "attendanceLogs").get()).size, 1);

  const ownRoutine = { routineName: "Propia", userId: "otro-socio", exercises: training.routine.exercises };
  await request("member-routine", { ...ownRoutine, id: routineId }, session, 403);
  const own = await request<{ id: string }>("member-routine", ownRoutine, session);
  await request("member-routine", { ...ownRoutine, id: own.id, routineName: "Propia editada" }, session);
  assert.equal((await gymCollection(gymId, "routines").doc(own.id).get()).get("userId"), userId);
  await request("routine-delete", { id: own.id, userId }, session, 403);
  await request("routine-delete", { id: own.id, userId }, instructorToken);
  await request("routine-delete", { id: routineId, userId }, instructorToken);
  assert.ok((await gymCollection(gymId, "workoutLogs").doc(training.workout.id).get()).exists);

  await request("routine-suggestions", {}, undefined, 401);
  const templates = await request<RoutineSuggestion[]>("routine-suggestions", {}, session);
  assert.deepEqual(["Básico", "Intermedio", "Avanzado"].map((level) => templates.filter((item) => item.level === level).length), [5, 5, 5]);
  assert.equal(templates.reduce((total, item) => total + item.exercises.length, 0), 81);
  const template = templates.find(({ exercises }) => new Set(exercises.map(({ baseExerciseId }) => baseExerciseId)).size < exercises.length)!;
  const firstLine = template.exercises.find(({ baseExerciseId }, index) =>
    template.exercises.slice(index + 1).some((row) => row.baseExerciseId === baseExerciseId))!;
  const secondLine = template.exercises.find((row) => row !== firstLine && row.baseExerciseId === firstLine.baseExerciseId)!;
  const copied = { routineName: template.title, icon: template.icon, exercises: template.exercises, userId };
  const staffCopy = await request<{ id: string }>("routine", copied, instructorToken);
  const memberCopy = await request<{ id: string }>("member-routine", copied, session);
  assert.notEqual(staffCopy.id, memberCopy.id);
  const newCombination = { variantName: "Variante local de prueba", implement: "Implemento del gimnasio" };
  const personalized = { ...copied, id: memberCopy.id, routineName: "Copia personalizada", exercises: [
    firstLine, { ...secondLine, combination: newCombination, restSeconds: 77 },
  ] };
  await request("member-routine", personalized, session);
  const personalizedTraining = await request<TrainingData>("start", { routineId: memberCopy.id }, session);
  const [standard, localLine] = personalizedTraining.routine.exercises;
  assert.ok(standard.slotId && localLine.slotId && standard.slotId !== localLine.slotId);
  assert.equal(localLine.restSeconds, 77);
  const localExercise = (await request<AdminData>("admin", {}, instructorToken)).exercises.find(({ id }) => id === localLine.baseExerciseId);
  assert.deepEqual(localExercise?.variants.find(({ variantId }) => variantId === localLine.defaultVariantId),
    { ...newCombination, variantId: localLine.defaultVariantId });
  const otherExercise = (await request<AdminData>("admin", {}, devToken, 200, otherGym)).exercises.find(({ id }) => id === localLine.baseExerciseId);
  assert.ok(otherExercise && !otherExercise.variants.some(({ variantId }) => variantId === localLine.defaultVariantId));
  assert.deepEqual(await request<RoutineSuggestion[]>("routine-suggestions", {}, session), templates);
  assert.equal((await gymCollection(gymId, "routines").doc(staffCopy.id).get()).get("routineName"), template.title);

  for (const [index, line] of [standard, localLine].entries()) {
    const log = await request<WorkoutLog>("series", {
      workoutId: personalizedTraining.workout.id, exerciseId: line.baseExerciseId, variantId: line.defaultVariantId,
      slotId: line.slotId, index, weight: 20 + index, reps: 8,
    }, session);
    assert.equal(log.series[index].slotId, line.slotId);
  }
  const preferences = await request<RoutinePreference[]>("routine-preferences", {}, session);
  assert.deepEqual(preferences[0], { exerciseId: localLine.baseExerciseId, variantId: localLine.defaultVariantId });
  assert.deepEqual(await request("routine-member-preferences", { uid: userId }, instructorToken), preferences);
  await request("routine-member-preferences", { uid: userId }, session, 403);
  await request("finish", { workoutId: personalizedTraining.workout.id }, session);
  const continued = await request<TrainingData>("start", { routineId: memberCopy.id }, session);
  const progress = await request<VariantProgress>("progress", {
    history: true, exerciseId: localLine.baseExerciseId, variantId: localLine.defaultVariantId, workoutId: continued.workout.id,
  }, session);
  assert.deepEqual(progress.history?.map(({ sets }) => sets), [[{ weight: 21, reps: 8 }]]);
  const resume = { routineId: memberCopy.id };
  const workoutId = continued.workout.id;
  assert.equal((await request<TrainingData>("workout-active", resume, session)).workout.id, workoutId);
  await request("staff-workout-record", { uid: userId, workoutId }, instructorToken, 404);
  assert.equal((await request<WorkoutHistoryPage>("workout-history", {}, session)).rows.some(({ id }) => id === workoutId), false);

  const fullRows = Array.from({ length: standard.targetSets }, () => ({
    exerciseId: standard.baseExerciseId, variantId: standard.defaultVariantId, slotId: standard.slotId, weight: 20, reps: 8,
  }));
  const localRow = { exerciseId: localLine.baseExerciseId, variantId: localLine.defaultVariantId, slotId: localLine.slotId, weight: 21, reps: 8 };
  const recordInput = { workoutId, rows: [...fullRows, localRow], revision: 0, saveKey: randomUUID() };
  const savedRecord = await request<WorkoutLog>("workout-save", recordInput, session);
  assert.equal(savedRecord.finished, true);
  assert.equal(savedRecord.revision, 1);
  assert.deepEqual(await request("workout-save", recordInput, session), savedRecord);
  assert.equal(await request("workout-active", resume, session), null);
  const localHistory = { exerciseId: localLine.baseExerciseId, variantId: localLine.defaultVariantId };
  assert.equal((await request<WorkoutHistoryPage>("workout-history", localHistory, session)).total, 0);
  const standardHistory = { exerciseId: standard.baseExerciseId, variantId: standard.defaultVariantId };
  assert.equal((await request<WorkoutHistoryPage>("workout-history", standardHistory, session)).rows[0].sets.length, standard.targetSets);
  assert.ok((await request<string[]>("workout-exercise-ids", {}, session)).includes(standard.baseExerciseId));

  const staffEdit = { uid: userId, workoutId, revision: 1, saveKey: randomUUID(),
    rows: Array.from({ length: localLine.targetSets }, () => ({ ...localRow, weight: 44 })) };
  await request("staff-workout-save", staffEdit, session, 403);
  await request("staff-workout-save", staffEdit, devToken, 403, otherGym);
  const edited = await request<WorkoutLog>("staff-workout-save", staffEdit, instructorToken);
  assert.equal(edited.revision, 2);
  assert.equal(edited.date, savedRecord.date);
  await request("workout-save", { ...recordInput, saveKey: randomUUID() }, session, 409);
  const corrected = await request<WorkoutHistoryPage>("staff-workout-history", { ...localHistory, uid: userId }, instructorToken);
  assert.equal(corrected.rows[0].id, workoutId);
  assert.equal(corrected.rows[0].sets.length, localLine.targetSets);
  assert.equal(corrected.best?.weight, 44);
  assert.equal((await request<WorkoutHistoryPage>("workout-history", standardHistory, session)).total, 0);
  assert.equal((await request<TrainingData>("workout-record", { workoutId }, session)).workout.series[0].weight, 44);

  await request("routine-delete", { id: staffCopy.id, userId }, instructorToken);
  await request("routine-delete", { id: memberCopy.id, userId }, instructorToken);

  const year = Number(gymDate().slice(0, 4));
  const { id: pendingMember } = await request<{ id: string }>("member", {
    loginId: `pendiente-${suffix}`, name: "Socia pendiente", birthYear: year - 25, gender: "F", currentWeight: null, pin: blocked.pin,
  }, instructorToken, 409);
  assert.equal(pendingMember, undefined);
  const pendingPin = ["9843", "9844", "9845"].find((candidate) => candidate !== pin && candidate !== blocked.pin)!;
  const { id: added, homeCode: addedHomeCode } = await request<{ id: string; homeCode: string }>("member", {
    loginId: `pendiente-${suffix}`, name: "Socia pendiente", birthYear: year - 25, gender: "F", currentWeight: null, pin: pendingPin,
  }, instructorToken);
  const moderatorRows = await request<MemberRosterPage>("members", {}, instructorToken);
  assert.deepEqual(new Set(moderatorRows.rows.map(({ id }) => id)), new Set([userId, added]));
  assert.ok((await request<MemberRosterPage>("members", {}, ownerToken)).rows.some(({ id }) => id === added));
  const moderatorDetail = await request<MemberDetail>("member-detail", { uid: added }, instructorToken);
  assert.equal(moderatorDetail.canRevealPin, true);
  assert.match(moderatorDetail.member.homeCode ?? "", /^[A-HJ-NP-Z2-9]{8}$/);
  assert.ok(moderatorDetail.history);
  assert.equal((await request<{ pin: string }>("member-pin", { uid: added }, instructorToken)).pin, pendingPin);
  assert.equal((await request<{ pin: string }>("member-pin", { uid: userId }, instructorToken)).pin, pin);
  await request("member-pin-save", { uid: userId, pin }, instructorToken, 403);
  assert.equal((await request<MemberDetail>("member-detail", { uid: added }, ownerToken)).member.age, 25);
  await request("metrics", {}, instructorToken, 403);
  assert.equal((await request<GymMetrics>("metrics", {}, ownerToken)).ages.find(({ from }) => from === 20)?.f, 1);
  const day = home.today;
  const month = day.slice(0, 7);
  await request("plan-save", { id: "family", name: "Familiar", days: 35, priceCents: 1500 }, instructorToken, 403);
  await request("plan-save", { id: "family", name: "Familiar", days: 35, priceCents: 1500 }, ownerToken);
  const collection = { userId: added, planId: "family", amountCents: 1500, operationId: randomUUID() };
  await request("renew", collection, instructorToken);
  await request("renew", collection, instructorToken);
  await request("plan-save", { id: "family", name: "Familiar nuevo", days: 36, priceCents: 1600 }, ownerToken);
  const daily = await request<ReceptionDay>("desk-day", { date: day }, instructorToken);
  assert.equal(daily.visits.length, 1);
  assert.deepEqual(daily.payments.filter(({ userId }) => userId === added).map(({ amountCents, plan }) => ({ amountCents, plan })),
    [{ amountCents: 1500, plan: "Familiar" }]);
  assert.equal((await request<Record<string, number>>("desk-month", { month }, instructorToken))[day], 1);
  assert.equal((await request<MemberDetail>("member-detail", { uid: added }, ownerToken)).history?.payments[0].plan, "Familiar");
  const renewal = await request<RenewalMember>("renewal-member", { pin: pendingPin }, instructorToken);
  assert.equal(renewal.id, added);
  assert.equal(renewal.lastPayment?.amountCents, 1500);
  assert.equal(renewal.paymentExpiryDate, addCalendarDays(day, 35));
  await request("renewal-member", { pin: pendingPin }, devToken, 404, otherGym);

  const legacy = { id: randomUUID() };
  await gymCollection(otherGym, "users").doc(legacy.id).create({
    id: legacy.id, loginId: "anterior", name: "Socia anterior", gender: "Femenino", currentWeight: 52, age: 28, paymentExpiryDate: null,
  });
  const paidOn = addCalendarDays(day, -10);
  const paid = { ticketId: secondTicketId, draft: { ...draft, name: "Socia del otro gimnasio", source: "prepaid", pin, planId: "week", paidOn } };
  await request("enroll-close", { ...paid, draft: { ...paid.draft, paidOn: "2026-02-30" } }, devToken, 400, otherGym);
  const backdated = await request<{ id: string; homeCode: string }>("enroll-close", paid, devToken, 200, otherGym);
  assert.match(backdated.homeCode, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.notEqual(backdated.homeCode, homeCode);
  assert.notEqual(backdated.id, legacy.id);
  const members = (await request<AdminData>("admin", {}, devToken, 200, otherGym)).users;
  assert.equal(members.length, 2);
  const legacyProfile = await gymCollection(otherGym, "users").doc(legacy.id).get();
  assert.equal(legacyProfile.get("paymentExpiryDate"), null);
  assert.equal(legacyProfile.get("currentWeight"), 52);
  const foundInOtherGym = await request<RenewalMember>("renewal-member", { pin }, devToken, 200, otherGym);
  assert.equal(foundInOtherGym.id, backdated.id);
  assert.equal(foundInOtherGym.paymentExpiryDate, addCalendarDays(paidOn, 7));
  assert.equal((await request<RenewalMember>("renewal-member", { pin }, ownerToken)).id, userId);
  const otherLogin = await request<{ token: string }>("pin-login", { gymId: otherGym, qrKey: otherQr, pin });
  const otherSession = await firebaseSignIn("signInWithCustomToken", { token: otherLogin.token });
  const personA = (await gymCollection(gymId, "users").doc(userId).get()).get("personId");
  const personB = (await gymCollection(otherGym, "users").doc(backdated.id).get()).get("personId");
  assert.ok(personA && personB && personA !== personB);
  assert.equal((await adminAuth().verifyIdToken(otherSession)).uid, backdated.id);
  await request("workout-record", { workoutId }, otherSession, 404);
  const otherHome = await request<{ token: string }>("home-login", { code: backdated.homeCode, pin });
  const otherHomeSession = await firebaseSignIn("signInWithCustomToken", { token: otherHome.token });
  assert.equal((await request<HomeData>("home", {}, otherHomeSession)).user.name, paid.draft.name);
  const history = await request<ReceptionDay>("desk-day", { date: paidOn }, devToken, 200, otherGym);
  assert.equal(history.receivedTotalCents, 350_000);
  assert.deepEqual(history.payments, []);
  const renewed = await request<{ paymentExpiryDate: string }>("renew", {
    userId: backdated.id, planId: "week", amountCents: 1500, operationId: randomUUID(),
  }, devToken, 200, otherGym);
  assert.equal(renewed.paymentExpiryDate, addCalendarDays(day, 7));

  const searchByPin = await request<MemberRosterPage>("members", { pin: pendingPin }, instructorToken);
  assert.deepEqual(searchByPin.rows.map(({ id }) => id), [added]);
  assert.equal((await request<MemberRosterPage>("members", { pin: pendingPin }, devToken, 200, otherGym)).total, 0);

  const batch = db().batch();
  const sample = Array.from({ length: 11 }, (_, index) => ({
    id: `historico-${index}`, name: `Socio Histórico ${String(index).padStart(2, "0")}`,
    loginId: `historico-${index}`, gender: index === 0 ? "X" : "F",
    paymentExpiryDate: addCalendarDays(day, index),
  }));
  for (const profile of sample) batch.create(gymCollection(gymId, "users").doc(profile.id), profile);
  const ledger = gymCollection(gymId, "renewalOperations");
  batch.create(ledger.doc("catalog-last-old"), {
    userId: sample[0].id, date: new Date("2026-01-20T00:00:00Z"), recordedAt: new Date("2026-01-20T00:00:00Z"), plan: { id: "month" },
  });
  batch.create(ledger.doc("catalog-last-new"), {
    userId: sample[0].id, date: new Date("2026-01-10T00:00:00Z"), recordedAt: new Date("2026-01-21T00:00:00Z"), plan: { id: "quarter" },
  });
  await batch.commit();
  const first = await request<MemberRosterPage>("members", { name: "historico", page: 1 }, instructorToken);
  const next = await request<MemberRosterPage>("members", { name: "historico", page: 2 }, instructorToken);
  assert.equal(first.total, 11);
  assert.equal(first.rows.length, 10);
  assert.deepEqual(next.rows.map(({ id }) => id), [sample[10].id]);
  const expiring = await request<MemberRosterPage>("members", { name: "historico", status: "expiring" }, instructorToken);
  assert.deepEqual(expiring.rows.map(({ id }) => id), [sample[1].id, sample[2].id]);
  assert.equal((await request<MemberRosterPage>("members", { name: "historico", status: "active" }, ownerToken)).total, 10);
  assert.deepEqual((await request<MemberRosterPage>("members", { name: "historico", status: "expired", gender: "X" }, ownerToken))
    .rows.map(({ id }) => id), [sample[0].id]);
  assert.equal((await request<MemberRosterPage>("members", { name: "historico", planId: "month" }, ownerToken)).total, 0);
  assert.deepEqual((await request<MemberRosterPage>("members", { name: "historico", planId: "quarter" }, ownerToken))
    .rows.map(({ id }) => id), [sample[0].id]);
  assert.deepEqual((await request<MemberRosterPage>("members", { planId: "family" }, ownerToken))
    .rows.map(({ id }) => id), [added]);

  await request("member-account-save", { name: draft.name, pin: pendingPin }, homeSession, 409);
  const updatedAccount = await request<{ name: string; homeCode: string; pin: string }>("member-account-save", {
    name: draft.name, pin: "123456789012", homeCode: "ABCDEFGH",
  }, homeSession);
  assert.deepEqual(updatedAccount, { name: draft.name, homeCode, pin: "123456789012" });
  const updatedHome = await request<{ token: string }>("home-login", { code: homeCode, pin: "123456789012" });
  const updatedHomeSession = await firebaseSignIn("signInWithCustomToken", { token: updatedHome.token });
  assert.equal((await request<HomeData>("home", {}, updatedHomeSession)).user.name, draft.name);

  const unknownHomeCode = "ZZZZZZZZ";
  assert.equal((await db().collectionGroup("users").where("homeCode", "==", unknownHomeCode).get()).size, 0);
  for (let attempt = 0; attempt < 4; attempt++) {
    await request("home-login", { code: unknownHomeCode, pin: "0000" }, undefined, 401);
  }
  await request("home-login", { code: unknownHomeCode, pin: "0000" }, undefined, 429);
  const homeAttempts = await db().collection("memberHomeAttempts")
    .doc(createHash("sha256").update("gympro-home-login:").update(unknownHomeCode).digest("hex")).get();
  assert.ok((homeAttempts.get("lockoutUntil") as { toMillis: () => number }).toMillis() > Date.now());

  await request("member-delete", { uid: userId }, instructorToken, 403);
  await request("member-delete", { uid: userId }, devToken, 404, otherGym);
  await request("member-delete", { uid: userId }, ownerToken);
  assert.equal((await request<MemberRosterPage>("members", { pin }, ownerToken)).total, 0);
  await request("member-detail", { uid: userId }, ownerToken, 403);
  await request("home", {}, session, 403);
  await request("start", { routineId }, session, 403);
  await request("pin-login", { gymId, qrKey: rotated.searchParams.get("qr"), pin }, undefined, 401);
  assert.equal((await oldPin.get()).get("active"), false);
  assert.equal((await request<RenewalMember>("renewal-member", { pin }, devToken, 200, otherGym)).id, backdated.id);
  await request("member-pin-save", { uid: backdated.id, pin: pendingPin }, devToken, 200, otherGym);
  await request("home-login", { code: homeCode, pin: "123456789012" }, undefined, 401);
  await request("home-login", { code: addedHomeCode, pin: pendingPin });
  assert.equal((await request<RenewalMember>("renewal-member", { pin: pendingPin }, ownerToken)).id, added);
  assert.equal((await gymCollection(otherGym, "users").doc(backdated.id).get()).get("personId"), personB);
  assert.equal((await gymCollection(gymId, "attendanceLogs").where("userId", "==", userId).get()).size, 1);
  assert.ok((await payment.ref.get()).exists);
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

test("Una cuenta existente habilitada por UID crea el primer administrador de su gimnasio", async () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `propietario-${suffix}@gympro.test`;
  const devPassword = "Gp9!" + randomUUID();
  const { uid } = await adminAuth().createUser({ email, password: devPassword });
  const pending = await firebaseSignIn("signInWithPassword", { email, password: devPassword });
  await request("gyms", {}, pending, 403);
  await assert.rejects(grantExistingDevAccess(uid, `otra-${suffix}@gympro.test`), /ese correo/);
  assert.equal((await grantExistingDevAccess(uid, email)).id, uid);
  assert.equal((await grantExistingDevAccess(uid, email)).id, uid);

  const token = await firebaseSignIn("signInWithPassword", { email, password: devPassword });
  const gymId = `alta-${suffix}`;
  await request("gym-save", { gymId, name: "Gimnasio nuevo", createOnly: true }, token);
  const adminEmail = `administrador-${suffix}@gympro.test`;
  const password = "Gp9!" + randomUUID();
  await request("staff-save", { role: "admin", email: adminEmail, password }, token, 200, gymId);
  const adminToken = await firebaseSignIn("signInWithPassword", { email: adminEmail, password });
  assert.equal((await request<AdminData>("admin", {}, adminToken)).gym.id, gymId);
  await request("staff-accounts", {}, adminToken, 403, gymId);
  await expectDirectFirestoreDenied(`gyms/${gymId}`, "GET", token);
  await request("gyms", {}, pending, 403);
});

test("Los prototipos NFC y QR abren las reseñas y comparten el destino de Google Maps", async () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `prototipos-${suffix}@gympro.test`;
  const password = "Gp9!" + randomUUID();
  await setupDevAccess(email, password);
  const token = await firebaseSignIn("signInWithPassword", { email, password });
  const gymId = `tags-${suffix}`;
  const otherGym = `otros-${suffix}`;
  await saveGym(gymId, "Gimnasio NFC y QR", true);
  await saveGym(otherGym, "Otro gimnasio", true);

  const origin = "https://gymbro--gympro-ce7eb.us-east4.hosted.app";
  async function scan(link: string) {
    const [, , gymId, prototypeId] = new URL(link).pathname.split("/");
    return prototypeReview(gymId, prototypeId);
  }

  const nfc = { create: true, id: randomUUID(), name: "Tag de recepción", kind: "nfc" };
  await request("prototype-save", nfc, undefined, 401, gymId);
  const created = await request<HostedPrototype>("prototype-save", nfc, token, 200, gymId);
  assert.equal(created.publicUrl, `${origin}/p/${gymId}/${nfc.id}`);
  assert.equal(created.kind, "nfc");
  assert.equal(await scan(created.publicUrl), null);
  const legacyMapsUrl = "https://g.page/r/anterior/review";
  const legacy = await gymCollection(gymId, "prototypes").add({ name: "Prototipo anterior", url: legacyMapsUrl });
  const legacyLink = `${origin}/p/${gymId}/${legacy.id}`;
  assert.deepEqual(await scan(legacyLink), { name: "Gimnasio NFC y QR", mapsUrl: legacyMapsUrl, backgroundUrl: null });

  const initial = { name: "Reseñas del gimnasio", mapsUrl: "https://maps.app.goo.gl/recepcion" };
  await request("review-save", initial, token, 200, gymId);
  assert.deepEqual(await scan(created.publicUrl), { ...initial, backgroundUrl: null });

  const qr = { ...nfc, id: randomUUID(), name: "QR de la puerta", kind: "qr" };
  const second = await request<HostedPrototype>("prototype-save", qr, token, 200, gymId);
  assert.equal(second.kind, "qr");
  assert.notEqual(second.publicUrl, created.publicUrl);
  const update = { ...nfc, create: false, name: "Tag principal", publicUrl: second.publicUrl };
  await request("prototype-save", update, token, 404, otherGym);
  const edited = await request<HostedPrototype>("prototype-save", update, token, 200, gymId);
  assert.equal(edited.publicUrl, created.publicUrl);
  assert.equal((await request<HostedPrototype>("prototype-save", nfc, token, 200, gymId)).name, update.name);
  assert.equal(await scan(`${origin}/p/${otherGym}/${nfc.id}`), null);

  const next = { ...initial, mapsUrl: "https://g.page/r/nuevo/review" };
  await request("review-save", next, token, 200, gymId);
  const inventory = await request<PrototypeInventoryData>("prototypes", {}, token, 200, gymId);
  assert.equal(inventory.items.length, 3);
  assert.equal(inventory.mapsUrl, next.mapsUrl);
  const previous = inventory.items.find(({ id }) => id === legacy.id)!;
  assert.equal(previous.kind, null);
  const classified = await request<HostedPrototype>("prototype-save", { ...update, id: legacy.id }, token, 200, gymId);
  assert.equal(classified.publicUrl, previous.publicUrl);
  for (const url of [created.publicUrl, second.publicUrl, previous.publicUrl]) {
    assert.deepEqual(await scan(url), { ...next, backgroundUrl: null });
  }
  const alternate = { ...update, customUrl: "https://example.org/reservas" };
  await request("prototype-save", { ...alternate, customUrl: "javascript:alert(1)" }, token, 400, gymId);
  await request("prototype-save", { ...alternate, customUrl: second.publicUrl }, token, 400, gymId);
  const redirected = await request<HostedPrototype>("prototype-save", alternate, token, 200, gymId);
  assert.equal(redirected.publicUrl, created.publicUrl);
  assert.deepEqual(await scan(created.publicUrl), { redirectUrl: alternate.customUrl });
  assert.deepEqual(await scan(second.publicUrl), { ...next, backgroundUrl: null });
  await request("prototype-save", { ...alternate, customUrl: null }, token, 200, gymId);
  assert.deepEqual(await scan(created.publicUrl), { ...next, backgroundUrl: null });
  await request("prototype-delete", { id: nfc.id }, token, 404, otherGym);
  await request("prototype-delete", { id: nfc.id }, token, 200, gymId);
  assert.equal(await scan(created.publicUrl), null);
  assert.equal((await request<PrototypeInventoryData>("prototypes", {}, token, 200, gymId)).items.length, 2);
  await request("prototype-save", nfc, token, 404, gymId);
  await expectDirectFirestoreDenied(`gyms/${gymId}/prototypes/${nfc.id}`, "GET", token);
});
