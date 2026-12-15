import type { Timestamp } from "firebase-admin/firestore";
import type { RoutineIcon, RoutineLevel, TrainingBlock } from "./routine-options";
import type { GymLinks } from "./gym-links";

export type DateOnly = `${number}-${number}-${number}`;
export type RenewalDays = 1 | 7 | 30;

export type UserRole = "developer" | "admin" | "instructor" | "client";
export interface TrainingPreferences { level: RoutineLevel; blocks: TrainingBlock[] }

export interface UserIdentity {
  id: string;
  role: UserRole;
  gymId: string;
}

export interface User extends UserIdentity {
  personId: string;
  loginId: string;
  homeCode?: string;
  name: string;
  photoUrl?: string | null;
  photoPath?: string | null;
  gender: string | null;
  age?: number;
  dateOfBirth?: DateOnly | null;
  birthYear?: number;
  currentWeight: number | null;
  service?: string;
  promotion?: string | null;
  paymentExpiryDate: DateOnly | null;
  trainingPreferences?: TrainingPreferences;
  banned?: boolean;
}

export interface ExerciseVariant {
  variantId: string;
  variantName: string;
  implement?: string;
  technique?: string;
  mediaType?: "gif" | "image";
  mediaReferenceId?: string;
  iconUrl?: string | null;
  videoUrl?: string | null;
  primaryMuscle?: string;
  secondaryMuscles?: string[];
  categories?: string[];
  previewUrl?: string | null;
  mediaKind?: "gif" | "image";
}

export interface Exercise {
  id: string;
  mediaReferenceId?: string;
  name: string;
  muscleGroup: string;
  variants: string[];
  iconUrl?: string | null;
  createdBy: string;
  authorRole: Exclude<UserRole, "client">;
  createdAt: Timestamp;
}

export interface CatalogExercise {
  id: string;
  scope?: "gym" | "global";
  mediaReferenceId?: string;
  name: string;
  muscleGroup: string;
  techniqueRecommendation: string;
  iconUrl?: string | null;
  videoUrl?: string | null;
  variants: ExerciseVariant[];
  createdBy?: string;
  secondaryMuscles?: string[];
  categories?: string[];
  updatedAt?: number;
  version?: number;
}

export interface ExerciseMediaReference {
  id: string;
  name: string;
  muscleGroup: string;
  iconUrl?: string | null;
  mediaType?: "gif" | "image";
  categories: string[];
  variants: ExerciseVariant[];
}

export interface RoutineExercise {
  slotId?: string;
  baseExerciseId: string;
  defaultVariantId: string;
  nameSnapshot: string;
  targetSets: number;
  restSeconds?: number;
  setGoal?: string;
  exerciseSnapshot?: CatalogExercise;
}

export interface Routine {
  id: string;
  userId: string;
  createdBy?: string;
  editableBy?: string;
  routineName: string;
  icon?: RoutineIcon;
  exercises: RoutineExercise[];
}

export interface RoutineExerciseInput {
  baseExerciseId: string;
  defaultVariantId?: string;
  combination?: { variantName: string; implement: string };
  targetSets: number;
  restSeconds?: number;
  setGoal?: string;
}

export interface RoutineSuggestion {
  id: string;
  title: string;
  level: RoutineLevel;
  icon: RoutineIcon;
  exercises: (RoutineExerciseInput & { exerciseName: string; combination: NonNullable<RoutineExerciseInput["combination"]> })[];
}

export interface RoutinePreference { exerciseId: string; variantId: string }
export interface ExerciseFavorite { exerciseId: string; variantId: string }

export interface MachineExerciseItem { exerciseId: string; variantId: string }
export interface GymMachine {
  id: string;
  name: string;
  items: MachineExerciseItem[];
  exerciseIds: string[];
  createdAt?: string;
  updatedAt?: string;
  url?: string;
}

export interface AttendanceLog<DateValue = string> {
  id: string;
  userId: string;
  date: DateValue;
}

export interface WorkoutSet {
  reps: number;
  weight: number;
  unit?: "min" | "s" | "m" | "pasos";
}

export interface WorkoutExercise {
  slotId?: string;
  exerciseId: string;
  variantId: string;
  variantNameSnapshot: string;
  sets: WorkoutSet[];
}

export interface RecordedSet extends WorkoutSet {
  slotId?: string;
  exerciseId: string;
  variantId: string;
}

export interface WorkoutLog<DateValue = string> {
  id: string;
  userId: string;
  routineId: string;
  date: DateValue;
  exercises: WorkoutExercise[];
  series: RecordedSet[];
  finished: boolean;
  revision?: number;
  updatedAt?: DateValue;
}

