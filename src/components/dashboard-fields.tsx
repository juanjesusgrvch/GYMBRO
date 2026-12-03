"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { TrainingPlan } from "@/lib/models";
import { gymDate } from "@/lib/rules";

export const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
export const localTime = new Intl.DateTimeFormat("es-AR", { timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
export const localDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

export function cents(value: FormDataEntryValue | null) {
  const amount = String(value ?? "").trim();
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(amount) || Number(amount.replace(",", ".")) <= 0) {
    throw new Error("Ingresá un importe mayor a cero con hasta dos decimales.");
  }
  return Math.round(Number(amount.replace(",", ".")) * 100);
}

export function DashboardDialog({ title, close, children, actions }: { title: string; close: () => void; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return <dialog className="dashboard-dialog" ref={ref} aria-labelledby={heading}
    onCancel={(event) => { event.stopPropagation(); event.preventDefault(); close(); }}>
    <div className="editor admin-panel">
      <div className="desk-heading"><h2 id={heading}>{title}</h2>
        <div className="staff-key-actions">{actions}<button className="button button-quiet" type="button" onClick={close}>Cerrar</button></div>
      </div>
      {children}
    </div>
  </dialog>;
}

export function MemberFields({ name, birthYear, gender }: { name?: string; birthYear?: number | string; gender?: string | null }) {
  const year = Number(gymDate().slice(0, 4));
  return <div className="editor-grid">
    <label>Nombre y apellido<input name="name" required maxLength={100} defaultValue={name} /></label>
    <label>Año de nacimiento<input name="birthYear" type="number" inputMode="numeric" min={year - 125} max={year - 1}
      defaultValue={birthYear} required /></label>
    <label>Género<select name="gender" required defaultValue={gender ?? ""}>
      <option value="" disabled>Seleccioná</option><option value="M">Masculino</option><option value="F">Femenino</option><option value="X">X</option>
    </select></label>
  </div>;
}

export function PlanFields({ plans, initialPlanId, initialAmount }: { plans: TrainingPlan[]; initialPlanId?: string; initialAmount?: string }) {
  const first = plans.find(({ id }) => id === initialPlanId)?.id ?? plans.find(({ id }) => id === "month")?.id ?? plans[0]?.id ?? "";
  const [selected, setSelected] = useState(first);
  const chosen = plans.find(({ id }) => id === selected);
  return <div className="editor-grid">
    <label>Plan<select name="planId" value={selected} required onChange={(event) => setSelected(event.target.value)}>
      {plans.map(({ id, name, days }) => <option key={id} value={id}>{name} · {days} días</option>)}
    </select></label>
    <label>Importe cobrado ($)<input key={selected} name="amount" inputMode="decimal" required maxLength={12}
      defaultValue={selected === first && initialAmount !== undefined ? initialAmount
        : chosen?.priceCents ? String(chosen.priceCents / 100).replace(".", ",") : ""} /></label>
  </div>;
}
