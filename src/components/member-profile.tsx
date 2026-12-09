"use client";

import { Eye, EyeOff, UserRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api as request, errorMessage } from "@/lib/api";
import { gymDate } from "@/lib/rules";
import { DashboardDialog } from "./dashboard-fields";
import { Loading, Notice } from "./shared";

type MemberAccount = { name: string; dateOfBirth: string | null; homeCode: string; pin: string | null };

export function MemberProfile({ api = request }: { api?: typeof request }) {
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<MemberAccount>();
  const [name, setName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError("");
    api<MemberAccount>("member-account").then((result) => {
      if (!active) return;
      setAccount(result);
      setName(result.name);
      setDateOfBirth(result.dateOfBirth ?? "");
      setPin(result.pin ?? "");
    }).catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api, open]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<MemberAccount>("member-account-save", { name, pin, dateOfBirth });
      setAccount(result);
      setName(result.name);
      setDateOfBirth(result.dateOfBirth ?? "");
      setPin(result.pin ?? "");
      setOpen(false);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className="member-account-trigger" type="button" aria-label="Abrir cuenta del socio" title="Cuenta del socio"
      onClick={() => setOpen(true)}><UserRound size={19} aria-hidden /></button>
    {open && <DashboardDialog title="Cuenta del socio" close={() => setOpen(false)}>
      {!account && !error && <Loading label="Cargando cuenta…" />}
      {error && <Notice>{error}</Notice>}
      {account && <form className="editor" onSubmit={(event) => void save(event)}>
        <label>Nombre de usuario<input value={name} onChange={(event) => setName(event.target.value)}
          maxLength={100} autoComplete="name" required /></label>
        <label>Fecha de nacimiento (opcional)<input type="date" max={gymDate()}
          value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} /></label>
        <label>Código personal · no editable<input value={account.homeCode} readOnly /></label>
        <div className="member-pin-field">
          <label htmlFor="member-account-pin">PIN · 4 a 12 números</label>
          <div className="member-pin-input">
            <input id="member-account-pin" type={showPin ? "text" : "password"} inputMode="numeric" pattern="[0-9]{4,12}"
              minLength={4} maxLength={12} autoComplete="off" value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 12))} required />
            <button className="password-toggle" type="button" aria-label={showPin ? "Ocultar PIN" : "Mostrar PIN"}
              aria-pressed={showPin} onClick={() => setShowPin((visible) => !visible)}>
              {showPin ? <EyeOff size={19} aria-hidden /> : <Eye size={19} aria-hidden />}
            </button>
          </div>
          {!account.pin && <p className="muted">Elegí un PIN para habilitar el acceso desde casa.</p>}
        </div>
        <button className="button button-primary" type="submit" disabled={busy || !account}>
          {busy ? "Guardando…" : "Guardar cuenta"}
        </button>
      </form>}
    </DashboardDialog>}
  </>;
}
