"use client";

import { Building2, ChevronDown, Settings } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, deleteGymLogo, errorMessage, uploadGymLogo } from "@/lib/api";
import type { Gym } from "@/lib/models";
import { PrototypeInventory } from "./prototype-inventory";
import { Loading, Notice } from "./shared";
import { StaffKeys } from "./staff-keys";

export function DevConsole({ openGym }: { openGym: (id: string, view?: "dev" | "member" | "gif") => void }) {
  const [gyms, setGyms] = useState<Gym[]>();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const [configured, setConfigured] = useState<string>();
  const [staffGym, setStaffGym] = useState<string>();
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
      <div><h1>Gimnasios</h1><p className="muted">Abrí un gimnasio para crear su cuenta de administrador o gestionar su equipo.</p></div>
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
        setStaffGym(gym.id);
        setCreating(false);
      }} />}
      {error && <><Notice>{error}</Notice><button className="button button-secondary" type="button" onClick={() => void refresh()}>Reintentar</button></>}
      {!gyms && !error && <Loading />}
      {gyms?.length === 0 && <p className="empty">Creá tu primer gimnasio para guardar su configuración y habilitar a su equipo.</p>}
      <div className="dev-gym-list">
        {gyms?.map((gym) => {
          const open = expanded === gym.id;
          const configOpen = configured === gym.id;
          const staffOpen = staffGym === gym.id;
          return <details key={gym.id} className="admin-panel dev-gym-card" open={open} onToggle={(event) => {
            if (event.currentTarget.open) setExpanded(gym.id);
            else {
              setExpanded((current) => current === gym.id ? undefined : current);
              setConfigured((current) => current === gym.id ? undefined : current);
              setStaffGym((current) => current === gym.id ? undefined : current);
            }
          }}>
            <summary><span><strong>{gym.name}</strong><small>{gym.id}</small></span><ChevronDown size={20} aria-hidden /></summary>
            {open && <div className="editor">
              <div className="staff-key-actions">
                <button className="button button-primary" type="button" onClick={() => openGym(gym.id)}>Abrir dashboard</button>
                <button className="button button-secondary" type="button" onClick={() => openGym(gym.id, "member")}>Vista de socio</button>
                <button className="button button-secondary" type="button" onClick={() => openGym(gym.id, "gif")}>Catálogo GIF</button>
                <button className="button button-secondary" type="button" aria-expanded={staffOpen}
                  onClick={() => setStaffGym(staffOpen ? undefined : gym.id)}>Cuentas del equipo</button>
                <button className="button button-secondary" type="button" aria-expanded={configOpen}
                  onClick={() => setConfigured(configOpen ? undefined : gym.id)}><Settings size={17} aria-hidden /> Configuración</button>
              </div>
              {staffOpen && <StaffKeys gymId={gym.id} />}
              {configOpen && <div className="editor dev-gym-config">
                <details><summary>Cambiar nombre</summary><GymForm gym={gym} onSaved={update} /></details>
                <GymLogoEditor gym={gym} onSaved={update} />
                <PrototypeInventory gymId={gym.id} />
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
      onSaved({ ...gym, id: result.id, name });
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

function GymLogoEditor({ gym, onSaved }: { gym: Gym; onSaved: (gym: Gym) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try { onSaved(await uploadGymLogo(gym.id, file)); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (busy || !gym.logoUrl) return;
    setBusy(true);
    setError("");
    try { onSaved(await deleteGymLogo(gym.id)); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <section className="admin-panel gym-logo-editor" aria-labelledby={`gym-logo-${gym.id}`}>
    <div><h3 id={`gym-logo-${gym.id}`}>Logo del gimnasio</h3><p className="muted">JPG, PNG o WebP · máximo 5 MB.</p></div>
    <div className="gym-logo-preview">{gym.logoUrl ? <img src={gym.logoUrl} alt="Logo actual del gimnasio" /> : <Building2 size={34} aria-hidden />}</div>
    <div className="staff-key-actions">
      <label className="button button-secondary">{busy ? "Procesando…" : "Subir/cambiar imagen"}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={busy} onChange={(event) => { void change(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
      <button className="button button-quiet" type="button" disabled={busy || !gym.logoUrl} onClick={() => void remove()}>Quitar logo</button>
    </div>
    {error && <Notice>{error}</Notice>}
  </section>;
}
