import { NextRequest, NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { defaultGymId, gymIdPattern, qrKeyPattern, staffRole } from "@/lib/access";
import { adminOverview, deleteRoutine, routinePreferences, saveRoutine } from "@/server/catalog";
import { routineSuggestions } from "@/server/routine-suggestions";
import { routineIcons } from "@/lib/routine-options";
import { dashboardMember, dashboardMetrics, dashboardPin, dashboardRoster, receptionDay, receptionMonth, renewalMember } from "@/server/dashboard";
import { saveTrainingPlan, trainingPlan, trainingPlans } from "@/server/plans";
import { gymDate } from "@/lib/rules";
import { deleteExercise, listExerciseMediaReferences, listGlobalExercises, saveExercise, setGlobalExerciseMediaReference } from "@/server/exercises";
import { localExerciseMediaBatch } from "@/server/exercise-media";
import { RequestError } from "@/server/errors";
import { adminAuth } from "@/server/firebase";
import { archiveMember, checkIn, home, member, memberAccount, memberAttendance, renew, saveMember, saveMemberAccount } from "@/server/members";
import { closeTicket, desk, enrollmentDraft, newTicket, rememberFailedEnrollment, reservePin } from "@/server/enrollment";
import { gyms, provisionStaff, requireGym, requireQr, rotateGymQr, rotateStaffKey, saveGym, staffAccounts } from "@/server/gyms";
import { gymLinkKeys, gymLinkLabels, isGymLink, type GymLinkKey } from "@/lib/gym-links";
import { gymLinks, saveGymLinks } from "@/server/gym-links";
import { prototypes, prototypeIdPattern, removePrototype, savePrototype } from "@/server/prototypes";
import { qrToken } from "@/server/pins";
import { homeToken } from "@/server/home-access";
import type { DateOnly } from "@/lib/models";
import { isGoogleMapsUrl, maxReviewBackgroundBase64, prototypeRedirect } from "@/lib/reviews";
import { listNegativeReviews, reviewSettings, saveReview, saveReviewMaps, submitNegativeReview } from "@/server/reviews";
import { finishWorkout, getProgress, resumeWorkout, saveSeries, saveWorkoutRecord, startWorkout, workoutExerciseIds, workoutHistory, workoutRecord } from "@/server/training";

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
  return year >= current - 125 && year < current;
});
const age = z.number().int().min(1).max(125);
const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) && !value.startsWith("0000");
}).transform((value) => value as DateOnly);
const qrPin = z.string().regex(/^\d{4}$/);
const memberPin = z.string().regex(/^\d{4,12}$/);
const homeCode = z.string().trim().regex(/^[A-HJ-NP-Z2-9]{8}$/i).transform((value) => value.toUpperCase());
const ticketId = z.string().regex(/^[a-f0-9]{32}$/);
const mapsLink = z.string().trim().max(2048).refine(isGoogleMapsUrl, "Pegá un enlace HTTPS de Google Maps o del Perfil de Negocio.");
const enrollmentFields = z.object({
  name: z.string().max(100), birthYear: z.string().max(20), gender: z.string().max(1), pin: z.string().max(4),
  source: z.enum(["new", "prepaid"]), planId: z.string().max(80), amount: z.string().max(12), paidOn: z.string().max(10),
});
const enrollmentClose = enrollmentFields.extend({
  name: shortText, birthYear: z.string().regex(/^\d{4}$/).transform(Number).pipe(birthYear),
  gender: z.enum(["M", "F", "X"]), pin: qrPin, planId: id,
  amount: z.string().trim().regex(/^\d{1,9}([.,]\d{1,2})?$/).transform((value) => Math.round(Number(value.replace(",", ".")) * 100)).pipe(amount),
  paidOn: z.union([z.literal(""), dateInput]),
}).refine((entry) => entry.source === "new" || Boolean(entry.paidOn), { path: ["paidOn"], message: "Ingresá la fecha que abonó." });
const exerciseIds = z.object({ exerciseId: id, variantId: id, workoutId: id });
const memberProfile = z.object({
  id: id.optional(), loginId, pin: memberPin.optional(), name: shortText, gender: shortText.nullable(),
  age: age.optional(), birthYear: birthYear.optional(), currentWeight: z.number().positive().max(700).nullable(),
  service: shortText.optional(), promotion: shortText.nullable().optional(),
});
const exerciseInput = z.object({
  id: id.optional(), name: shortText, muscleGroup: shortText,
  scope: z.enum(["gym", "global"]).optional(),
  techniqueRecommendation: z.string().trim().max(2000).default(""),
  iconUrl: z.string().max(2048).url().refine((value) => value.startsWith("https://")).nullable().optional(),
  variants: z.array(z.union([shortText.transform((variantName) => ({ variantName })),
    z.object({ variantId: id.optional(), variantName: shortText })])).min(1).max(20),
});
const routineInput = z.object({
  id: id.optional(), userId: id, routineName: shortText, icon: z.enum(routineIcons).optional(),
  exercises: z.array(z.object({
    baseExerciseId: id, defaultVariantId: id.optional(), targetSets: z.number().int().min(1).max(20),
    combination: z.object({ variantName: shortText, implement: z.string().trim().max(100) }).optional(),
    restSeconds: z.number().int().min(0).max(900).optional(), setGoal: shortText.optional(),
  }).refine((item) => Boolean(item.defaultVariantId || item.combination))).min(1).max(30),
});
const seriesInput = exerciseIds.extend({
  slotId: id.optional(),
  index: z.number().int().min(0).max(599), weight: z.number().min(0).max(1500), reps: z.number().int().min(1).max(1000),
});
const workoutRecordInput = z.object({ workoutId: id });
const workoutHistoryInput = z.object({
  page: z.number().int().positive().default(1), exerciseId: id.optional(), variantId: id.optional(),
});
const workoutSaveInput = workoutRecordInput.extend({
  revision: z.number().int().nonnegative(), saveKey: z.string().uuid(),
  rows: z.array(seriesInput.omit({ index: true, workoutId: true })).max(600),
});
function withAge<T extends { age?: number; birthYear?: number }>(profile: T) {
  const years = profile.birthYear ? Number(gymDate().slice(0, 4)) - profile.birthYear : profile.age;
  if (years === undefined) throw new RequestError(400, "Ingresá el año de nacimiento.");
  return { ...profile, age: years };
}

