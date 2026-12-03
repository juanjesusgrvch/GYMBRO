"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import { gymLinkKeys, gymLinkLabels, type GymLinks } from "@/lib/gym-links";
import { DashboardDialog } from "./dashboard-fields";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";

export function GymLinksDialog({ close, saved }: { close: () => void; saved: () => void }) {
  const api = useStaffApi();
  const lock = useRef(false);
  const [links, setLinks] = useState<GymLinks>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    api<GymLinks>("gym-links").then((data) => { if (current) setLinks(data); })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, attempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await api("gym-links-save", Object.fromEntries(gymLinkKeys.map((key) => [key, String(form.get(key) ?? "")])));
      saved();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { lock.current = false; setBusy(false); }
  }

  return <DashboardDialog title="Redes y Google Maps" close={() => { if (!busy) close(); }}>
    {error && <Notice>{error}</Notice>}
    {!links && (error ? <button className="button button-secondary" type="button" onClick={() => {
      setError(""); setAttempt(attempt + 1);
    }}>Reintentar</button> : <Loading />)}
    {links && <form className="editor" onSubmit={submit}>
      {gymLinkKeys.map((key) => <label key={key}>{gymLinkLabels[key]}
        <input name={key} type="url" maxLength={2048} defaultValue={links[key] ?? ""} placeholder="https://" />
      </label>)}
      <p className="muted">Los campos vacíos se ocultan en el inicio del socio.</p>
      <button className="button button-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar enlaces"}</button>
    </form>}
  </DashboardDialog>;
}
