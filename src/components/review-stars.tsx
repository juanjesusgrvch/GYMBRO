"use client";

import { Star } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

export function ReviewStars({ mapsUrl }: { mapsUrl: string }) {
  const [selected, setSelected] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function choose(event: MouseEvent<HTMLAnchorElement>, value: number) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
    setSelected(value);
    clearTimeout(timer.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    event.preventDefault();
    event.currentTarget.animate?.(
      [{ transform: "scale(1)" }, { transform: "scale(1.22)", offset: .55 }, { transform: "scale(1)" }],
      { duration: 250, easing: "ease-out" },
    );
    timer.current = setTimeout(() => window.location.assign(mapsUrl), 260);
  }

  return <section className="review-glass" aria-label="Invitación a dejar una reseña">
    <div className="review-stars">
      {[1, 2, 3, 4, 5].map((star) => <a key={star} className="review-star" data-lit={star <= selected}
        href={mapsUrl} referrerPolicy="no-referrer" aria-label={`Estrella ${star} de 5, abrir Google Maps`}
        onClick={(event) => choose(event, star)}>
        <Star aria-hidden size={39} strokeWidth={1.6} />
      </a>)}
    </div>
    <a className="review-maps" href={mapsUrl} referrerPolicy="no-referrer">Dejá tu reseña en Google Maps</a>
  </section>;
}
