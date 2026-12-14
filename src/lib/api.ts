import { clientAuth } from "./firebase-client";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function openWorkoutLiveStream(uid: string, onData: (data: unknown) => void, onError: (error: unknown) => void) {
  const user = clientAuth("default").currentUser;
  if (!user) throw new ApiError(401, "IniciÃ¡ sesiÃ³n para continuar.");
  const controller = new AbortController();
  const response = await fetch(`/api/workout-live-stream?uid=${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` }, signal: controller.signal,
  });
  if (!response.ok || !response.body) throw new ApiError(response.status, "No pudimos conectar el entrenamiento en vivo.");
  void (async () => {
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) {
          const line = event.split("\n").find((item) => item.startsWith("data: "));
          if (line) onData(JSON.parse(line.slice(6)));
        }
      }
    } catch (error) { if (!controller.signal.aborted) onError(error); }
  })();
  return () => controller.abort();
}

export async function api<T>(action: string, body: object = {}, gymId?: string): Promise<T> {
  return authenticatedRequest<T>("default", action, body, gymId);
}

export async function gymApi<T>(action: string, body: object = {}, gymId?: string): Promise<T> {
  return authenticatedRequest<T>("gym", action, body, gymId);
}

export async function uploadGymLogo(gymId: string, file: File): Promise<{ id: string; name: string; logoUrl?: string | null }> {
  const user = clientAuth("default").currentUser;
  if (!user) throw new ApiError(401, "Iniciá sesión para continuar.");
  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/gym-logo-upload", { method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "X-Gym-Id": gymId }, body: form });
  const data = await response.json().catch(() => undefined);
  if (!response.ok || data === undefined) throw new ApiError(response.status, data?.message ?? "No pudimos cargar el logo.");
  return data as { id: string; name: string; logoUrl?: string | null };
}

export async function deleteGymLogo(gymId: string): Promise<{ id: string; name: string; logoUrl?: string | null }> {
  return authenticatedRequest<{ id: string; name: string; logoUrl?: string | null }>("default", "gym-logo-delete", {}, gymId);
}

export async function uploadMemberPhoto(file: File): Promise<{ photoUrl: string | null }> {
  const user = clientAuth("default").currentUser;
  if (!user) throw new ApiError(401, "Iniciá sesión para continuar.");
  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/member-account-photo", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` }, body: form });
  const data = await response.json().catch(() => undefined);
  if (!response.ok || data === undefined) throw new ApiError(response.status, data?.message ?? "No pudimos cargar la foto.");
  return data as { photoUrl: string | null };
}

async function authenticatedRequest<T>(mode: "default" | "gym", action: string, body: object, gymId?: string): Promise<T> {
  const headers: HeadersInit = { "Content-Type": "application/json" };
  if (gymId) headers["X-Gym-Id"] = gymId;
  const auth = clientAuth(mode);
  const user = auth.currentUser;
  if (!user) throw new ApiError(401, "Iniciá sesión para continuar.");
  headers.Authorization = `Bearer ${await user.getIdToken()}`;
  let response: Response;
  try {
    response = await fetch(`/api/${action}`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch {
    throw new Error("No pudimos conectar. Revisá tu conexión y volvé a intentar.");
  }
  const data = await response.json().catch(() => undefined);
  if (!response.ok || data === undefined) {
    if (response.status === 401 && auth.currentUser === user) {
      await auth.signOut().catch(() => {});
    }
    throw new ApiError(response.status, data?.message ?? "No pudimos completar la operación.");
  }
  return data as T;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Ocurrió un error. Volvé a intentar.";
}
