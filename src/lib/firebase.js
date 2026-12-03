import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";

/** @type {Map<string, import("firebase/auth").Auth>} */
const authInstances = new Map();

/** @param {"default" | "gym"} mode */
export function auth(mode = "default") {
  const existing = authInstances.get(mode);
  if (existing) return existing;

  const name = mode === "gym" ? "gympro-ingreso" : "[DEFAULT]";
  const app = getApps().find((existing) => existing.name === name) ?? initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
  }, name);

  const instance = getAuth(app);
  const emulator = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL;
  if (emulator && !instance.emulatorConfig) {
    connectAuthEmulator(instance, emulator, { disableWarnings: true });
  }
  authInstances.set(mode, instance);
  return instance;
}
