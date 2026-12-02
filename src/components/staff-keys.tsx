"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import type { StaffAccount } from "@/lib/models";
import { Loading, Notice } from "./shared";

const roleLabels = { admin: "Administrador", instructor: "Moderador / Instructor" } as const;

export function StaffKeys({ gymId, initiallyOpen = false }: { gymId: string; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [accounts, setAccounts] = useState<StaffAccount[]>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<StaffAccount>();
  const load = useCallback(async () => {
    try {
      setAccounts(await api<StaffAccount[]>("staff-accounts", {}, gymId));
      setError("");
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [gymId]);

  useEffect(() => { void load(); }, [load]);

  return <details open={open} onToggle={(event) => {
    setOpen(event.currentTarget.open);
    if (!event.currentTarget.open) setEditing(undefined);
  }}>
    <summary>Claves del equipo</summary>
    {open && <div className="editor">
      {error && <><Notice>{error}</Notice>
        <button type="button" className="button button-secondary" onClick={() => void load()}>Actualizar accesos</button></>}
      {accounts ? <>
        {accounts.length ? <ul className="roster-list">{accounts.map((account) => <li key={account.id}>
          <span>{account.email} · {roleLabels[account.role]}</span>
          <button className="button button-quiet" type="button" onClick={() => setEditing(account)}>Cambiar clave</button>
        </li>)}</ul> : <p className="muted">Todavía no hay accesos para este gimnasio.</p>}
        <StaffKeyForm key={editing?.id ?? "new"} gymId={gymId} account={editing}
          hasOwner={accounts.some(({ role }) => role === "admin")} onSaved={load} onCancel={() => setEditing(undefined)} />
      </> : !error && <Loading />}
    </div>}
  </details>;
}

function StaffKeyForm({ gymId, account, hasOwner, onSaved, onCancel }: {
  gymId: string; account?: StaffAccount; hasOwner: boolean; onSaved: () => Promise<void>; onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [delivery, setDelivery] = useState<{ email: string; password: string }>();
  const [message, setMessage] = useState("");
  const lock = useRef(false);

  function generate() {
    const random = crypto.getRandomValues(new Uint8Array(18));
    setPassword("Gp9!" + btoa(String.fromCharCode(...random)));
    setMessage("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = account?.email ?? String(fields.get("email") ?? "").trim().toLowerCase();
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (account) await api("staff-key", { uid: account.id, password }, gymId);
      else await api("staff-save", { role: fields.get("role"), email, password }, gymId);
      form.reset();
      setDelivery({ email, password });
      setPassword("");
      setVisible(false);
      await onSaved();
    } catch (reason) {
      setMessage(errorMessage(reason));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  async function copy() {
    if (!delivery) return;
    try {
      await navigator.clipboard.writeText(delivery.password);
      setMessage("Clave copiada.");
    } catch {
      setVisible(true);
      setMessage("La clave está visible para que puedas copiarla.");
    }
  }

  if (delivery) return <section className="editor" aria-label="Entrega de clave">
    <Notice kind="success">{account ? "Clave actualizada." : "Acceso creado."} Cuenta: {delivery.email}.</Notice>
    <label>Clave para entregar<input type={visible ? "text" : "password"} value={delivery.password}
      autoComplete="off" readOnly /></label>
    <div className="staff-key-actions">
      <button className="button button-secondary" type="button" onClick={() => void copy()}>Copiar clave</button>
      <button className="button button-quiet" type="button" onClick={() => setVisible(!visible)}>{visible ? "Ocultar clave" : "Mostrar clave"}</button>
      <button className="button button-quiet" type="button" onClick={() => {
        setDelivery(undefined);
        setVisible(false);
        setMessage("");
        onCancel();
      }}>Listo</button>
    </div>
    {message && <p className="muted" role="status">{message}</p>}
  </section>;

  return <form className="editor" onSubmit={(event) => void save(event)}>
    <h3>{account ? "Cambiar clave del acceso seleccionado" : "Crear un acceso"}</h3>
    <div className="editor-grid">
      <label>Rol{account ? <input readOnly value={roleLabels[account.role]} /> :
        <select key={String(hasOwner)} name="role" defaultValue={hasOwner ? "instructor" : "admin"} disabled={busy}>
          <option value="admin" disabled={hasOwner}>Administrador</option>
          <option value="instructor">Moderador / Instructor</option>
        </select>}
      </label>
      <label>Correo electrónico de la persona<input name="email" type="email" autoComplete="username" maxLength={254}
        defaultValue={account?.email} readOnly={Boolean(account)} disabled={busy} required /></label>
    </div>
    <label>{account ? "Nueva clave" : "Clave de acceso"}<input type={visible ? "text" : "password"} autoComplete="new-password"
      value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={128} disabled={busy} required /></label>
    <div className="staff-key-actions">
      <button className="button button-secondary" type="button" disabled={busy} onClick={generate}>Generar clave</button>
      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setVisible(!visible)}>
        {visible ? "Ocultar clave" : "Mostrar clave"}
      </button>
    </div>
    <p className="muted">{account ? "La cuenta tendrá que volver a iniciar sesión." : "Usá un correo al que la persona tenga acceso y asignale una clave de al menos 12 caracteres."}</p>
    {message && <Notice>{message}</Notice>}
    <div className="staff-key-actions">
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Guardando…" : account ? "Actualizar clave" : "Crear acceso"}</button>
      {account && <button className="button button-quiet" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>}
    </div>
  </form>;
}
