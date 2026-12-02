import { NextRequest, NextResponse } from "next/server";
import { ZodError, z } from "zod";
import { defaultGymId, gymIdPattern, homeCodePattern, qrKeyPattern, staffRole } from "@/lib/access";
import { adminOverview, saveExercise, saveRoutine } from "@/server/catalog";
import { RequestError } from "@/server/errors";
import { adminAuth } from "@/server/firebase";
import { checkIn, home, member, renew, saveMember } from "@/server/members";
import { closeTicket, desk, newTicket, reservePin } from "@/server/enrollment";
import { gyms, prototypes, provisionStaff, requireGym, requireQr, rotateStaffKey, saveGym, savePrototype, staffAccounts } from "@/server/gyms";
import { qrToken } from "@/server/pins";
import { homeToken, issueHomeCode } from "@/server/home-access";
import type { DateOnly } from "@/lib/models";
import { isGoogleMapsUrl, maxReviewBackgroundBase64 } from "@/lib/reviews";
import { reviewSettings, saveReview } from "@/server/reviews";
import { finishWorkout, getProgress, saveSeries, startWorkout } from "@/server/training";

export const runtime = "nodejs";

const id = z.string().regex(/^[A-Za-z0-9-]{1,80}$/);
const staffPassword = z.string().min(12).max(128);
const shortText = z.string().trim().min(1).max(100);
const loginId = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,32}$/);
const gymIdInput = z.string().regex(gymIdPattern);
const qrKeyInput = z.string().regex(qrKeyPattern);
const daysInput = z.union([z.literal(1), z.literal(7), z.literal(30)]);
const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) && !value.startsWith("0000");
}).transform((value) => value as DateOnly);
const enrollmentPayment = z.discriminatedUnion("source", [
  z.object({ source: z.literal("new"), days: daysInput, amountCents: z.number().int().positive().max(99_999_999_999) }),
  z.object({ source: z.literal("existing"), expiryDate: dateInput }),
]);
const qrPin = z.string().regex(/^\d{4}$/);
const ticketId = z.string().regex(/^[a-f0-9]{32}$/);
const exerciseIds = z.object({ exerciseId: id, variantId: id, workoutId: id });
const memberProfile = z.object({
  id: id.optional(), loginId, pin: qrPin.optional(), name: shortText, gender: shortText.nullable(),
  age: z.number().int().min(1).max(125), currentWeight: z.number().positive().max(700).nullable(),
  service: shortText.optional(), promotion: shortText.nullable().optional(),
});
const exerciseInput = z.object({
  id: id.optional(), name: shortText, muscleGroup: shortText,
  techniqueRecommendation: z.string().trim().min(1).max(2000),
  variants: z.array(z.object({ variantId: id.optional(), variantName: shortText })).min(1).max(20),
});
const routineInput = z.object({
  id: id.optional(), userId: id, routineName: shortText,
  exercises: z.array(z.object({
    baseExerciseId: id, defaultVariantId: id, targetSets: z.number().int().min(1).max(20),
  })).min(1).max(30).refine((exercises) => new Set(exercises.map((item) => item.baseExerciseId)).size === exercises.length),
});
const seriesInput = exerciseIds.extend({
  index: z.number().int().min(0).max(599), weight: z.number().min(0).max(1500), reps: z.number().int().min(1).max(1000),
});

async function identity(request: NextRequest) {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) throw new RequestError(401, "Iniciá sesión para continuar.");
  try {
    return await adminAuth().verifyIdToken(header.slice(7), true);
  } catch {
    throw new RequestError(401, "Tu sesión venció. Volvé a entrar.");
  }
}

