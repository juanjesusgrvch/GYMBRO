import { NextRequest, NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { defaultGymId, gymIdPattern, qrKeyPattern, staffRole } from "@/lib/access";
import { adminOverview, assignSuggestedRoutines, deleteRoutine, routinePreferences, saveRoutine } from "@/server/catalog";
import { routineSuggestions } from "@/server/routine-suggestions";
import { routineIcons } from "@/lib/routine-options";
import { dashboardMember, dashboardMemberHistory, dashboardMetrics, dashboardPin, dashboardRoster, receptionDay, receptionMonth, renewalMember } from "@/server/dashboard";
import { saveTrainingPlan, trainingPlan, trainingPlans } from "@/server/plans";
import { ageFromBirthDate, gymDate } from "@/lib/rules";
import { deleteExercise, listExerciseMediaReferences, listGlobalExercises, saveExercise, setGlobalExerciseMediaReference } from "@/server/exercises";
import { localExerciseMediaBatch } from "@/server/exercise-media";
import { RequestError } from "@/server/errors";
import { adminAuth } from "@/server/firebase";
import { archiveMember, checkIn, home, member, memberAccount, memberAttendance, renew, saveMember, saveMemberAccount, saveTrainingPreferences, setMemberBan } from "@/server/members";
import { closeTicket, desk, enrollmentDraft, newTicket, rememberFailedEnrollment, reservePin } from "@/server/enrollment";
import { checkInUrl, deleteGymLogo, gymQrKey, gyms, MAX_GYM_LOGO_BYTES, provisionStaff, requireGym, requireQr, rotateGymQr, rotateStaffKey, saveGym, saveGymLogo, staffAccounts } from "@/server/gyms";
import { gymLinkKeys, gymLinkLabels, isGymLink, type GymLinkKey } from "@/lib/gym-links";
import { gymLinks, saveGymLinks } from "@/server/gym-links";
import { prototypes, prototypeIdPattern, removePrototype, savePrototype } from "@/server/prototypes";
import { qrToken } from "@/server/pins";
import { homeToken } from "@/server/home-access";
import type { DateOnly } from "@/lib/models";
import { isGoogleMapsUrl, maxReviewBackgroundBase64, prototypeRedirect } from "@/lib/reviews";
import { reviewSettings, saveReview, saveReviewMaps } from "@/server/reviews";
import { activeRoutineIds, activeWorkoutState, cancelWorkout, canvasFinish, canvasGet, canvasPatch, canvasStart, finishWorkout, getProgress, patchWorkout, resumeAnyWorkout, resumeWorkout, saveSeries, saveCollaborativeWorkoutRecord, saveWorkoutRecord, startWorkout, watchActiveWorkoutPersistent, workoutExerciseIds, workoutHistory, workoutRecord } from "@/server/training";
import { saveMemberPhoto, MAX_MEMBER_PHOTO_BYTES } from "@/server/member-photo";
import { exerciseFavorites, setExerciseFavorite } from "@/server/exercise-favorites";
import { createMachine, deleteMachine, listMachines, machinePublic, saveMachineExercises } from "@/server/machines";

export const runtime = "nodejs";

const id = z.string().regex(/^[A-Za-z0-9-]{1,80}$/);
const staffPassword = z.string().min(12).max(128);
const shortText = z.string().trim().min(1).max(100);
const loginId = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,32}$/);
const gymIdInput = z.string().regex(gymIdPattern);
const qrKeyInput = z.string().regex(qrKeyPattern);
const qrEntryInput = z.object({ gymId: gymIdInput, qrKey: qrKeyInput });
const amount = z.number().int().positive().max(99_999_999_999);
const birthYear = z.number().int().refine((year) => {
  const current = Number(gymDate().slice(0, 4));
  return year >= current - 80 && year < current;
});
const age = z.number().int().min(1).max(125);
const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) && !value.startsWith("0000");
}).transform((value) => value as DateOnly);
const dateOfBirthInput = dateInput.refine((value) => ageFromBirthDate(value) <= 80, "La edad máxima permitida es de 80 años.");
const qrPin = z.string().regex(/^\d{4}$/);
const memberPin = z.string().regex(/^\d{4,12}$/);
const homeCode = z.string().trim().regex(/^[A-HJ-NP-Z2-9]{8}$/i).transform((value) => value.toUpperCase());
const ticketId = z.string().regex(/^[a-f0-9]{32}$/);
const mapsLink = z.string().trim().max(2048).refine(isGoogleMapsUrl, "Pegá un enlace HTTPS de Google Maps o del Perfil de Negocio.");
const enrollmentFields = z.object({
  name: z.string().max(100), dateOfBirth: z.string().max(10), gender: z.string().max(1), pin: memberPin,
  source: z.enum(["new", "prepaid"]), planId: z.string().max(80), amount: z.string().max(12), paidOn: z.string().max(10),
});
const enrollmentClose = enrollmentFields.extend({
  name: shortText, dateOfBirth: dateOfBirthInput,
  gender: z.enum(["M", "F", "X"]), pin: memberPin, planId: id,
  amount: z.string().trim().regex(/^\d{1,9}$/, "Ingresá un importe entero sin puntos ni comas.").transform((value) => Number(value) * 100).pipe(amount),
  paidOn: z.union([z.literal(""), dateInput]),
}).refine((entry) => entry.source === "new" || Boolean(entry.paidOn), { path: ["paidOn"], message: "Ingresá la fecha que abonó." });
const exerciseIds = z.object({ exerciseId: id, variantId: id, workoutId: id });
const memberProfile = z.object({
  id: id.optional(), loginId, pin: memberPin.optional(), name: shortText, gender: shortText.nullable(),
  dateOfBirth: z.union([z.literal(""), dateOfBirthInput]).transform((value) => value || null).optional(),
  age: age.optional(), birthYear: birthYear.optional(), currentWeight: z.number().positive().max(700).nullable().default(null),
  service: shortText.optional(), promotion: shortText.nullable().optional(),
});
const exerciseInput = z.object({
  id: id.optional(), name: shortText, muscleGroup: shortText,
  scope: z.enum(["gym", "global"]).optional(),
  techniqueRecommendation: z.string().trim().max(2000).default(""),
  categories: z.array(shortText).max(20).default([]),
  videoUrl: z.string().max(2048).url().refine((value) => value.startsWith("https://")).nullable().optional(),
  iconUrl: z.string().max(2048).url().refine((value) => value.startsWith("https://")).nullable().optional(),
  variants: z.array(z.union([shortText.transform((variantName) => ({ variantName })),
    z.object({ variantId: id.optional(), variantName: shortText, implement: z.string().trim().max(100).optional(), technique: z.string().trim().max(2000).optional(), mediaReferenceId: id.optional(), iconUrl: z.string().max(2048).url().nullable().optional(), mediaType: z.enum(["gif", "image"]).optional() })])).min(1).max(20),
});
const routineInput = z.object({
  id: id.optional(), userId: id, editableBy: id.optional(), routineName: shortText, icon: z.enum(routineIcons).optional(),
  exercises: z.array(z.object({
    baseExerciseId: id, defaultVariantId: id.optional(), targetSets: z.number().int().min(1).max(20),
    combination: z.object({ variantName: shortText, implement: z.string().trim().max(100) }).optional(),
    restSeconds: z.number().int().min(0).max(900).optional(), setGoal: shortText.optional(),
  }).refine((item) => Boolean(item.defaultVariantId || item.combination))).min(1).max(30),
});
const seriesInput = exerciseIds.extend({
  slotId: id.optional(),
  index: z.number().int().min(0).max(599), weight: z.preprocess((value) => value === "" || value === null || value === undefined ? 0 : value, z.number().min(0).max(1500)), reps: z.number().int().min(1).max(1000),
});
const workoutRecordInput = z.object({ workoutId: id });
const workoutHistoryInput = z.object({
  page: z.number().int().positive().default(1), exerciseId: id.optional(), variantId: id.optional(),
});
const workoutSaveInput = workoutRecordInput.extend({
  revision: z.number().int().nonnegative(), saveKey: z.string().uuid(),
  rows: z.array(seriesInput.omit({ index: true, workoutId: true })).max(600),
});
const workoutActiveInput = z.object({ uid: id.optional(), routineId: id.optional(), workoutId: id.optional(), sinceRevision: z.number().int().nonnegative().optional() });
const workoutPatchInput = z.object({ uid: id.optional(), sessionId: id, op: z.discriminatedUnion("type", [
  z.object({ type: z.literal("set-series-field"), itemId: id, seriesIndex: z.number().int().min(0).max(40), field: z.enum(["weight", "reps", "completed"]), value: z.union([z.number(), z.boolean()]) }),
  z.object({ type: z.literal("add-series"), itemId: id }),
  z.object({ type: z.literal("remove-series"), itemId: id, seriesIndex: z.number().int().min(0).max(40) }),
  z.object({ type: z.literal("set-variant"), itemId: id, variantId: id, implement: z.string().trim().max(100) }),
  z.object({ type: z.literal("replace-exercise"), itemId: id, exerciseId: id, variantId: id.optional(), implement: z.string().trim().max(100).optional() }),
  z.object({ type: z.literal("remove-exercise"), itemId: id }),
  z.object({ type: z.literal("add-exercise"), exerciseId: id, variantId: id.optional(), implement: z.string().trim().max(100).optional() }),
]) });
const canvasFinishInput = z.object({ uid: id.optional(), sessionId: id, revision: z.number().int().nonnegative().optional(), saveKey: z.string().uuid().optional(), rows: z.array(seriesInput.omit({ index: true, workoutId: true })).max(600).optional() });
function withAge<T extends { age?: number; birthYear?: number; dateOfBirth?: DateOnly | null }>(profile: T) {
  if (profile.dateOfBirth) {
    const [year, month, day] = profile.dateOfBirth.split("-").map(Number);
    const [currentYear, currentMonth, currentDay] = gymDate().split("-").map(Number);
    const years = currentYear - year - (currentMonth < month || (currentMonth === month && currentDay < day) ? 1 : 0);
    return { ...profile, age: years };
  }
  if (profile.birthYear) return { ...profile, age: Number(gymDate().slice(0, 4)) - profile.birthYear };
  return profile;
}

