"use client";

import { Dumbbell, Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { signInWithEmailAndPassword } from "firebase/auth";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { staffRole } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { auth } from "@/lib/firebase.js";
import { Brand, Loading, Notice } from "./shared";

export function Login() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const locked = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const data = new FormData(event.currentTarget);
    const login = String(data.get("username") ?? "");
    const password = String(data.get("password") ?? "");
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const { user } = await signInWithEmailAndPassword(auth(), login.trim(), password);
      if (!staffRole((await user.getIdTokenResult()).claims)) {
        await auth().signOut();
        throw new Error("Esta cuenta no tiene permisos de gestión.");
      }
    } catch (failure) {
      const message = errorMessage(failure);
      const code = typeof failure === "object" && failure && "code" in failure ? failure.code : null;
      if (code === "auth/network-request-failed" || code === "auth/timeout") {
        setError("No se pudo conectar con Firebase. En local, verificá que el emulador de Auth esté iniciado.");
      } else if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
        setError("Firebase no aceptó el acceso. Confirmá el proyecto, el correo, el proveedor Email/Password y la clave restablecida. (" + code + ")");
      } else if (code === "auth/too-many-requests") {
        setError("Firebase bloqueó temporalmente los intentos. Esperá unos minutos y volvé a probar. (" + code + ")");
      } else setError(message.startsWith("Firebase:") ? `Firebase rechazó el acceso. Revisá la configuración de Authentication. (${String(code ?? "error desconocido")})` : message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return <main className="login-layout">
    <section className="login-panel">
      <Brand />
      <div className="login-content">
        <h1>Acceso del equipo</h1>
        <form className="login-form" method="post" onSubmit={submit}>
          <label>Correo electrónico
            <span className="input-icon"><Mail size={18} aria-hidden />
              <input name="username" type="email" autoComplete="username" autoCapitalize="none"
                spellCheck={false} required />
            </span>
          </label>
          <div className="login-password-field">
            <label htmlFor="staff-password">Clave</label>
            <span className="input-icon"><KeyRound size={18} aria-hidden />
              <input id="staff-password" name="password" type={showPassword ? "text" : "password"}
                autoComplete="current-password" maxLength={128} required />
              <button className="password-toggle" type="button" aria-label={showPassword ? "Ocultar clave" : "Mostrar clave"}
                aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
                {showPassword ? <EyeOff size={19} aria-hidden /> : <Eye size={19} aria-hidden />}
              </button>
            </span>
          </div>
          {error && <Notice>{error}</Notice>}
          <button className="button button-primary login-submit" type="submit" disabled={busy}>
            {busy ? <Loading label="Ingresando…" /> : "Ingresar"}
          </button>
        </form>
      </div>
      <footer className="login-footer"><Link href="/">Acceso de socios</Link></footer>
    </section>
    <aside className="login-art" aria-hidden="true">
      <div className="art-grid" />
      <div className="art-rings"><Dumbbell strokeWidth={1.15} /></div>
    </aside>
  </main>;
}
