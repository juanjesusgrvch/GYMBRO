import { createHmac } from "node:crypto";
import { db } from "./firebase";
import { RequestError } from "./errors";

export async function reserveStaffKey(email: string, password: string) {
  const emulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST);
  const secret = process.env.STAFF_KEY_PEPPER || (emulator ? process.env.PIN_PEPPER : undefined);
  if (!secret || (!emulator && Buffer.byteLength(secret, "utf8") < 32)) {
    throw new RequestError(503, "Configurá STAFF_KEY_PEPPER en el entorno del servidor.");
  }
  const fingerprint = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
  const owner = fingerprint("gympro-staff-owner:" + email.trim().toLowerCase());
  const ref = db().collection("staffKeyReservations").doc(fingerprint("gympro-staff-key:" + password));

  await db().runTransaction(async (tx) => {
    const reservation = await tx.get(ref);
    if (reservation.exists && reservation.get("owner") !== owner) {
      throw new RequestError(409, "Esa clave ya está reservada para otra cuenta. Generá una diferente.");
    }
    // Keep reservations on failed or uncertain Auth writes, so the same account can safely retry.
    if (!reservation.exists) tx.create(ref, { owner });
  });
}
