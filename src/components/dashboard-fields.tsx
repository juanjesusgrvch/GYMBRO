"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { TrainingPlan } from "@/lib/models";
import { gymDate } from "@/lib/rules";
import { ExpandableScreen, ExpandableScreenContent, useExpandableScreen } from "./ui/expandable-screen";
import { HaloSelectField } from "./ui/halo-select-field";

export const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
export const localTime = new Intl.DateTimeFormat("es-AR", { timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
export const localDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

export function cents(value: FormDataEntryValue | null) {
  const amount = String(value ?? "").trim();
  if (!/^\d{1,9}$/.test(amount) || Number(amount) <= 0) {
    throw new Error("Ingresá un importe mayor a cero con hasta dos decimales.");
  }
  return Number(amount) * 100;
}

export function DashboardDialog({ title, close, children, actions, headerAction, contentClassName = "", variant, leading }: {
  title: string; close: () => void; children: ReactNode; actions?: ReactNode; headerAction?: ReactNode;
  contentClassName?: string; variant?: "crystal"; leading?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isSelectInteraction = (target: EventTarget | null) => target instanceof HTMLElement
    && Boolean(target.closest('[data-slot="halo-select-content"], [data-slot="select-content"], .halo-select-content, [role="listbox"], [role="option"]'));
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
    return () => { if (closeTimer.current) clearTimeout(closeTimer.current); };
  }, []);
  return <dialog className="dashboard-dialog" ref={ref} aria-labelledby={heading}
    onCancel={(event) => { event.stopPropagation(); event.preventDefault(); ref.current?.querySelector<HTMLButtonElement>("[data-dialog-close]")?.click(); }}
    onPointerDown={(event) => { if (isSelectInteraction(event.target)) event.stopPropagation(); }}
    onMouseDown={(event) => { if (isSelectInteraction(event.target)) event.stopPropagation(); }}
    onClick={(event) => {
      const target = event.target as HTMLElement;
      if (isSelectInteraction(target)) return;
      if (event.target === ref.current) ref.current?.querySelector<HTMLButtonElement>("[data-dialog-close]")?.click();
    }}>
    <ExpandableScreen defaultExpanded lockScroll={false} layoutId={`dialog-${heading}`} animationDuration={0.32}
      onExpandChange={(expanded) => { if (!expanded) closeTimer.current = setTimeout(close, 320); }}>
      <DialogExpandedContent title={title} heading={heading} actions={actions} headerAction={headerAction}
        contentClassName={contentClassName} variant={variant} leading={leading}>{children}</DialogExpandedContent>
    </ExpandableScreen>
  </dialog>;
}

export function CompactDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); return () => ref.current?.close(); }, []);
  return <dialog ref={ref} className="compact-dialog" onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="compact-dialog-header"><h2>{title}</h2><button className="button button-quiet" type="button" aria-label="Cerrar" onClick={close}>×</button></div>
    <div className="compact-dialog-body">{children}</div>
  </dialog>;
}

function DialogExpandedContent({ title, heading, actions, headerAction, contentClassName, variant, children, leading }: {
  title: string; heading: string; actions?: ReactNode; headerAction?: ReactNode; contentClassName: string; variant?: "crystal";
  children: ReactNode; leading?: ReactNode;
}) {
  const { collapse } = useExpandableScreen();
  const crystal = variant === "crystal";
  const crystalUi = contentClassName === "member-crystal-modal" ? "member-crystal-v2"
    : contentClassName === "routine-crystal-modal" ? "routine-crystal-v2"
    : contentClassName === "income-calendar-crystal" ? "income-calendar-crystal"
    : contentClassName === "enrollment-crystal-modal" ? "enrollment-crystal"
    : contentClassName === "media-picker-crystal" ? "media-picker-crystal" : "crystal-v2";
  return <ExpandableScreenContent showCloseButton={false} className="dashboard-expanded-screen">
    <div data-ui={crystal ? crystalUi : undefined}
      className={["dashboard-expanded-content", crystal ? "" : "editor admin-panel", contentClassName].filter(Boolean).join(" ")} role="document">
      <div className="dialog-heading"><div className="dialog-title">{leading}<h2 id={heading}>{title}</h2></div>
        <div className="dialog-heading-actions"><div className="staff-key-actions"><button data-dialog-close className="button button-quiet dialog-close" aria-label="Cerrar" type="button" onClick={collapse}><X size={19} aria-hidden /></button>{actions}</div>{headerAction}</div>
      </div>
      {children}
    </div>
  </ExpandableScreenContent>;
}

export function MemberFields({ name, dateOfBirth, gender, enrollment = false }: { name?: string; dateOfBirth?: string | null; gender?: string | null; enrollment?: boolean }) {
  const today = gymDate();
  const maxBirthDate = `${Number(today.slice(0, 4)) - 80}${today.slice(4)}`;
  return <div className={enrollment ? "editor-grid enrollment-member-fields" : "editor-grid"}>
    <label>Nombre y apellido<input name="name" required maxLength={100} defaultValue={name} /></label>
    <div className={enrollment ? "enrollment-two-column" : "editor-grid enrollment-profile-fields"}>
      <label>Fecha de nacimiento<input name="dateOfBirth" type="date" min={maxBirthDate} max={today} required={enrollment} defaultValue={dateOfBirth ?? ""} /></label>
      <HaloSelectField label="Género" name="gender" required defaultValue={gender ?? ""} placeholder="Seleccioná"
        options={[{ value: "M", label: "Masculino" }, { value: "F", label: "Femenino" }, { value: "X", label: "X" }]} />
    </div>
  </div>;
}
export function PlanFields({ plans, initialPlanId, initialAmount, enrollment = false }: { plans: TrainingPlan[]; initialPlanId?: string; initialAmount?: string; enrollment?: boolean }) {
  const first = plans.find(({ id }) => id === initialPlanId)?.id ?? plans.find(({ id }) => id === "month")?.id ?? plans[0]?.id ?? "";
  const [selected, setSelected] = useState(first);
  const chosen = plans.find(({ id }) => id === selected);
  return <div className={enrollment ? "enrollment-two-column" : "editor-grid"}>
    <HaloSelectField label="Plan" name="planId" value={selected} selectedLabel={chosen ? `${chosen.name} · ${chosen.days} días` : undefined} required onChange={setSelected}
      options={plans.map(({ id, name, days }) => ({ value: id, label: `${name} · ${days} días` }))} />
    <label>Importe cobrado ($)<input key={selected} name="amount" inputMode="numeric" pattern="[0-9]*" required maxLength={9}
      defaultValue={selected === first && initialAmount !== undefined ? initialAmount.replace(/\D/g, "")
        : chosen?.priceCents ? String(Math.round(chosen.priceCents / 100)) : ""}
      onInput={(event) => { event.currentTarget.value = event.currentTarget.value.replace(/\D/g, ""); }} /></label>
  </div>;
}