export interface WorkoutRecordRow {
  id: string;
  routineName: string;
  date: string;
  sets: (RecordedSet | IncompleteRecordedSet)[];
}

export interface IncompleteRecordedSet {
  exerciseId: string;
  variantId: string;
  slotId?: string;
  incomplete: true;
}

export interface WorkoutHistoryPage {
  rows: WorkoutRecordRow[];
  page: number;
  pageCount: number;
  total: number;
  latest: WorkoutSet | null;
  best: WorkoutSet | null;
}

export interface VariantProgress {
  last: WorkoutSet | null;
  record: WorkoutSet | null;
  history?: { date: string | null; sets: WorkoutSet[] }[];
}

export interface HomeData {
  gym: Gym;
  links: GymLinks;
  user: Pick<User, "name" | "age" | "currentWeight" | "paymentExpiryDate" | "trainingPreferences"> & { photoUrl?: string | null };
  today: DateOnly;
  membershipStatus: "active" | "expiring" | "expired" | "unregistered";
  attendanceToday: boolean;
  routines: Routine[];
  exercises: CatalogExercise[];
}

export interface TrainingData {
  routine: Routine;
  exercises: CatalogExercise[];
  workout: WorkoutLog;
  live?: { alreadyActive: boolean; ownerUid: string; ownerRole: string; canEdit: boolean };
}

export interface Gym {
  id: string;
  name: string;
  logoUrl?: string | null;
}

export type PrototypeKind = "nfc" | "qr";

export interface HostedPrototype {
  id: string;
  name: string;
  kind: PrototypeKind | null;
  publicUrl: string;
  legacyMapsUrl?: string;
  customUrl?: string;
}

export interface PrototypeInventoryData {
  items: HostedPrototype[];
  mapsUrl: string | null;
}

export interface StaffAccount {
  id: string;
  email: string;
  role: "admin" | "instructor";
}

export interface EnrollmentPayment {
  source: "new" | "prepaid";
  amountCents: number;
  plan: TrainingPlan;
  paidOn?: DateOnly;
}

export interface EnrollmentDraft {
  name: string;
  dateOfBirth?: string;
  birthYear?: string;
  gender: string;
  pin: string;
  source: EnrollmentPayment["source"];
  planId: string;
  amount: string;
  paidOn: string;
}

export interface DeskData {
  tickets: { id: string; createdAt: string; name?: string }[];
  signInCount: number;
  recentSignIns: { name: string; sequence: number }[];
}

export interface AdminData {
  users: { id: string; name: string }[];
  exercises: CatalogExercise[];
  routines: Routine[];
  today: DateOnly;
  checkInUrl?: string;
  gym: Gym;
  visits: { day: number; month: number };
}

export interface TrainingPlan {
  id: string;
  name: string;
  days: number;
  priceCents: number | null;
}

export interface CollectionEntry {
  id: string;
  userId: string;
  date: string | null;
  plan: string | null;
  amountCents: number | null;
  paymentExpiryDate: DateOnly | null;
  prepaid: boolean;
}

export interface ReceptionDay {
  date: DateOnly;
  receivedTotalCents: number;
  visits: { id: string; userId: string; name: string; date: string }[];
  payments: (CollectionEntry & { name: string })[];
}

export interface RenewalMember {
  id: string;
  name: string;
  paymentExpiryDate: DateOnly | null;
  lastPayment: CollectionEntry | null;
}

export interface MemberFilters {
  status?: "active" | "expired" | "expiring";
  gender?: "M" | "F" | "X";
  planId?: string;
}

export interface MemberRosterQuery extends MemberFilters {
  page: number;
  name?: string;
  pin?: string;
}

export type MemberRosterRow = Pick<User, "id" | "name" | "paymentExpiryDate"> & { photoUrl?: string | null };

export interface MemberRosterPage {
  rows: MemberRosterRow[];
  total: number;
  page: number;
  pageCount: number;
}

export interface MemberDetail {
  member: Pick<User, "id" | "name" | "paymentExpiryDate"> & Partial<Pick<User, "age" | "dateOfBirth" | "birthYear" | "gender" | "homeCode" | "photoUrl" | "banned">>;
  routines: Routine[];
  canRevealPin: boolean;
  history?: { visits: string[]; payments: CollectionEntry[]; next: number | null };
}

export interface GymMetrics {
  total: number;
  ages: { from: number; to: number | null; m: number; f: number }[];
}

export interface NegativeReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface NegativeReviewPage {
  rows: NegativeReview[];
  nextCursor: string | null;
}
