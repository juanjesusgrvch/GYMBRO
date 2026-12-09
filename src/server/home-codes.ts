import { randomInt } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { db } from "./firebase";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const pattern = /^[A-HJ-NP-Z2-9]{8}$/;

export class HomeCodeCollisionError extends Error {}

export function validHomeCode(value: string) {
  return pattern.test(value);
}

export function generateHomeCode() {
  return Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

export async function reserveHomeCode(tx: Transaction, code: string, uid: string, gymId: string) {
  const reservation = db().collection("memberHomeCodes").doc(code);
  const existing = await tx.get(reservation);
  const duplicateProfiles = await tx.get(db().collectionGroup("users").where("homeCode", "==", code).limit(1));
  if (existing.exists || !duplicateProfiles.empty) throw new HomeCodeCollisionError("El código personal ya está en uso.");
  tx.create(reservation, { uid, gymId });
}