const staffActions = new Set([
  "gyms", "gym-save", "gym-logo-upload", "gym-logo-delete", "staff-accounts", "staff-save", "staff-key", "prototypes", "prototype-save", "prototype-delete", "review-maps-save",
  "admin", "member", "member-pin", "member-pin-save", "member-profile-save", "member-detail", "member-history", "member-delete", "member-ban", "members", "renew", "exercise", "exercise-delete", "exercise-media-reference",
  "routine", "routine-delete", "routine-member-preferences", "desk", "desk-day", "desk-month", "enroll-open", "enroll-pin", "enroll-close", "enroll-draft", "renewal-member",
  "review-settings", "review-save", "plans", "plan-save", "metrics", "exercise-global-catalog",
  "staff-workout-history", "staff-workout-record", "staff-workout-save", "staff-workout-series", "staff-workout-finish", "staff-workout-exercise-ids", "staff-workout-active", "staff-workout-start", "staff-active-workouts", "workout-active", "workout-patch", "canvas-get", "canvas-start", "canvas-patch", "canvas-finish",
  "developer-member-preview", "developer-member-routine-save", "exercise-media-catalog",
  "gym-qr-rotate", "gym-links", "gym-links-save", "machines-list", "machine-create", "machine-delete", "machine-exercises-save",
]);

