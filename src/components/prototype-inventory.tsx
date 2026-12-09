"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import type { HostedPrototype, PrototypeInventoryData } from "@/lib/models";
import type { ReviewSettings } from "@/lib/reviews";
import { Loading, Notice } from "./shared";
import { CopyButton } from "./ui/copy-button";
import { HaloSwitch } from "./ui/halo-switch";
import { HaloSelectField } from "./ui/halo-select-field";

const kindLabel = { nfc: "Tag NFC", qr: "Código QR" };

export function PrototypeInventory({ gymId }: { gymId: string }) {
  const [inventory, setInventory] = useState<PrototypeInventoryData>();
  const [editing, setEditing] = useState<string>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void api<PrototypeInventoryData>("prototypes", {}, gymId)
      .then((result) => { if (active) setInventory(result); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [gymId, attempt]);

  function saved(item: HostedPrototype) {
    setInventory((current) => current && ({
      ...current,
      items: [...current.items.filter(({ id }) => id !== item.id), item].sort((a, b) => a.name.localeCompare(b.name, "es")),
    }));
    setNotice(editing ? "Cambios guardados. El enlace fijo sigue siendo el mismo." : "Prototipo registrado. Ya podés copiar su enlace fijo.");
    setEditing(undefined);
  }

  async function saveMaps(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mapsUrl = new FormData(event.currentTarget).get("mapsUrl");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const settings = await api<ReviewSettings>("review-maps-save", { mapsUrl }, gymId);
      setInventory((current) => current && { ...current, mapsUrl: settings.mapsUrl });
      setNotice("Enlace de Google Maps actualizado.");
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  async function remove(item: HostedPrototype) {
    if (!window.confirm(`¿Eliminar «${item.name}»? Su enlace fijo dejará de funcionar.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("prototype-delete", { id: item.id }, gymId);
      setInventory((current) => current && { ...current, items: current.items.filter(({ id }) => id !== item.id) });
      setNotice("Prototipo eliminado.");
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <details>
    <summary>Prototipos NFC y QR</summary>
    <div className="editor">
      <p className="muted">Grabá el enlace fijo en el NFC o usalo para generar el QR. Por defecto abre las reseñas del gimnasio.</p>
      {error && <><Notice>{error}</Notice>
        <button className="button button-secondary" type="button" onClick={() => {
          setError("");
          retry(attempt + 1);
        }}>Reintentar</button></>}
      {notice && <Notice kind="success">{notice}</Notice>}
      {inventory ? <>
        <form className="editor" key={inventory.mapsUrl ?? "maps"} onSubmit={(event) => void saveMaps(event)}>
          <label>Enlace de Google Maps<input name="mapsUrl" type="url" defaultValue={inventory.mapsUrl ?? ""} required maxLength={2048} /></label>
          <button className="button button-secondary" type="submit" disabled={busy}>Guardar enlace de Google Maps</button>
        </form>
        {inventory.items.length ? <ul className="prototype-list">{inventory.items.map((item) => <li key={item.id} className="editor">
          <h3>{item.name} <span className="muted">· {item.kind ? kindLabel[item.kind] : "Sin clasificar"}</span></h3>
          <PrototypeLink item={item} published={Boolean(item.customUrl || inventory.mapsUrl || item.legacyMapsUrl)} />
          {item.customUrl && <p className="prototype-destination"><strong>Destino alternativo</strong> {item.customUrl}</p>}
          {!item.customUrl && !inventory.mapsUrl && item.legacyMapsUrl && <p className="prototype-destination">
            <strong>Destino de Google Maps guardado</strong>{" "}
            <a className="qr-url" href={item.legacyMapsUrl} target="_blank" rel="noopener noreferrer">{item.legacyMapsUrl}</a>
          </p>}
          {editing === item.id ? <PrototypeForm gymId={gymId} item={item} busy={busy} setBusy={setBusy} onSaved={saved}
            onCancel={() => setEditing(undefined)} />
            : <div className="staff-key-actions"><button className="button button-secondary" type="button" disabled={busy} onClick={() => {
              setNotice("");
              setEditing(item.id);
            }}>Editar prototipo</button><button className="button button-quiet" type="button" disabled={busy}
              onClick={() => void remove(item)}>Eliminar prototipo</button></div>}
        </li>)}</ul> : <p className="muted">Todavía no hay prototipos registrados para este gimnasio.</p>}
        {!editing && <PrototypeForm gymId={gymId} busy={busy} setBusy={setBusy} onSaved={saved} />}
      </> : !error && <Loading />}
    </div>
  </details>;
}

function PrototypeLink({ item, published }: { item: HostedPrototype; published: boolean }) {
  return <>
    <label>Enlace fijo<div className="url-copy-row"><input type="url" value={item.publicUrl} readOnly onFocus={(event) => event.currentTarget.select()} />
      <CopyButton value={item.publicUrl} aria-label="Copiar enlace fijo" title="Copiar enlace" />
      {published && <a className="button button-secondary" href={item.publicUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir enlace fijo">Abrir</a>}
    </div></label>
  </>;
}

function PrototypeForm({ gymId, item, busy, setBusy, onSaved, onCancel }: {
  gymId: string; item?: HostedPrototype; busy: boolean; setBusy: (busy: boolean) => void;
  onSaved: (item: HostedPrototype) => void; onCancel?: () => void;
}) {
  const [error, setError] = useState("");
  const [alternative, setAlternative] = useState(Boolean(item?.customUrl));
  const [customUrl, setCustomUrl] = useState(item?.customUrl ?? "");
  const saving = useRef(false);
  const newId = useRef<string>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const id = item?.id ?? (newId.current ??= crypto.randomUUID());
      const saved = await api<HostedPrototype>("prototype-save", { ...fields, id, create: !item,
        customUrl: alternative ? customUrl : null }, gymId);
      newId.current = null;
      form.reset();
      setAlternative(false);
      setCustomUrl("");
      onSaved(saved);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <form className="editor" onSubmit={(event) => void save(event)}>
    {!item && <h3>Registrar prototipo</h3>}
    <div className="editor-grid">
      <label>Nombre<input name="name" maxLength={100} defaultValue={item?.name} required disabled={busy} /></label>
      <HaloSelectField label="Tipo" name="kind" defaultValue={item?.kind ?? "nfc"} disabled={busy} options={[
        { value: "nfc", label: kindLabel.nfc }, { value: "qr", label: kindLabel.qr },
      ]} />
    </div>
    <div className="inline-check"><span>Abrir otra URL en lugar de la página de reseñas</span>
      <HaloSwitch checked={alternative} disabled={busy} onCheckedChange={setAlternative} aria-label="Usar una URL alternativa" />
    </div>
    {alternative && <label>URL alternativa<input type="url" value={customUrl} required maxLength={2048} placeholder="https://"
      onChange={(event) => setCustomUrl(event.target.value)} disabled={busy} /></label>}
    {error && <Notice>{error}</Notice>}
    <div className="staff-key-actions">
      <button className="button button-primary" type="submit" disabled={busy}>
        {busy ? "Guardando…" : item ? "Guardar cambios" : "Generar enlace fijo"}
      </button>
      {onCancel && <button className="button button-quiet" type="button" onClick={onCancel} disabled={busy}>Cancelar</button>}
    </div>
  </form>;
}
