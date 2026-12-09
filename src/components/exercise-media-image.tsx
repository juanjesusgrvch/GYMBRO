"use client";

import { Image as ImageIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { clientAuth } from "@/lib/firebase-client";

const imageCache = new Map<string, string>();
const waiting = new Map<string, ((source: string) => void)[]>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleImageBatch() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = undefined; void flushImageBatch(); }, 24);
}

async function flushImageBatch() {
  const ids = [...waiting.keys()].slice(0, 48);
  const listeners = new Map(ids.map((id) => [id, waiting.get(id) ?? []]));
  for (const id of ids) waiting.delete(id);
  const finish = (id: string, source: string) => {
    if (source) imageCache.set(id, source);
    listeners.get(id)?.forEach((resolve) => resolve(source));
  };
  try {
    const user = clientAuth().currentUser;
    if (!user) throw new Error("Sesión no disponible.");
    const token = await user.getIdToken();
    const response = await fetch("/api/exercise-media-images", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) throw new Error("No se pudieron cargar las miniaturas locales.");
    const images = await response.json() as Record<string, string>;
    ids.forEach((id) => finish(id, images[id] ?? ""));
  } catch {
    ids.forEach((id) => finish(id, ""));
  }
  if (waiting.size) scheduleImageBatch();
}

function localImage(id: string) {
  const cached = imageCache.get(id);
  if (cached) return Promise.resolve(cached);
  return new Promise<string>((resolve) => {
    waiting.set(id, [...(waiting.get(id) ?? []), resolve]);
    scheduleImageBatch();
  });
}

export function ExerciseMediaImage({ referenceId, src, alt, className = "" }: {
  referenceId?: string; src?: string | null; alt: string; className?: string;
}) {
  const [imageSource, setImageSource] = useState(src ?? "");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let current = true;
    setImageSource(src ?? "");
    setUnavailable(false);
    if (!referenceId || process.env.NODE_ENV !== "development") return;

    void localImage(referenceId).then((localSource) => {
      if (current && localSource) { setUnavailable(false); setImageSource(localSource); }
      else if (current && !src) setUnavailable(true);
    }).catch(() => {
      if (current && !src) setUnavailable(true);
    });

    return () => {
      current = false;
    };
  }, [referenceId, src]);

  if (unavailable || !imageSource) {
    return <span className={`${className} exercise-media-unavailable`} role="img" aria-label={alt || "Imagen no disponible"}>
      <ImageIcon size={22} aria-hidden />
    </span>;
  }
  const animated = /^data:image\/gif/i.test(imageSource) || /\.gif(?:[?#]|$)/i.test(src ?? "");
  return <img key={imageSource} className={className} src={imageSource} alt={alt} loading="lazy"
    data-media-type={animated ? "gif" : "image"} onError={() => setUnavailable(true)} />;
}
