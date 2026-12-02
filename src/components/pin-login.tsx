"use client";

import { useRef, useState, type FormEvent } from "react";
import { newTicketId } from "@/lib/access";
import { StaffEntry } from "./staff-entry";

async function request<T>(action: string, body: object) {
  let response: Response;
  try {
    response = await fetch(`/api/${action}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Revisá tu conexión y volvé a intentar.");
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.message ?? "No pudimos completar la operación. Volvé a intentar.");
  return result as T;
}

export function PinLogin({ gymId, qrKey }: { gymId?: string; qrKey?: string }) {
  const atGym = Boolean(gymId && qrKey);
  const [busy, setBusy] = useState<"login" | "enroll" | null>(null);
  const [error, setError] = useState("");
  const [ticket, setTicket] = useState<"pending" | "completed">();
  const locked = useRef(false);
  const savedTicket = useRef<string>(undefined);
  const ticketKey = `gympro:enroll:${gymId}`;

  async function perform(action: "login" | "enroll", work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(action);
    setError("");
    try {
      await work();
    } catch (reason) {
      const text = reason instanceof Error ? reason.message : "";
      setError(text && !text.startsWith("Firebase:") ? text : "No pudimos completar el acceso. Volvé a intentar.");
    } finally {
      setBusy(null);
      locked.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const pin = String(fields.get("pin") ?? "");
    const code = String(fields.get("code") ?? "").trim();
    void perform("login", async () => {
      const [{ token }, { signInWithCustomToken }, { clientAuth }] = await Promise.all([
        request<{ token: string }>(atGym ? "pin-login" : "home-login", atGym ? { gymId, qrKey, pin } : { code, pin }),
        import("firebase/auth"),
        import("@/lib/firebase-client"),
      ]);
      await signInWithCustomToken(clientAuth(), token);
      if (atGym) {
        try { sessionStorage.removeItem(ticketKey); } catch { /* Storage can be disabled. */ }
      }
      window.location.replace("/");
    });
  }

  function enroll() {
    void perform("enroll", async () => {
      let id = savedTicket.current;
      if (!id) {
        try { id = sessionStorage.getItem(ticketKey) ?? undefined; } catch { /* Storage can be disabled. */ }
        if (!id) id = newTicketId();
        savedTicket.current = id;
        try { sessionStorage.setItem(ticketKey, id); } catch { /* The current view can still retry. */ }
      }
      const result = await request<{ status: "pending" | "completed" }>("enroll-request", { gymId, qrKey, ticketId: id });
      setTicket(result.status);
    });
  }

  return <main className="pin-login">
    <a className="brand" href="/" aria-label="GYMPRO, inicio">GYM<span className="brand-accent">PRO</span></a>
    <section className="pin-login-content" aria-labelledby="pin-title">
      <h1 id="pin-title">{atGym ? "Entrá a tu gimnasio" : "Entrá desde casa"}</h1>
      <p className="muted">{atGym ? "Ingresá tu PIN para marcar tu asistencia." : "Usá el código personal de tu perfil y tu PIN para consultar tu perfil y registrar tu rutina."}</p>
      <form onSubmit={submit} className="pin-form" method="post">
          {!atGym && <label>Código personal<input name="code" type="password" autoComplete="off"
            autoCapitalize="none" spellCheck={false} maxLength={22} required /></label>}
          <label htmlFor="gym-pin">Tu PIN de 4 dígitos</label>
          <input id="gym-pin" name="pin" type="password" inputMode="numeric" autoComplete="current-password"
            pattern="[0-9]{4}" minLength={4} maxLength={4} required />
          <button className="button button-primary pin-submit" disabled={!!busy}
            type="submit">{busy === "login" ? "Ingresando…" : "Ingresar"}</button>
      </form>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {atGym && <button className="button button-quiet pin-enroll" type="button"
        disabled={!!busy} onClick={enroll}>
        {busy === "enroll" ? "Enviando solicitud…" : "No tengo PIN · Solicitar inscripción"}
      </button>}
      {ticket && <p className="notice notice-success" role="status">{ticket === "completed"
        ? "Tu inscripción está lista. Pedí tu PIN en recepción."
        : <>Solicitud enviada. Acercate a recepción y decí la referencia <strong>{savedTicket.current?.slice(-6).toUpperCase()}</strong>.</>}</p>}
    </section>
    <footer className="pin-footer"><StaffEntry /></footer>
  </main>;
}
