"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { attendanceChannel } from "@/lib/access";
import { gymApi } from "@/lib/api";
import { clientAuth } from "@/lib/firebase-client";
import { Loading } from "./shared";
import { StaffEntry } from "./staff-entry";
import { HaloField, HaloFieldContent, HaloFieldLabel } from "./ui/halo-field";
import { HaloInput } from "./ui/halo-input";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(atGym);
  const [success, setSuccess] = useState(false);
  const locked = useRef(false);

  useEffect(() => {
    if (!gymId || !qrKey) return;
    let current = true;
    async function check() {
      try {
        const auth = clientAuth("gym");
        await auth.authStateReady();
        if (auth.currentUser) {
          const { attendanceToday } = await gymApi<{ attendanceToday: boolean }>("qr-entry-status", { gymId, qrKey });
          if (current && attendanceToday) { window.location.replace("/?acceso=gimnasio"); return; }
        }
      } catch { /* The PIN form remains available when the previous access cannot be restored. */ }
      if (current) setChecking(false);
    }
    void check();
    return () => { current = false; };
  }, [gymId, qrKey]);

  useEffect(() => {
    if (!success) return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 800;
    const timer = window.setTimeout(() => window.location.replace("/?acceso=gimnasio"), delay);
    return () => window.clearTimeout(timer);
  }, [success]);

  async function perform(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (reason) {
      const text = reason instanceof Error ? reason.message : "";
      setError(text && !text.startsWith("Firebase:") ? text : "No pudimos completar el acceso. Volvé a intentar.");
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const pin = String(fields.get("pin") ?? "");
    const code = String(fields.get("code") ?? "").trim().toUpperCase();
    void perform(async () => {
      const [{ token }, { signInWithCustomToken }] = await Promise.all([
        request<{ token: string }>(atGym ? "pin-login" : "home-login", atGym ? { gymId, qrKey, pin } : { code, pin }),
        import("firebase/auth"),
      ]);
      await signInWithCustomToken(clientAuth(atGym ? "gym" : "default"), token);
      if (!atGym) { window.location.replace("/"); return; }
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(attendanceChannel);
        channel.postMessage(gymId);
        channel.close();
      }
      setSuccess(true);
    });
  }

  return <main className="pin-login">
    <a className="brand" href="/" aria-label="GYMPRO, inicio">GYM<span className="brand-accent">PRO</span></a>
    <section className={atGym ? "pin-login-content gym-entry-card" : "pin-login-content"} aria-labelledby="pin-title">
      <h1 id="pin-title">{atGym ? "Entrá a tu gimnasio" : "Entrá desde casa"}</h1>
      {checking ? <Loading label="Comprobando el ingreso…" /> : success ? <div className="check-success" role="status">
        <span><Check size={30} aria-hidden /></span><strong>Asistencia registrada</strong>
      </div> : <>
      <p className="muted">{atGym ? "Ingresá tu PIN para marcar tu asistencia." : "Ingresá tu código personal y tu PIN para consultar tu perfil y tu rutina."}</p>
      <form onSubmit={submit} className="pin-form" method="post">
          {!atGym && <HaloField className="login-halo-field"><HaloFieldLabel htmlFor="home-code">Código personal</HaloFieldLabel>
            <HaloFieldContent><HaloInput id="home-code" name="code" type="text" autoComplete="off"
              autoCapitalize="characters" spellCheck={false} pattern="[A-Za-z0-9]{8}" minLength={8} maxLength={8} required /></HaloFieldContent>
          </HaloField>}
          <HaloField className="login-halo-field"><HaloFieldLabel htmlFor="gym-pin">Tu PIN de 4 a 12 dígitos</HaloFieldLabel>
            <HaloFieldContent><HaloInput id="gym-pin" name="pin" type="password" inputMode="numeric" autoComplete="current-password"
              pattern="[0-9]{4,12}" minLength={4} maxLength={12} required /></HaloFieldContent>
          </HaloField>
          <button className="button button-primary pin-submit" disabled={!!busy}
            type="submit">{busy ? "Ingresando…" : "Ingresar"}</button>
      </form>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {atGym && <p className="muted">Si todavía no tenés PIN, acercate a Recepción para inscribirte.</p>}
      </>}
    </section>
    <footer className="pin-footer"><StaffEntry /></footer>
  </main>;
}
