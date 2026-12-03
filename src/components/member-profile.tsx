"use client";

import { useRef, useState } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { HomeData } from "@/lib/models";
import { formatWeight, Notice } from "./shared";

export function MemberProfile({ user, api }: { user: HomeData["user"]; api: typeof request }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const locked = useRef(false);
  const codeField = useRef<HTMLInputElement>(null);

  async function generate() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      setCode((await api<{ code: string }>("home-access-code")).code);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      codeField.current?.focus();
      codeField.current?.select();
    }
  }

  return <section className="admin-panel" aria-labelledby="member-profile-heading">
    <div>
      <h2 id="member-profile-heading">Mi perfil</h2>
      <strong>{user.name}</strong>
      <p className="muted">{user.age} años{user.currentWeight === null ? "" : ` · ${formatWeight(user.currentWeight)} kg`}</p>
    </div>
    <details onToggle={(event) => {
      if (!event.currentTarget.open) {
        setCode("");
        setCopied(false);
      }
    }}>
      <summary>Acceso desde casa</summary>
      <div className="editor">
        <p className="muted">Guardá un código personal para entrar con tu PIN desde otro dispositivo. Generar un código reemplaza el anterior.</p>
        <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => void generate()}>{busy ? "Generando…" : "Generar código personal"}</button>
        {error && <Notice>{error}</Notice>}
        {code && <><label>Código personal<input ref={codeField} type="text" readOnly value={code} /></label>
          <button type="button" className="button button-quiet" disabled={busy} onClick={() => void copy()}>Copiar código</button>
          {copied && <p className="muted" role="status">Código copiado.</p>}
        </>}
      </div>
    </details>
  </section>;
}
