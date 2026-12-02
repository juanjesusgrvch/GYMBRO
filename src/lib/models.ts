export type DateOnly = `${number}-${number}-${number}`;
export type RenewalDays = 1 | 7 | 30;

export interface User {
  id: string;
  loginId: string;
  name: string;
  gender: string | null;
  age: number;
  currentWeight: number | null;
  service?: string;
  promotion?: string | null;
  paymentExpiryDate: DateOnly | null;
}

export interface ExerciseVariant {
  variantId: string;
  variantName: string;
}

export interface Exercise {
  id: string;
  name: string;
  muscleGroup: string;
  techniqueRecommendation: string;
  variants: ExerciseVariant[];
}

export interface RoutineExercise {
  baseExerciseId: string;
  defaultVariantId: string;
  nameSnapshot: string;
  targetSets: number;
}

export interface Routine {
  id: string;
  userId: string;
  routineName: string;
  exercises: RoutineExercise[];
}

export interface AttendanceLog<DateValue = string> {
  id: string;
  userId: string;
  date: DateValue;
}

export interface WorkoutSet {
  reps: number;
  weight: number;
}

export interface WorkoutExercise {
  exerciseId: string;
  variantId: string;
  variantNameSnapshot: string;
  sets: WorkoutSet[];
}

export interface RecordedSet extends WorkoutSet {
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
}

export interface VariantProgress {
  last: WorkoutSet | null;
  record: WorkoutSet | null;
}

export interface HomeData {
  user: Pick<User, "name" | "age" | "currentWeight" | "paymentExpiryDate">;
  today: DateOnly;
  membershipStatus: "active" | "expiring" | "expired" | "unregistered";
  attendanceToday: boolean;
  routines: Routine[];
}

export interface TrainingData {
  routine: Routine;
  exercises: Exercise[];
  workout: WorkoutLog;
}

export interface Gym {
  id: string;
  name: string;
}

export interface HostedPrototype {
  id: string;
  name: string;
  url: string;
}

export interface StaffAccount {
  id: string;
  email: string;
  role: "admin" | "instructor";
}

export type EnrollmentPayment =
  | { source: "new"; days: RenewalDays; amountCents: number }
  | { source: "existing"; expiryDate: DateOnly };

export interface DeskData {
  tickets: { id: string; createdAt: string }[];
  signInCount: number;
  recentSignIns: { name: string; sequence: number }[];
}

export interface AdminData {
  users: User[];
  exercises: Exercise[];
  routines: Routine[];
  today: DateOnly;
  checkInUrl: string;
  gym: Gym;
  visits: { day: number; month: number };
}
