export const defaultGymId = "principal";
export const homeCodePattern = /^[A-Za-z0-9_-]{22}$/;
export const qrKeyPattern = /^[A-Za-z0-9_-]{43}$/;
export const gymIdPattern = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const attendanceChannel = "gympro:attendance";
export function newTicketId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type StaffRole = "dev" | "admin" | "instructor";

export function staffRole(claims: Record<string, unknown>): StaffRole | null {
  const { role } = claims;
  if (role === "developer") return "dev";
  if (role === "dev" || role === "admin" || role === "instructor") return role;
  return role === undefined && claims.admin === true ? "admin" : null;
}

export function canEditExercise(role: StaffRole, uid: string, createdBy: string) {
  return role === "dev" || uid === createdBy;
}
