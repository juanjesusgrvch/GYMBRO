"use client";

import { Building2, ChevronDown, Settings } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import type { Gym, HostedPrototype } from "@/lib/models";
import { Loading, Notice } from "./shared";
import { StaffKeys } from "./staff-keys";

export function DevConsole({ openGym }: { openGym: (id: string) => void }) {
  const [gyms, setGyms] = useState<Gym[]>();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const [configured, setConfigured] = useState<string>();
  const refresh = useCallback(async () => {
    try {
      setGyms(await api<Gym[]>("gyms"));
      setError("");
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  function update(gym: Gym) {
    setGyms((current) => [...(current ?? []).filter(({ id }) => id !== gym.id), gym]
      .sort((a, b) => a.name.localeCompare(b.name, "es")));
  }

  return <>
    <section className="hero compact">
      <div><h1>Gimnasios</h1><p className="muted">Abrí un dashboard o gestioná los accesos de su equipo.</p></div>
      <div className="hero-icon"><Building2 size={52} strokeWidth={1.25} aria-hidden /></div>
    </section>
    <section aria-labelledby="dev-real-gyms">
      <div className="desk-heading">
        <h2 id="dev-real-gyms">Gimnasios registrados</h2>
        <button className="button button-primary" type="button" disabled={!gyms} onClick={() => setCreating(!creating)}>
          {creating ? "Cancelar alta" : "Nuevo gimnasio"}
        </button>
      </div>
      {creating && <GymForm onSaved={(gym) => {
        update(gym);
        setExpanded(gym.id);
        setConfigured(gym.id);
        setCreating(false);
      }} />}
      {error && <><Notice>{error}</Notice><button className="button button-secondary" type="button" onClick={() => void refresh()}>Reintentar</button></>}
      {!gyms && !error && <Loading />}
      {gyms?.length === 0 && <p className="empty">Creá tu primer gimnasio para guardar su configuración y habilitar a su equipo.</p>}
      <div className="dev-gym-list">
        {gyms?.map((gym) => {
          const open = expanded === gym.id;
          const configOpen = configured === gym.id;
          return <details key={gym.id} className="admin-panel dev-gym-card" open={open} onToggle={(event) => {
            if (event.currentTarget.open) setExpanded(gym.id);
            else {
              setExpanded((current) => current === gym.id ? undefined : current);
              setConfigured((current) => current === gym.id ? undefined : current);
            }
          }}>
            <summary><span><strong>{gym.name}</strong><small>{gym.id}</small></span><ChevronDown size={20} aria-hidden /></summary>
            {open && <div className="editor">
              <div className="staff-key-actions">
                <button className="button button-primary" type="button" onClick={() => openGym(gym.id)}>Abrir dashboard</button>
                <button className="button button-secondary" type="button" aria-expanded={configOpen}
                  onClick={() => setConfigured(configOpen ? undefined : gym.id)}><Settings size={17} aria-hidden /> Configuración</button>
              </div>
              {configOpen && <div className="editor dev-gym-config">
                <StaffKeys gymId={gym.id} initiallyOpen />
                <details><summary>Cambiar nombre</summary><GymForm gym={gym} onSaved={update} /></details>
                <Prototypes gymId={gym.id} />
              </div>}
            </div>}
          </details>;
        })}
      </div>
    </section>
  </>;
}

function GymForm({ gym, onSaved }: { gym?: Gym; onSaved: (gym: Gym) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const gymId = gym?.id ?? String(fields.get("gymId") ?? "").trim();
    const name = String(fields.get("name") ?? "").trim();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await api<{ id: string }>("gym-save", { gymId, name, createOnly: !gym });
      onSaved({ id: result.id, name });
      setSaved(true);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <form className="admin-panel" onSubmit={save}>
    <div className="editor-grid">
      {!gym && <label>Código del gimnasio<input name="gymId" pattern="[a-z0-9][a-z0-9\-]{0,39}" maxLength={40}
        autoCapitalize="none" required placeholder="ejemplo-centro" /></label>}
      <label>Nombre<input name="name" maxLength={100} defaultValue={gym?.name} required /></label>
    </div>
    {error && <Notice>{error}</Notice>}
    {saved && <Notice kind="success">Nombre actualizado.</Notice>}
    <button className="button button-secondary" type="submit" disabled={busy}>{busy ? "Guardando…" : gym ? "Guardar nombre" : "Crear gimnasio"}</button>
  </form>;
}

function Prototypes({ gymId }: { gymId: string }) {
  const [prototypes, setPrototypes] = useState<HostedPrototype[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const load = useCallback(async () => {
    setPrototypes(await api<HostedPrototype[]>("prototypes", {}, gymId));
  }, [gymId]);

  useEffect(() => { void load().catch((reason) => setNotice({ error: true, text: errorMessage(reason) })); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true);
    setNotice(undefined);
    try {
      await api("prototype-save", values, gymId);
      form.reset();
      setNotice({ error: false, text: "Prototipo guardado." });
      await load();
    } catch (error) { setNotice({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }

  return <>
    {notice && <Notice kind={notice.error ? "error" : "success"}>{notice.text}</Notice>}
    <details>
      <summary>Prototipos alojados</summary>
      <div className="editor">
        {prototypes.length ? <ul className="roster-list">{prototypes.map((item) => <li key={item.id}>
          <a className="qr-url" href={item.url} target="_blank" rel="noopener noreferrer">{item.name}</a>
        </li>)}</ul> : <p className="muted">Todavía no hay prototipos registrados para este gimnasio.</p>}
        <form className="editor" onSubmit={(event) => void save(event)}>
          <div className="editor-grid">
            <label>Nombre<input name="name" maxLength={100} required /></label>
            <label>Enlace HTTPS<input name="url" type="url" maxLength={2048} required /></label>
          </div>
          <button className="button button-secondary" type="submit" disabled={busy}>Agregar prototipo</button>
        </form>
      </div>
    </details>
  </>;
}
