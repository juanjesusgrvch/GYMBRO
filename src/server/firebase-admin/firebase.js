import { applicationDefault, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { RequestError } from "../errors";

function app() {
  if (getApps().length) return getApp();
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST;
  if (emulator && !projectId) throw new Error("Falta FIREBASE_PROJECT_ID para el emulador");
  if (!projectId) return initializeApp();
  return initializeApp({ projectId, ...(emulator ? {} : { credential: applicationDefault() }) });
}

export const auth = () => getAuth(app());
export { auth as adminAuth };
export const db = () => getFirestore(app());

export function storageBucket() {
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST;
  if (emulator && !process.env.FIREBASE_STORAGE_EMULATOR_HOST && !process.env.STORAGE_EMULATOR_HOST) {
    process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
  }
  const projectId = app().options.projectId;
  const bucket = process.env.FIREBASE_STORAGE_BUCKET || (emulator ? `${projectId}.appspot.com`
    : process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || (projectId === "gympro-ce7eb" ? "gympro-ce7eb.firebasestorage.app" : undefined));
  if (!bucket) throw new RequestError(503, "El almacenamiento de imágenes todavía no está configurado.");
  return getStorage(app()).bucket(bucket);
}
