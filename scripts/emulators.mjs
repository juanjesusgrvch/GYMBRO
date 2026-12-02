import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const firebase = require.resolve("firebase-tools/lib/bin/firebase");
const localTools = resolve(".local-tools");
const data = join(localTools, "gympro-emulator-data");
const args = process.argv.slice(2);
const env = { ...process.env };
if (existsSync(localTools)) {
  const javaBinary = process.platform === "win32" ? "java.exe" : "java";
  const cachedJdk = readdirSync(localTools, { withFileTypes: true }).find((entry) =>
    entry.isDirectory() && entry.name.startsWith("jdk-") && existsSync(join(localTools, entry.name, "bin", javaBinary)));
  if (!env.JAVA_HOME && cachedJdk) {
    env.JAVA_HOME = join(localTools, cachedJdk.name);
    const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
    env[pathKey] = join(env.JAVA_HOME, "bin") + delimiter + (env[pathKey] ?? "");
  }
  if (existsSync(join(localTools, "emulators"))) env.FIREBASE_EMULATORS_PATH ??= join(localTools, "emulators");
  env.XDG_CONFIG_HOME ??= join(localTools, "firebase-cli-config");
}
const hasOption = (name) => args.some((arg) => arg === name || arg.startsWith(name + "="));
const restore = !hasOption("--import") && existsSync(join(data, "firebase-export-metadata.json")) ? ["--import", data] : [];
const saveOnExit = hasOption("--export-on-exit") ? [] : ["--export-on-exit", data];
const command = args[0] === "--save"
  ? ["emulators:export", data, "--project", "demo-gympro", "--force"]
  : ["emulators:start", "--project", "demo-gympro", "--only", "auth,firestore,storage", ...restore, ...saveOnExit, ...args];
const result = spawnSync(process.execPath, [firebase, ...command], { stdio: "inherit", env });

if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
