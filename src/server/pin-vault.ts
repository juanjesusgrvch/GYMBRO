import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { RequestError } from "./errors";

function key() {
  const configured = Buffer.from(process.env.GYMPRO_PIN_VIEW_KEY ?? "", "base64");
  if (configured.length === 32) return configured;
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST) {
    return createHmac("sha256", process.env.PIN_PEPPER ?? "emulator").update("gympro-pin-view").digest();
  }
  throw new RequestError(503, "Falta configurar la clave de consulta de PIN del servidor.");
}

export function sealPin(pin: string, gymId: string, uid: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(`${gymId}:${uid}`));
  const body = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function revealPin(value: string, gymId: string, uid: string) {
  const body = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), body.subarray(0, 12));
  cipher.setAAD(Buffer.from(`${gymId}:${uid}`));
  cipher.setAuthTag(body.subarray(12, 28));
  return Buffer.concat([cipher.update(body.subarray(28)), cipher.final()]).toString("utf8");
}
