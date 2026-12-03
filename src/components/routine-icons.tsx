"use client";

import "@arkn/react-icon-picker/dist/style.css";
import { Activity, Bike, Bone, CircleDot, Dumbbell, Footprints, Hand, HeartPulse, Swords, Weight, Wind, Zap } from "lucide-react";
import { routineIcons, type RoutineIcon } from "@/lib/routine-options";

// The package's ESM bundle contains a dynamic require("react") that fails in the browser.
const { IconPicker } = require("@arkn/react-icon-picker") as typeof import("@arkn/react-icon-picker");

const icons = [Dumbbell, Weight, Zap, Footprints, Bike, Activity, Swords, CircleDot, HeartPulse, Hand, Wind, Bone] as const;
const labels = ["Barra", "Pesas", "Carrera", "Caminata", "Ciclismo", "Movilidad", "Artes marciales", "Pelota", "Cardio", "Mano", "Pulmones", "Hueso"];

export function RoutineIconDisplay({ icon }: { icon?: RoutineIcon }) {
  const position = icon ? routineIcons.indexOf(icon) : 0;
  const Glyph = icons[position] ?? Dumbbell;
  return <span className="routine-icon" aria-hidden="true"><Glyph size={31} strokeWidth={1.55} /></span>;
}

export function RoutineIconPicker({ value, onChange, disabled }: {
  value: RoutineIcon; onChange: (icon: RoutineIcon) => void; disabled: boolean;
}) {
  return <div className="routine-icon-picker">
    <span>Seleccionar icono</span>
    <IconPicker value={value} onChange={(item) => {
      const icon = routineIcons.find((entry) => entry === item);
      if (icon) onChange(icon);
    }} placeholder="Elegí un icono" searchPlaceholder="Buscar iconos de deporte"
      iconLibrary="tabler" includeIcons={[...routineIcons]} theme="dark" disabled={disabled}
      emptySlot={<div className="routine-icon-options">{routineIcons.map((icon, index) =>
        <button key={icon} type="button" aria-label={labels[index]} title={labels[index]} aria-pressed={icon === value}
          onClick={() => onChange(icon)}><RoutineIconDisplay icon={icon} /></button>)}</div>} />
  </div>;
}