async function handle(request: NextRequest, action: string, input: unknown) {
  if (action === "pin-login") {
    const body = z.object({ gymId: gymIdInput, qrKey: qrKeyInput, pin: qrPin }).parse(input);
    const { uid, token } = await qrToken(body.gymId, body.qrKey, body.pin);
    await checkIn(uid, undefined, body.gymId);
    return { token };
  }
  if (action === "home-login") {
    const { code, pin } = z.object({ code: z.string().trim().regex(homeCodePattern), pin: qrPin }).parse(input);
    return homeToken(code, pin);
  }
  if (action === "enroll-request") {
    const body = z.object({ gymId: gymIdInput, qrKey: qrKeyInput, ticketId }).parse(input);
    await requireQr(body.gymId, body.qrKey);
    return newTicket(body.gymId, body.ticketId);
  }

  const user = await identity(request);
  const role = user.firebase.sign_in_provider === "password" ? staffRole(user) : null;
  if (["gyms", "gym-save", "staff-accounts", "staff-save", "staff-key", "prototypes", "prototype-save", "admin", "member", "renew", "exercise", "routine", "desk", "enroll-open", "enroll-pin", "enroll-close", "review-settings", "review-save"].includes(action)) {
    if (!role) throw new RequestError(403, "Acceso exclusivo del equipo del gimnasio.");
    if (["gyms", "gym-save", "staff-accounts", "staff-save", "staff-key", "prototypes", "prototype-save"].includes(action) && role !== "dev") {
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
    if (role === "instructor" && ["member", "renew", "exercise", "review-settings", "review-save"].includes(action)) {
      throw new RequestError(403, "Esta operación requiere permisos de administración.");
    }
    switch (action) {
      case "admin": return adminOverview(request.nextUrl.origin, gymId);
      case "review-settings": return reviewSettings(gymId, gym.name, request.nextUrl.origin);
      case "review-save": {
        const settings = z.object({
          name: shortText,
          mapsUrl: z.string().trim().max(2048).refine(isGoogleMapsUrl, "Pegá un enlace HTTPS de Google Maps o del Perfil de Negocio."),
          background: z.string().max(maxReviewBackgroundBase64).nullable().optional(),
        }).parse(input);
        await saveReview(gymId, settings);
        return reviewSettings(gymId, gym.name, request.nextUrl.origin);
      }
      case "member": return saveMember(memberProfile.parse(input), gymId);
      case "exercise": return saveExercise(exerciseInput.parse(input), gymId);
      case "routine": return saveRoutine(routineInput.parse(input), gymId);
      case "desk": return desk(gymId);
      case "enroll-open": return newTicket(gymId, z.object({ ticketId }).parse(input).ticketId);
      case "enroll-pin": return reservePin(gymId, z.object({ ticketId }).parse(input).ticketId);
      case "enroll-close": {
        const { ticketId: enrollmentId, ...profile } = z.object({
          ticketId, name: shortText, age: z.number().int().min(1).max(125), service: shortText, pin: qrPin, payment: enrollmentPayment,
          existingMemberId: id.optional(),
        }).refine((entry) => !entry.existingMemberId || entry.payment.source === "existing").parse(input);
        return closeTicket(gymId, enrollmentId, profile);
      }
      case "prototypes": return prototypes(gymId);
      case "prototype-save": {
        const { name, url } = z.object({ name: shortText, url: z.string().max(2048).url().refine((value) => value.startsWith("https://")) }).parse(input);
        return savePrototype(gymId, name, url);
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
        const { userId, days, operationId } = z.object({
          userId: id, days: daysInput, operationId: z.string().uuid(),
        }).parse(input);
        return renew(userId, days, operationId, undefined, gymId);
      }
    }
  }
  if (user.firebase.sign_in_provider !== "custom" || user.member !== true || (user.qr !== true && user.homeAccess !== true)) {
    throw new RequestError(403, "Acceso exclusivo de socios.");
  }
  const gymId = user.gymId === undefined ? defaultGymId : gymIdInput.parse(user.gymId);
  switch (action) {
    case "home": return home(user.uid, gymId);
    case "home-access-code": return issueHomeCode(user.uid, gymId);
    case "start": return startWorkout(user.uid, z.object({ routineId: id }).parse(input).routineId, gymId);
    case "progress": {
      const { exerciseId, variantId, workoutId } = exerciseIds.parse(input);
      await member(user.uid, gymId);
      return getProgress(user.uid, exerciseId, variantId, workoutId, gymId);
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
      const issue = error.issues.find((item) => item.path[0] === "mapsUrl" && item.code === "custom");
      return NextResponse.json({ message: issue?.message ?? "Revisá los campos del formulario e intentá de nuevo." }, { status: 400 });
    }
    if (action === "staff-save" || action === "staff-key") {
      const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
      console.error("Error de gestión de claves", code ?? "unknown");
    } else console.error("Error de GYMPRO", error);
    return NextResponse.json({ message: "Hubo un problema de conexión. Volvé a intentar." }, { status: 500 });
  }
}