const sessionErrors = new Set([
  "auth/argument-error", "auth/invalid-argument", "auth/invalid-id-token", "auth/id-token-expired",
  "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found",
]);

async function identity(request: NextRequest) {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) throw new RequestError(401, "Iniciá sesión para continuar.");
  try {
    return await adminAuth().verifyIdToken(header.slice(7), true);
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
    if (typeof code === "string" && sessionErrors.has(code)) {
      throw new RequestError(401, "Tu sesión venció. Volvé a entrar.");
    }
    console.error("No se pudo verificar la sesión de Firebase", code ?? (error instanceof Error ? error.name : "unknown"));
    throw new RequestError(503, "El servidor no pudo validar tu sesión. Avisá al equipo para que revise Firebase.");
  }
}

async function handle(request: NextRequest, action: string, input: unknown) {
  if (action === "pin-login") {
    const body = qrEntryInput.extend({ pin: memberPin }).parse(input);
    const { uid, token } = await qrToken(body.gymId, body.qrKey, body.pin);
    await checkIn(uid, undefined, body.gymId, body.qrKey);
    return { token };
  }
  if (action === "home-login") {
    const { code, pin } = z.object({ code: homeCode, pin: memberPin }).parse(input);
    return homeToken(code, pin);
  }
  if (action === "enroll-request") {
    throw new RequestError(410, "Las inscripciones se abren desde Recepción.");
  }

  if (action === "machine-public") {
    const body = z.object({ gymId: gymIdInput, machineId: id }).parse(input);
    let uid: string | undefined;
    const header = request.headers.get("authorization");
    if (header?.startsWith("Bearer ")) {
      try {
        const token = await adminAuth().verifyIdToken(header.slice(7));
        if (token.member === true && token.gymId === body.gymId) uid = token.uid;
      } catch { /* Public machine pages remain readable without a session. */ }
    }
    return machinePublic(body.gymId, body.machineId, uid);
  }

  const user = await identity(request);
  let role = user.firebase.sign_in_provider === "password" ? staffRole(user) : null;
  if (!role && user.firebase.sign_in_provider === "custom" && user.member === true) {
    const memberGymId = user.gymId === undefined ? defaultGymId : gymIdInput.parse(user.gymId);
    await member(user.uid, memberGymId);
  }

  if (action === "exercise-media-images") {
    if (!role && user.member !== true) throw new RequestError(403, "Iniciá sesión para ver esta imagen.");
    const { ids } = z.object({ ids: z.array(id).min(1).max(48) }).parse(input);
    return localExerciseMediaBatch(ids);
  }

  if (action === "member-account" || action === "member-account-save" || action === "member-account-photo") {
    if (user.firebase.sign_in_provider !== "custom" || user.member !== true || (user.qr !== true && user.homeAccess !== true)) {
      throw new RequestError(403, "Acceso exclusivo de socios.");
    }
    const gymId = user.gymId === undefined ? defaultGymId : gymIdInput.parse(user.gymId);
    if (action === "member-account") return memberAccount(user.uid, gymId);
    if (action === "member-account-photo") {
      if (!(input instanceof FormData)) throw new RequestError(400, "Seleccioná una foto para cargar.");
      const file = input.get("file");
      if (!(file instanceof File)) throw new RequestError(400, "Seleccioná una foto para cargar.");
      if (file.size > MAX_MEMBER_PHOTO_BYTES) throw new RequestError(413, "La foto debe pesar menos de 30 MB.");
      const bytes = Buffer.from(await file.arrayBuffer());
      return saveMemberPhoto(user.uid, gymId, bytes);
    }
    const { name, pin, dateOfBirth } = z.object({ name: shortText, pin: memberPin,
      dateOfBirth: z.union([z.literal(""), dateOfBirthInput]).transform((value) => value || null).optional() }).parse(input);
    return saveMemberAccount(user.uid, gymId, name, pin, dateOfBirth);
  }

  if (role && action === "routine-suggestions") return routineSuggestions();
  if (staffActions.has(action) && !(action === "workout-active" || action === "workout-patch" || action.startsWith("canvas-")) || role && (action === "workout-active" || action === "workout-patch" || action.startsWith("canvas-"))) {
    if (!role) throw new RequestError(403, "Acceso exclusivo del equipo del gimnasio.");
    if (["gyms", "gym-save", "gym-logo-upload", "gym-logo-delete", "staff-accounts", "staff-save", "staff-key", "prototypes", "prototype-save", "prototype-delete", "review-save", "review-maps-save", "exercise-delete", "exercise-global-catalog", "gym-qr-rotate", "developer-member-preview", "developer-member-routine-save"].includes(action) && role !== "dev") {
      throw new RequestError(403, "Solo Desarrollo puede gestionar gimnasios y accesos del equipo.");
    }
    if (action === "gyms") return gyms();
    if (action === "gym-save") {
      const { gymId, name, createOnly } = z.object({ gymId: gymIdInput, name: shortText, createOnly: z.boolean() }).parse(input);
      return saveGym(gymId, name, createOnly);
    }
    const legacyOwner = user.role === undefined && user.admin === true;
    const association = gymIdInput.safeParse(user.gymId ?? (role === "dev" || legacyOwner ? defaultGymId : undefined));
    if (!association.success) throw new RequestError(403, "Esta cuenta no tiene un gimnasio asignado.");
    const ownGym = association.data;
    const selected = request.headers.get("x-gym-id");
    if (role !== "dev" && selected && selected !== ownGym) throw new RequestError(403, "No tenés acceso a ese gimnasio.");
    const gymId = role === "dev" && selected ? gymIdInput.parse(selected) : ownGym;
    const gym = await requireGym(gymId);
    if (role === "instructor" && ["member-pin-save", "member-profile-save", "member-delete", "member-ban", "review-settings", "plan-save", "metrics", "gym-links", "gym-links-save"].includes(action)) {
      throw new RequestError(403, "Esta operación requiere permisos de administración.");
    }
    switch (action) {
      case "gym-logo-upload": {
        if (!(input instanceof FormData)) throw new RequestError(400, "Seleccioná un logo para cargar.");
        const file = input.get("file");
        if (!(file instanceof File)) throw new RequestError(400, "Seleccioná un logo para cargar.");
        if (file.size > MAX_GYM_LOGO_BYTES) throw new RequestError(413, "El logo debe pesar menos de 5 MB.");
        return saveGymLogo(gymId, Buffer.from(await file.arrayBuffer()));
      }
      case "gym-logo-delete": return deleteGymLogo(gymId);
      case "machines-list": return listMachines(gymId);
      case "machine-create": {
        if (role !== "dev") throw new RequestError(403, "Solo Desarrollo puede crear máquinas.");
        return createMachine(gymId, z.object({ name: shortText }).parse(input).name);
      }
      case "machine-delete": {
        if (role !== "dev") throw new RequestError(403, "Solo Desarrollo puede eliminar máquinas.");
        return deleteMachine(gymId, z.object({ id }).parse(input).id);
      }
      case "machine-exercises-save": {
        const body = z.object({ id, items: z.array(z.object({ exerciseId: id, variantId: id })).max(300).default([]), exerciseIds: z.array(id).max(100).default([]) }).parse(input);
        return saveMachineExercises(gymId, body.id, body.items, body.exerciseIds);
      }
      case "developer-member-preview": {
        const { uid } = z.object({ uid: id }).parse(input);
        return home(uid, gymId);
      }
      case "developer-member-routine-save": {
        const { uid, routine } = z.object({ uid: id, routine: routineInput }).parse(input);
        if (routine.userId !== uid) throw new RequestError(400, "La rutina debe quedar asignada al socio seleccionado.");
        return saveRoutine(routine, gymId, { uid: user.uid, member: false });
      }
      case "exercise-media-catalog": return listExerciseMediaReferences();
      case "staff-workout-exercise-ids": {
        const { uid } = z.object({ uid: id }).parse(input);
        await member(uid, gymId);
        return workoutExerciseIds(uid, gymId);
      }
      case "canvas-get": {
        const body = workoutActiveInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return canvasGet(body.uid, gymId, body.sinceRevision, body.workoutId);
      }
      case "canvas-start": {
        const body = z.object({ uid: id, routineId: id, forceReplace: z.boolean().optional().default(false) }).parse(input);
        await member(body.uid, gymId);
        return canvasStart(body.uid, body.routineId, gymId, user.uid, role === "dev" ? "developer" : role, body.forceReplace);
      }
      case "canvas-patch": {
        const body = workoutPatchInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return canvasPatch(body.uid, body.sessionId, body.op, gymId, user.uid);
      }
      case "canvas-finish": {
        const body = canvasFinishInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        if (body.rows && body.revision !== undefined && body.saveKey) return saveCollaborativeWorkoutRecord(body.uid, { workoutId: body.sessionId, rows: body.rows, revision: body.revision, saveKey: body.saveKey }, gymId);
        return canvasFinish(body.uid, body.sessionId, gymId, user.uid, role === "dev" ? "developer" : role);
      }
      case "staff-workout-active": {
        const { uid, routineId } = z.object({ uid: id, routineId: id }).parse(input);
        await member(uid, gymId);
        return (await resumeWorkout(uid, routineId, gymId, user.uid)) ?? resumeAnyWorkout(uid, gymId, user.uid);
      }
      case "workout-active": {
        const body = workoutActiveInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return activeWorkoutState(body.uid, gymId, body.sinceRevision);
      }
      case "workout-patch": {
        const body = workoutPatchInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return patchWorkout(body.uid, body.sessionId, body.op, gymId, user.uid);
      }
      case "staff-workout-start": {
        const { uid, routineId, forceReplace } = z.object({ uid: id, routineId: id, forceReplace: z.boolean().optional().default(false) }).parse(input);
        await member(uid, gymId);
        return startWorkout(uid, routineId, gymId, user.uid, role === "dev" ? "developer" : role, forceReplace);
      }
      case "staff-active-workouts": return activeRoutineIds(gymId);
      case "staff-workout-history": {
        const body = workoutHistoryInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return workoutHistory(body.uid, gymId, body.page, body.exerciseId, body.variantId);
      }
      case "staff-workout-record": {
        const body = workoutRecordInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        const data = await workoutRecord(body.uid, body.workoutId, gymId);
        if (!data.workout.finished) throw new RequestError(404, "Entrenamiento inexistente.");
        return data;
      }
      case "staff-workout-save": {
        const body = workoutSaveInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return saveCollaborativeWorkoutRecord(body.uid, body, gymId);
      }
      case "staff-workout-series": {
        const body = z.object({ uid: id }).merge(seriesInput).parse(input);
        await member(body.uid, gymId);
        return saveSeries(body.uid, body, gymId, user.uid);
      }
      case "staff-workout-finish": {
        const body = z.object({ uid: id, workoutId: id }).parse(input);
        await member(body.uid, gymId);
        return finishWorkout(body.uid, body.workoutId, gymId, body.uid, role === "dev" ? "developer" : role);
      }
      case "admin": {
        const overview = await adminOverview(gymId, role);
        if (role === "admin") {
          const qrKey = await gymQrKey(gymId);
          return qrKey ? { ...overview, checkInUrl: checkInUrl(gymId, qrKey) } : overview;
        }
        return overview;
      }
      case "gym-qr-rotate": return rotateGymQr(gymId, z.object({ previous: qrKeyInput }).parse(input).previous);
      case "gym-links": return gymLinks(gymId);
      case "gym-links-save": {
        const url = z.string().trim().max(2048);
        const links = z.object({ whatsapp: url, facebook: url, instagram: url, tiktok: url, maps: url }).parse(input);
        const invalid: GymLinkKey | undefined = gymLinkKeys.find((key) => links[key] && !isGymLink(key, links[key]));
        if (invalid) throw new RequestError(400, `Ingresá un enlace HTTPS válido de ${gymLinkLabels[invalid]}.`);
        return saveGymLinks(gymId, links);
      }
      case "members": return dashboardRoster(gymId, z.object({
        page: z.number().int().positive().default(1),
        name: z.string().trim().max(100).optional(), pin: memberPin.optional(),
        status: z.enum(["active", "expired", "expiring"]).optional(),
        gender: z.enum(["M", "F", "X"]).optional(), planId: id.optional(),
      }).parse(input));
      case "member-delete": return archiveMember(gymId, z.object({ uid: id }).parse(input).uid);
      case "member-ban": { const body = z.object({ uid: id, banned: z.boolean() }).parse(input); return setMemberBan(gymId, body.uid, body.banned); }
      case "metrics": return dashboardMetrics(gymId);
      case "plans": return trainingPlans(gymId);
      case "plan-save": return saveTrainingPlan(gymId, z.object({
        id, name: shortText, days: z.number().int().min(1).max(3650), priceCents: amount.nullable(),
      }).parse(input));
      case "member-detail": {
        const { uid, page } = z.object({ uid: id, page: z.number().int().min(0).max(200).default(0) }).parse(input);
        return dashboardMember(gymId, uid, page);
      }
      case "member-history": {
        const body = z.object({ uid: id, kind: z.enum(["attendance", "payments"]), page: z.number().int().min(0).max(200).default(0),
          from: dateInput.optional(), to: dateInput.optional() }).refine(({ from, to }) => !from || !to || from <= to, { message: "El rango de fechas no es válido." }).parse(input);
        return dashboardMemberHistory(gymId, body.uid, body.kind, body.page, body.from, body.to);
      }
      case "member-pin": return dashboardPin(gymId, z.object({ uid: id }).parse(input).uid);
      case "member-pin-save": {
        const { uid, pin } = z.object({ uid: id, pin: memberPin }).parse(input);
        const profile = await member(uid, gymId);
        return saveMember({ id: uid, loginId: profile.loginId, pin }, gymId);
      }
      case "member-profile-save": {
        const { uid, ...fields } = z.object({ uid: id, name: shortText,
          dateOfBirth: z.union([z.literal(""), dateOfBirthInput]).transform((value) => value || null),
          gender: z.enum(["M", "F", "X"]) }).parse(input);
        const profile = await member(uid, gymId);
        return saveMember({ ...withAge(fields), id: uid, loginId: profile.loginId }, gymId);
      }
      case "desk-day": return receptionDay(gymId, z.object({ date: dateInput }).parse(input).date);
      case "desk-month": {
        const { month } = z.object({ month: z.string().regex(/^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/) }).parse(input);
        const [year, number] = month.split("-").map(Number);
        const next = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10) as DateOnly;
        return receptionMonth(gymId, `${month}-01` as DateOnly, next);
      }
      case "review-settings": return reviewSettings(gymId, gym.name);
      case "review-maps-save": return saveReviewMaps(gymId, gym.name, z.object({ mapsUrl: mapsLink }).parse(input).mapsUrl);
      case "review-save": {
        const settings = z.object({
          title: shortText,
          placeName: shortText,
          mapsUrl: mapsLink,
          background: z.string().max(maxReviewBackgroundBase64).nullable().optional(),
        }).parse(input);
        await saveReview(gymId, settings);
        return reviewSettings(gymId, gym.name);
      }
      case "member": {
        const profile = withAge(memberProfile.parse(input));
        if (profile.id && role === "instructor") throw new RequestError(403, "Esta operación requiere permisos de administración.");
        return saveMember(profile, gymId);
      }
      case "exercise": return saveExercise({ uid: user.uid, role }, exerciseInput.parse(input), gymId);
      case "exercise-global-catalog": return listGlobalExercises();
      case "exercise-media-reference": {
        const { id: exerciseId, variantId, referenceId, scope } = z.object({ id, variantId: id, referenceId: id, scope: z.enum(["gym", "global"]).default("global") }).parse(input);
        return setGlobalExerciseMediaReference({ uid: user.uid, role }, exerciseId, variantId, referenceId, gymId, scope);
      }
      case "exercise-delete": {
        const exercise = z.object({ id, scope: z.enum(["gym", "global"]).optional() }).parse(input);
        return deleteExercise({ uid: user.uid, role }, exercise.id, gymId, exercise.scope);
      }
      case "routine": return saveRoutine(routineInput.parse(input), gymId, { uid: user.uid, member: false });
      case "routine-member-preferences": return routinePreferences(gymId, z.object({ uid: id }).parse(input).uid);
      case "routine-delete": {
        const routine = z.object({ id, userId: id }).parse(input);
        return deleteRoutine(gymId, routine.id, routine.userId, role);
      }
      case "desk": return desk(gymId);
      case "enroll-open": return newTicket(gymId, z.object({ ticketId }).parse(input).ticketId);
      case "enroll-pin": return reservePin(gymId, z.object({ ticketId }).parse(input).ticketId);
      case "enroll-draft": return enrollmentDraft(gymId, z.object({ ticketId }).parse(input).ticketId);
      case "enroll-close": {
        const { ticketId: enrollmentId, draft } = z.object({ ticketId, draft: enrollmentFields }).parse(input);
        try {
          const { source, planId, amount: amountCents, paidOn, ...profile } = enrollmentClose.parse(draft);
          const plan = await trainingPlan(gymId, planId);
          return await closeTicket(gymId, enrollmentId, { ...withAge(profile),
            payment: { source, plan, amountCents, ...(source === "prepaid" && paidOn ? { paidOn } : {}) } });
        } catch (error) {
          await rememberFailedEnrollment(gymId, enrollmentId, draft).catch(() => {
            console.warn("No se pudo recuperar el borrador de inscripción.");
          });
          throw error;
        }
      }
      case "renewal-member": return renewalMember(gymId, z.union([z.object({ uid: id }), z.object({ pin: memberPin })]).parse(input));
      case "prototypes": return prototypes(gymId);
      case "prototype-delete": return removePrototype(gymId, z.object({ id: z.string().regex(prototypeIdPattern) }).parse(input).id);
      case "prototype-save": {
        const fields = { name: shortText, kind: z.enum(["nfc", "qr"]),
          customUrl: z.string().trim().max(2048).refine((url) => Boolean(prototypeRedirect(url)), "Ingresá un enlace HTTPS de destino válido.").nullable().optional() };
        const prototype = z.discriminatedUnion("create", [
          z.object({ ...fields, create: z.literal(true), id: z.string().uuid().transform((value) => value.toLowerCase()) }),
          z.object({ ...fields, create: z.literal(false), id: z.string().regex(prototypeIdPattern) }),
        ]).parse(input);
        return savePrototype(gymId, prototype);
      }
      case "staff-accounts": return staffAccounts(gymId);
      case "staff-key": {
        const { uid, password } = z.object({ uid: z.string().min(1).max(128).regex(/^[^/]+$/), password: staffPassword }).parse(input);
        return rotateStaffKey(gymId, uid, password);
      }
      case "staff-save": {
        const { role, email, password } = z.object({
          role: z.enum(["admin", "instructor"]), email: z.string().trim().toLowerCase().email().max(254),
          password: staffPassword,
        }).parse(input);
        return provisionStaff(gymId, role, email, password);
      }
      case "renew": {
        const body = z.object({ userId: id, operationId: z.string().uuid(), planId: id, amountCents: amount }).parse(input);
        const plan = await trainingPlan(gymId, body.planId);
        return renew(body.userId, { amountCents: body.amountCents, plan }, body.operationId, undefined, gymId);
      }
    }
  }
  if (user.firebase.sign_in_provider !== "custom" || user.member !== true || (user.qr !== true && user.homeAccess !== true)) {
    throw new RequestError(403, "Acceso exclusivo de socios.");
  }
  const gymId = user.gymId === undefined ? defaultGymId : gymIdInput.parse(user.gymId);
  if (action !== "home") await member(user.uid, gymId);
  switch (action) {
    case "routine-suggestions": return routineSuggestions();
    case "training-preferences-save": return saveTrainingPreferences(user.uid, gymId, z.object({
      level: z.enum(["Básico", "Intermedio", "Avanzado"]),
      blocks: z.array(z.enum(["Empuje", "Tracción", "Piernas", "Core", "Cardio"])).min(1).max(5),
    }).parse(input));
    case "training-preferences-complete": {
      const preferences = z.object({
        level: z.enum(["Básico", "Intermedio", "Avanzado"]),
        blocks: z.array(z.enum(["Empuje", "Tracción", "Piernas", "Core", "Cardio"])).min(1).max(5),
      }).parse(input);
      await saveTrainingPreferences(user.uid, gymId, preferences);
      return assignSuggestedRoutines(gymId, user.uid, preferences);
    }
    case "routine-preferences": return routinePreferences(gymId, user.uid);
    case "member-routine": return saveRoutine({ ...routineInput.omit({ userId: true, editableBy: true }).parse(input), userId: user.uid },
      gymId, { uid: user.uid, member: true });
    case "home": return home(user.uid, gymId);
    case "member-attendance": return memberAttendance(user.uid, gymId);
    case "qr-entry-status": {
      const entry = qrEntryInput.parse(input);
      await requireQr(entry.gymId, entry.qrKey);
      if (entry.gymId !== gymId || user.qr !== true) return { attendanceToday: false };
      return memberAttendance(user.uid, gymId);
    }
    case "start": return startWorkout(user.uid, z.object({ routineId: id }).parse(input).routineId, gymId);
    case "canvas-get": {
      const body = workoutActiveInput.parse(input);
      return canvasGet(user.uid, gymId, body.sinceRevision, body.workoutId);
    }
    case "canvas-start": {
      const body = z.object({ routineId: id, forceReplace: z.boolean().optional().default(false) }).parse(input);
      return canvasStart(user.uid, body.routineId, gymId, user.uid, "client", body.forceReplace);
    }
    case "canvas-patch": {
      const body = workoutPatchInput.parse(input);
      return canvasPatch(user.uid, body.sessionId, body.op, gymId, user.uid);
    }
    case "canvas-finish": {
      const body = canvasFinishInput.parse(input);
      if (body.rows && body.revision !== undefined && body.saveKey) return saveWorkoutRecord(user.uid, { workoutId: body.sessionId, rows: body.rows, revision: body.revision, saveKey: body.saveKey }, gymId, false);
      return canvasFinish(user.uid, body.sessionId, gymId, user.uid, "client");
    }
    case "workout-active": {
      const body = workoutActiveInput.parse(input);
      return body.routineId ? resumeWorkout(user.uid, body.routineId, gymId) : activeWorkoutState(user.uid, gymId, body.sinceRevision);
    }
    case "workout-patch": {
      const body = workoutPatchInput.parse(input);
      return patchWorkout(user.uid, body.sessionId, body.op, gymId);
    }
    case "workout-active-any": return resumeAnyWorkout(user.uid, gymId);
    case "workout-cancel": return cancelWorkout(user.uid, z.object({ routineId: id }).parse(input).routineId, gymId);
    case "workout-history": {
      const body = workoutHistoryInput.parse(input);
      return workoutHistory(user.uid, gymId, body.page, body.exerciseId, body.variantId);
    }
    case "exercise-favorites":
      if (role || user.member !== true) throw new RequestError(403, "Acceso exclusivo de socios.");
      return exerciseFavorites(user.uid, gymId);
    case "exercise-favorite-save": {
      if (role || user.member !== true) throw new RequestError(403, "Acceso exclusivo de socios.");
      const favorite = z.object({ exerciseId: id, variantId: id, favorite: z.boolean() }).parse(input);
      return setExerciseFavorite(user.uid, gymId, favorite.exerciseId, favorite.variantId, favorite.favorite);
    }
    case "workout-exercise-ids": return workoutExerciseIds(user.uid, gymId);
    case "workout-record": return workoutRecord(user.uid, workoutRecordInput.parse(input).workoutId, gymId);
    case "workout-save": return saveWorkoutRecord(user.uid, workoutSaveInput.parse(input), gymId, false);
    case "progress": {
      const { exerciseId, variantId, workoutId, history } = exerciseIds.extend({ history: z.boolean().optional() }).parse(input);
      return getProgress(user.uid, exerciseId, variantId, workoutId, gymId, history);
    }
    case "series": return saveSeries(user.uid, seriesInput.parse(input), gymId);
    case "finish": return finishWorkout(user.uid, z.object({ workoutId: id }).parse(input).workoutId, gymId);
    default: throw new RequestError(404, "Acción desconocida.");
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  try {
    const input: unknown = ["member-account-photo", "gym-logo-upload"].includes(action)
      ? await request.formData().catch(() => null)
      : await request.json().catch(() => null);
    const result = await handle(request, action, input);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ message: error.message }, { status: error.status });
    if (error instanceof ZodError) {
      const issue = error.issues.find((item) => ["mapsUrl", "customUrl", "paidOn"].includes(String(item.path[0])) && item.code === "custom");
      const field = action === "enroll-close" ? error.issues[0]?.path.at(-1) : undefined;
      const enrollmentMessages: Record<string, string> = {
        name: "Ingresá el nombre y apellido del socio.", dateOfBirth: "Ingresá una fecha de nacimiento válida.",
        gender: "Seleccioná el género del socio.", pin: "Generá un PIN válido de 4 a 12 dígitos.",
        planId: "Seleccioná un plan válido.", amount: "Ingresá un importe mayor a cero.", paidOn: "Ingresá la fecha del primer pago.",
      };
      return NextResponse.json({ message: issue?.message ?? (typeof field === "string" ? enrollmentMessages[field] : undefined)
        ?? "Revisá los campos del formulario e intentá de nuevo." }, { status: 400 });
    }
    if (action === "staff-save" || action === "staff-key") {
      const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
      console.error("Error de gestión de claves", code ?? "unknown");
    } else console.error("[api]", action, error);
    return NextResponse.json({ message: "Hubo un problema de conexión. Volvé a intentar." }, { status: 500 });
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action === "workout-active-stream-disabled") {
    try {
      const user = await identity(request);
      const role = user.firebase.sign_in_provider === "password" ? staffRole(user) : null;
      const uid = id.parse(request.nextUrl.searchParams.get("uid"));
      const memberOwner = !role && user.uid === uid && user.member === true;
      if (!memberOwner && (!role || !["instructor", "admin", "dev"].includes(role))) throw new RequestError(403, "Acceso exclusivo del gimnasio.");
      const association = gymIdInput.safeParse(user.gymId ?? (role === "dev" || memberOwner ? defaultGymId : undefined));
      if (!association.success) throw new RequestError(403, "Esta cuenta no tiene un gimnasio asignado.");
      const selected = request.headers.get("x-gym-id");
      if (role !== "dev" && selected && selected !== association.data) throw new RequestError(403, "No tenÃ©s acceso a ese gimnasio.");
      const gymId = role === "dev" && selected ? gymIdInput.parse(selected) : association.data;
      await requireGym(gymId);
      await member(uid, gymId);
      const encoder = new TextEncoder();
      let unsubscribe = () => {};
      const stream = new ReadableStream({
        async start(controller) {
          const send = (data: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          try { unsubscribe = watchActiveWorkoutPersistent(uid, gymId, send, (error) => controller.error(error)); }
          catch (error) { controller.error(error); }
          request.signal.addEventListener("abort", () => { unsubscribe(); controller.close(); }, { once: true });
        },
        cancel() { unsubscribe(); },
      });
      return new NextResponse(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-store", Connection: "keep-alive" } });
    } catch (error) {
      if (error instanceof RequestError) return NextResponse.json({ message: error.message }, { status: error.status });
      return NextResponse.json({ message: "Hubo un problema de conexiÃ³n. VolvÃ© a intentar." }, { status: 500 });
    }
  }
  return NextResponse.json({ message: "Método GET no implementado para esta ruta." }, { status: 404 });
}
