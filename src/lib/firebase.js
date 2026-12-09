import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";

/** @type {Map<string, import("firebase/auth").Auth>} */
const authInstances = new Map();
/** @type {Map<string, import("firebase/firestore").Firestore>} */
const firestoreInstances = new Map();
/** @type {Map<string, import("firebase/storage").FirebaseStorage>} */
const storageInstances = new Map();
const connectedFirestoreEmulators = new WeakSet();
const connectedStorageEmulators = new WeakSet();

/** @param {"default" | "gym"} mode */
export function app(mode = "default") {
  const name = mode === "gym" ? "gympro-ingreso" : "[DEFAULT]";
  return getApps().find((existing) => existing.name === name) ?? initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
  }, name);
}

/** @param {"default" | "gym"} mode */
export function auth(mode = "default") {
  const existing = authInstances.get(mode);
  if (existing) return existing;

  const instance = getAuth(app(mode));
  if (process.env.NODE_ENV === "development" && !instance.emulatorConfig) {
    connectAuthEmulator(instance,
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL || "http://127.0.0.1:9099",
      { disableWarnings: true });
  }
  authInstances.set(mode, instance);
  return instance;
}

/** @param {"default" | "gym"} mode */
export function firestore(mode = "default") {
  const existing = firestoreInstances.get(mode);
  if (existing) return existing;

  const instance = getFirestore(app(mode));
  if (process.env.NODE_ENV === "development" && !connectedFirestoreEmulators.has(instance)) {
    connectFirestoreEmulator(instance, "127.0.0.1", 8080);
    connectedFirestoreEmulators.add(instance);
  }
  firestoreInstances.set(mode, instance);
  return instance;
}

/** @param {"default" | "gym"} mode */
export function storage(mode = "default") {
  const existing = storageInstances.get(mode);
  if (existing) return existing;

  const instance = getStorage(app(mode));
  if (process.env.NODE_ENV === "development" && !connectedStorageEmulators.has(instance)) {
    connectStorageEmulator(instance, "127.0.0.1", 9199);
    connectedStorageEmulators.add(instance);
  }
  storageInstances.set(mode, instance);
  return instance;
}
