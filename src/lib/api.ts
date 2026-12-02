import { clientAuth } from "./firebase-client";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(action: string, body: object = {}, gymId?: string): Promise<T> {
  const headers: HeadersInit = { "Content-Type": "application/json" };
  if (gymId) headers["X-Gym-Id"] = gymId;
  const user = clientAuth().currentUser;
  if (!user) throw new ApiError(401, "Iniciá sesión para continuar.");
  headers.Authorization = `Bearer ${await user.getIdToken()}`;
  let response: Response;
  try {
    response = await fetch(`/api/${action}`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch {
    throw new Error("No pudimos conectar. Revisá tu conexión y volvé a intentar.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    if (response.status === 401 && clientAuth().currentUser === user) {
      await clientAuth().signOut().catch(() => {});
    }
    throw new ApiError(response.status, data?.message ?? "No pudimos completar la operación.");
  }
  return data as T;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Ocurrió un error. Volvé a intentar.";
}
