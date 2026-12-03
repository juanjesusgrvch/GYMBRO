import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { grantExistingDevAccess, setupDevAccess } from "../src/server/gyms";
import { RequestError } from "../src/server/errors";

const accessFile = "secrets/gympro-dev.local.json";
type Access = { email: string; password: string };

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

function credentials(value: unknown): Access {
  if (typeof value !== "object" || value === null || !("email" in value) || !("password" in value)
    || typeof value.email !== "string" || typeof value.password !== "string") {
    throw new Error("El archivo local de acceso no contiene credenciales de Desarrollo.");
  }
  return { email: value.email, password: value.password };
}

async function localDeveloper() {
  const saved = await readJson(accessFile);
  if (saved) return credentials(saved);
  const account = {
    email: `desarrollo-local-${randomBytes(5).toString("hex")}@gympro.test`,
    password: "Gp9!" + randomBytes(24).toString("base64url"),
  };
  await mkdir("secrets", { recursive: true });
  await writeFile(accessFile, JSON.stringify(account, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  return account;
}

async function main() {
  const setupOnly = process.argv.includes("--dev-access");
  const rotate = process.argv.includes("--rotate");
  const existing = process.argv.indexOf("--existing");
  if (existing >= 0) {
    const uid = process.argv[existing + 1]?.trim();
    const email = process.argv[existing + 2]?.trim().toLowerCase();
    if (!setupOnly || rotate || !uid || uid.length > 128 || !email) {
      throw new Error("Usá npm run staff:dev -- --existing UID CORREO.");
    }
    if (!process.env.FIREBASE_PROJECT_ID ||
      (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== process.env.FIREBASE_PROJECT_ID)) {
      throw new Error("Revisá que el proyecto de Firebase Admin coincida con el de la app.");
    }
    await grantExistingDevAccess(uid, email);
    console.log("Acceso de Desarrollo habilitado para la cuenta existente.");
    return;
  }
  if (setupOnly || rotate) {
    const email = process.env.DEV_EMAIL?.trim().toLowerCase();
    const password = process.env.DEV_PASSWORD;
    if (!email || !password || password.length < 12 || password.length > 128) {
      throw new Error("Configurá DEV_EMAIL y una DEV_PASSWORD de 12 a 128 caracteres.");
    }
    await setupDevAccess(email, password, rotate);
    console.log(rotate ? "Clave de Desarrollo actualizada." : "Acceso de Desarrollo habilitado.");
    return;
  }

  const loopback = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/;
  if (!process.env.FIREBASE_PROJECT_ID?.startsWith("demo-")
    || !loopback.test(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "")
    || !loopback.test(process.env.FIRESTORE_EMULATOR_HOST ?? "")) {
    throw new Error("El acceso local requiere emuladores de Auth y Firestore. En producción, usá npm run staff:dev.");
  }
  const { email, password } = await localDeveloper();
  await setupDevAccess(email, password);
  console.log("Acceso local de Desarrollo listo en " + accessFile + ".");
}

main().catch((error) => {
  if (error instanceof RequestError) console.error(error.message);
  else console.error("No se pudo configurar el acceso.", error instanceof Error && "code" in error ? error.code : error instanceof Error ? error.message : "Revisá el entorno de Firebase.");
  process.exitCode = 1;
});
