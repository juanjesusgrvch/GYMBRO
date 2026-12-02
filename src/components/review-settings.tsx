"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import {
  isGoogleMapsUrl, maxReviewBackgroundBytes, maxReviewSourceBytes, reviewHeading, type ReviewSettings,
} from "@/lib/reviews";
import { Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";

const allowedFormats = ["image/jpeg", "image/png", "image/webp"];

async function prepareBackground(file: File) {
  if (file.size > maxReviewSourceBytes) throw new Error("La imagen supera el máximo de 30 MB.");
  if (!allowedFormats.includes(file.type)) throw new Error("Elegí una imagen JPG, PNG o WebP.");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode().catch(() => { throw new Error("No pudimos abrir esa imagen."); });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || height <= width) throw new Error("Elegí una imagen vertical, más alta que ancha.");

    const scale = Math.min(1, 1080 / width, 1920 / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("El navegador no pudo preparar la imagen.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let type = "image/webp";
    for (const quality of [.84, .72, .58, .42]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
      if (blob?.type !== type) {
        type = "image/jpeg";
        continue;
      }
      if (blob.size <= maxReviewBackgroundBytes) return blob;
    }
    throw new Error("No pudimos reducir el tamaño del fondo. Probá con otra imagen.");
  } finally {
    URL.revokeObjectURL(source);
  }
}

function encodeBackground(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const encoded = String(reader.result).split(",")[1];
      if (encoded) resolve(encoded);
      else reject(new Error("No pudimos preparar el fondo."));
    };
    reader.onerror = () => reject(new Error("No pudimos leer el fondo."));
    reader.readAsDataURL(blob);
  });
}

export function ReviewManagement() {
  const [opened, setOpened] = useState(false);
  return <details className="admin-panel" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>Reseñas en Google Maps</summary>
    {opened && <ReviewEditor />}
  </details>;
}

function ReviewEditor() {
  const request = useStaffApi();
  const [settings, setSettings] = useState<ReviewSettings>();
  const [name, setName] = useState("");
  const [mapsUrl, setMapsUrl] = useState("");
  const [background, setBackground] = useState<Blob | null>();
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const [attempt, setAttempt] = useState(0);
  const nfcLink = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    request<ReviewSettings>("review-settings").then((result) => {
      if (!mounted) return;
      setSettings(result);
      setName(result.name);
      setMapsUrl(result.mapsUrl);
    }).catch((error) => { if (mounted) setNotice({ ok: false, text: errorMessage(error) }); });
    return () => { mounted = false; };
  }, [request, attempt]);

  useEffect(() => {
    if (!background) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(background);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [background]);

  async function pick(file: File) {
    setNotice(undefined);
    setChecking(true);
    try {
      setBackground(await prepareBackground(file));
    } catch (error) {
      setNotice({ ok: false, text: errorMessage(error) });
    } finally {
      setChecking(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || checking) return;
    if (!isGoogleMapsUrl(mapsUrl.trim())) {
      setNotice({ ok: false, text: "Pegá un enlace HTTPS de Google Maps o del Perfil de Negocio." });
      return;
    }
    setBusy(true);
    setNotice(undefined);
    try {
      const data = await request<ReviewSettings>("review-save", {
        name, mapsUrl, background: background instanceof Blob ? await encodeBackground(background) : background,
      });
      setSettings(data);
      setName(data.name);
      setMapsUrl(data.mapsUrl);
      setBackground(undefined);
      setNotice({ ok: true, text: "Página de reseñas guardada." });
    } catch (error) {
      setNotice({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!settings) return;
    try {
      await navigator.clipboard.writeText(settings.pageUrl);
      setNotice({ ok: true, text: "Enlace para el NFC copiado." });
    } catch {
      nfcLink.current?.focus();
      nfcLink.current?.select();
      setNotice({ ok: false, text: "Seleccionamos el enlace para que lo copies." });
    }
  }

  if (!settings) return notice ? <div className="editor">
    <Notice>{notice.text}</Notice>
    <button className="button button-secondary" type="button" onClick={() => {
      setNotice(undefined);
      setAttempt((value) => value + 1);
    }}>Reintentar</button>
  </div> : <Loading />;

  const image = background === null ? null : background ? preview : settings.backgroundUrl;
  return <div className="editor">
    <form className="editor" onSubmit={(event) => void save(event)}>
      <div className="review-fixed-heading"><span className="muted">Título fijo de la página</span><strong>{reviewHeading}</strong></div>
      <div className="editor-grid">
        <label>Nombre visible del gimnasio<input value={name} required maxLength={100} disabled={busy}
          onChange={(event) => setName(event.currentTarget.value)} /></label>
        <label>Enlace de Google Maps<input value={mapsUrl} required type="url" maxLength={2048} disabled={busy}
          placeholder="https://…" onChange={(event) => setMapsUrl(event.currentTarget.value)} /></label>
      </div>
      <label>Imagen de fondo<input type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="review-image-help"
        disabled={busy || checking} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void pick(file);
          event.currentTarget.value = "";
        }} /></label>
      <p className="muted" id="review-image-help">Usá una foto vertical, idealmente de 1080 × 1920 px. JPG, PNG o WebP de hasta 30 MB.</p>
      {image && <div className="review-background-preview">
        <img src={image} alt="Vista previa del fondo" />
        <button className="button button-secondary" type="button" disabled={busy || checking}
          onClick={() => setBackground(null)}>Quitar fondo</button>
      </div>}
      {background !== undefined && <button className="button button-quiet" type="button" disabled={busy || checking}
        onClick={() => setBackground(undefined)}>Deshacer cambio de fondo</button>}
      <button className="button button-primary" type="submit" disabled={busy || checking}>
        {busy ? "Guardando…" : checking ? "Preparando imagen…" : "Guardar página"}
      </button>
    </form>
    <div className="editor">
      <label>Enlace para el tag NFC<input ref={nfcLink} value={settings.pageUrl} readOnly /></label>
      <p className="muted">Grabá esta URL en el tag del mostrador.</p>
      <div className="review-settings-actions">
        <button className="button button-secondary" type="button" onClick={() => void copyLink()}>Copiar enlace NFC</button>
        {settings.mapsUrl && <a className="button button-quiet" href={settings.pageUrl} target="_blank" rel="noopener noreferrer">Ver página</a>}
      </div>
    </div>
    {notice && <Notice kind={notice.ok ? "success" : "error"}>{notice.text}</Notice>}
  </div>;
}