const staffActions = new Set([
  "gyms", "gym-save", "staff-accounts", "staff-save", "staff-key", "prototypes", "prototype-save", "prototype-delete", "review-maps-save",
  "admin", "member", "member-pin", "member-pin-save", "member-profile-save", "member-detail", "member-delete", "members", "renew", "exercise", "exercise-delete", "exercise-media-reference", "exercise-media-catalog",
  "developer-member-preview", "developer-member-routine-save", "staff-workout-exercise-ids",
  "routine", "routine-delete", "routine-member-preferences", "desk", "desk-day", "desk-month", "enroll-open", "enroll-pin", "enroll-close", "enroll-draft", "renewal-member",
  "review-settings", "review-save", "negative-reviews", "plans", "plan-save", "metrics", "exercise-global-catalog",
  "staff-workout-history", "staff-workout-record", "staff-workout-save", "staff-workout-start", "staff-workout-active",
  "gym-qr-rotate", "gym-links", "gym-links-save",
]);

const sessionErrors = new Set([
  "auth/argument-error", "auth/invalid-argument", "auth/invalid-id-token", "auth/id-token-expired",
  "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found",
]);

async function identity(request: NextRequest): Promise<Awaited<ReturnType<ReturnType<typeof adminAuth>["verifyIdToken"]>>> {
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
  if (action === "review-negative-submit") {
    const body = z.object({
      gymId: gymIdInput, rating: z.number().int().min(1).max(3),
      comment: z.string().trim().min(8).max(1200), website: z.string().max(200).optional().default(""),
      openedAt: z.number().int().nonnegative(),
    }).parse(input);
    if (body.website) return { submitted: true };
    const elapsed = Date.now() - body.openedAt;
    if (elapsed < 1200 || elapsed > 86_400_000) throw new RequestError(400, "CompletÃ¡ el comentario e intentÃ¡ otra vez.");
    const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      || request.headers.get("x-real-ip") || "unknown";
    const agent = request.headers.get("user-agent")?.slice(0, 180) ?? "unknown";
    return submitNegativeReview(body.gymId, body.rating, body.comment, `${address}:${agent}`);
  }
  if (action === "enroll-request") {
    throw new RequestError(410, "Las inscripciones se abren desde Recepción.");
  }

  const user = await identity(request);
  let role = user.firebase.sign_in_provider === "password" ? staffRole(user) : null;

  if (action === "exercise-media-images") {
    if (!role && user.member !== true) throw new RequestError(403, "Iniciá sesión para ver esta imagen.");
    const { ids } = z.object({ ids: z.array(id).min(1).max(48) }).parse(input);
    return localExerciseMediaBatch(ids);
  }

  if (action === "member-account" || action === "member-account-save") {
    if (user.firebase.sign_in_provider !== "custom" || user.member !== true || (user.qr !== true && user.homeAccess !== true)) {
      throw new RequestError(403, "Acceso exclusivo de socios.");
    }
    const gymId = user.gymId === undefined ? defaultGymId : gymIdInput.parse(user.gymId);
    if (action === "member-account") return memberAccount(user.uid, gymId);
    const { name, pin } = z.object({ name: shortText, pin: memberPin }).parse(input);
    return saveMemberAccount(user.uid, gymId, name, pin);
  }

  if (role && action === "routine-suggestions") return routineSuggestions();
  if (staffActions.has(action)) {
    if (!role) throw new RequestError(403, "Acceso exclusivo del equipo del gimnasio.");
    if (["gyms", "gym-save", "staff-accounts", "staff-save", "staff-key", "prototypes", "prototype-save", "prototype-delete", "review-save", "review-maps-save", "exercise-delete", "exercise-global-catalog", "exercise-media-reference", "exercise-media-catalog", "gym-qr-rotate", "developer-member-preview", "developer-member-routine-save"].includes(action) && role !== "dev") {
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
    if (action === "developer-member-preview") {
      if (process.env.NODE_ENV !== "development") throw new RequestError(404, "La vista previa de socio solo estÃ¡ disponible en local.");
      const { uid } = z.object({ uid: id }).parse(input);
      await member(uid, gymId);
      return home(uid, gymId);
    }
    if (action === "developer-member-routine-save") {
      if (process.env.NODE_ENV !== "development") throw new RequestError(404, "La vista previa de socio solo estÃ¡ disponible en local.");
      const { uid, routine } = z.object({ uid: id, routine: routineInput }).parse(input);
      if (routine.userId !== uid) throw new RequestError(400, "La rutina debe pertenecer al socio que estÃ¡s previsualizando.");
      await member(uid, gymId);
      return saveRoutine({ ...routine, userId: uid }, gymId, { uid, member: true });
    }
    if (role === "instructor" && ["member-pin-save", "member-profile-save", "member-delete", "review-settings", "negative-reviews", "plan-save", "metrics", "gym-links", "gym-links-save"].includes(action)) {
      throw new RequestError(403, "Esta operación requiere permisos de administración.");
    }
    switch (action) {
      case "staff-workout-history": {
        const body = workoutHistoryInput.extend({ uid: id }).parse(input);
        await member(body.uid, gymId);
        return workoutHistory(body.uid, gymId, body.page, body.exerciseId, body.variantId);
      }
      case "staff-workout-exercise-ids": {
        const { uid } = z.object({ uid: id }).parse(input);
        await member(uid, gymId);
        return workoutExerciseIds(uid, gymId);
      }
      case "staff-workout-start": {
        const body = z.object({ uid: id, routineId: id }).parse(input);
        await member(body.uid, gymId);
        return startWorkout(body.uid, body.routineId, gymId);
      }
      case "staff-workout-active": {
        const body = z.object({ uid: id, routineId: id }).parse(input);
        await member(body.uid, gymId);
        return resumeWorkout(body.uid, body.routineId, gymId);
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
        return saveWorkoutRecord(body.uid, body, gymId, true);
      }
      case "admin": return adminOverview(gymId, role);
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
      case "metrics": return dashboardMetrics(gymId);
      case "plans": return trainingPlans(gymId);
      case "plan-save": return saveTrainingPlan(gymId, z.object({
        id, name: shortText, days: z.number().int().min(1).max(3650), priceCents: amount.nullable(),
      }).parse(input));
      case "member-detail": {
        const { uid, page } = z.object({ uid: id, page: z.number().int().min(0).max(200).default(0) }).parse(input);
        return dashboardMember(gymId, uid, page);
      }
      case "member-pin": return dashboardPin(gymId, z.object({ uid: id }).parse(input).uid);
      case "member-pin-save": {
        const { uid, pin } = z.object({ uid: id, pin: memberPin }).parse(input);
        const profile = await member(uid, gymId);
        return saveMember({ id: uid, loginId: profile.loginId, pin }, gymId);
      }
      case "member-profile-save": {
        const { uid, ...fields } = z.object({ uid: id, name: shortText, birthYear, gender: z.enum(["M", "F", "X"]) }).parse(input);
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
      case "negative-reviews": return listNegativeReviews(gymId, z.object({ cursor: id.optional() }).parse(input).cursor);
      case "review-maps-save": return saveReviewMaps(gymId, gym.name, z.object({ mapsUrl: mapsLink }).parse(input).mapsUrl);
      case "review-save": {
        const settings = z.object({
          name: shortText,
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
      case "exercise-media-catalog": return listExerciseMediaReferences();
      case "exercise-media-reference": {
        const { id: exerciseId, variantId, referenceId } = z.object({ id, variantId: id, referenceId: id }).parse(input);
        return setGlobalExerciseMediaReference({ uid: user.uid, role }, exerciseId, variantId, referenceId);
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
    case "routine-preferences": return routinePreferences(gymId, user.uid);
    case "member-routine": return saveRoutine({ ...routineInput.omit({ userId: true }).parse(input), userId: user.uid },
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
    case "workout-active": return resumeWorkout(user.uid, z.object({ routineId: id }).parse(input).routineId, gymId);
    case "workout-history": {
      const body = workoutHistoryInput.parse(input);
      return workoutHistory(user.uid, gymId, body.page, body.exerciseId, body.variantId);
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
    const input: unknown = await request.json().catch(() => null);
    const result = await handle(request, action, input);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ message: error.message }, { status: error.status });
    if (error instanceof ZodError) {
      const issue = error.issues.find((item) => ["mapsUrl", "customUrl", "paidOn"].includes(String(item.path[0])) && item.code === "custom");
      return NextResponse.json({ message: issue?.message ?? "Revisá los campos del formulario e intentá de nuevo." }, { status: 400 });
    }
    if (action === "staff-save" || action === "staff-key") {
      const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
      console.error("Error de gestión de claves", code ?? "unknown");
    } else console.error("Error de GYMPRO", error);
    return NextResponse.json({ message: "Hubo un problema de conexión. Volvé a intentar." }, { status: 500 });
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  await params;
  return NextResponse.json({ message: "Método GET no implementado para esta ruta." }, { status: 404 });
}
