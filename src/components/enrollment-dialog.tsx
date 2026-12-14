"use client";

import { useRef, useState, type FormEvent } from "react";
import { HaloTabs, HaloTabsIndicator, HaloTabsList, HaloTabsTrigger } from "./ui/halo-tabs";
import { newTicketId } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import type { EnrollmentDraft, TrainingPlan } from "@/lib/models";
import { gymDate } from "@/lib/rules";
import { DashboardDialog, MemberFields, PlanFields } from "./dashboard-fields";
import { Notice } from "./shared";
import { useStaffApi } from "./staff-access";

type Ticket = { id: string; draft?: EnrollmentDraft };

export function useEnrollmentDialog() {
  const api = useStaffApi();
  const [ticket, setTicket] = useState<Ticket>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const ownTicket = useRef<string>(undefined);

  async function open(id?: string) {
    if (locked.current) return;
    locked.current = true;
    setError("");
    setPending(true);
    try {
      if (id) setTicket({ id, draft: await api<EnrollmentDraft>("enroll-draft", { ticketId: id }) });
      else {
        ownTicket.current ??= newTicketId();
        await api("enroll-open", { ticketId: ownTicket.current });
        setTicket({ id: ownTicket.current });
        ownTicket.current = undefined;
      }
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setPending(false); locked.current = false; }
  }

  return { ticket, pending, error, open, dismiss: () => setTicket(undefined) };
}

export function EnrollmentDialog({ ticket, plans, dismiss, onFailed, onClosed }: {
  ticket: Ticket; plans: TrainingPlan[]; dismiss: () => void; onFailed: () => void; onClosed: (pin: string, homeCode: string) => void;
}) {
  return <DashboardDialog title="Agregar inscripción" close={dismiss} variant="crystal" contentClassName="enrollment-crystal-modal">
    <TicketForm key={ticket.id} id={ticket.id} draft={ticket.draft} plans={plans} onFailed={onFailed} onClosed={onClosed} />
  </DashboardDialog>;
}

export function EnrollmentConfirmation({ pin, homeCode, hide }: { pin: string; homeCode: string; hide: () => void }) {
  return <Notice kind="success">Inscripción guardada. Código personal <strong>{homeCode}</strong> · PIN <strong>{pin}</strong>
    <button type="button" className="button button-quiet" onClick={hide}>Ocultar PIN</button>
  </Notice>;
}

function TicketForm({ id, draft, plans, onClosed, onFailed }: {
  id: string; draft?: EnrollmentDraft; plans: TrainingPlan[]; onClosed: (pin: string, homeCode: string) => void; onFailed: () => void;
}) {
  const api = useStaffApi();
  const [pin, setPin] = useState(draft?.pin ?? "");
  const [source, setSource] = useState<EnrollmentDraft["source"]>(draft?.source ?? "new");
  const [paidOn, setPaidOn] = useState(draft?.paidOn ?? "");
  const [busy, setBusy] = useState<"pin" | "close" | null>(null);
  const [error, setError] = useState("");
  const lock = useRef(false);

  async function draw() {
    if (lock.current) return;
    lock.current = true;
    setBusy("pin");
    setError("");
    try { setPin((await api<{ pin: string }>("enroll-pin", { ticketId: id })).pin); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { lock.current = false; setBusy(null); }
  }

  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    if (lock.current) return;
    const values = new FormData(event.currentTarget);
    const text = (field: string) => String(values.get(field) ?? "");
    const payload: EnrollmentDraft = {
      name: text("name"), dateOfBirth: text("dateOfBirth"), gender: text("gender"), pin,
      source, planId: text("planId"), amount: text("amount"), paidOn: source === "prepaid" ? paidOn : "",
    };
    lock.current = true;
    setBusy("close");
    setError("");
    try {
      const result = await api<{ homeCode: string }>("enroll-close", { ticketId: id, draft: payload });
      onClosed(pin, result.homeCode);
    } catch (reason) {
      setError(errorMessage(reason));
      onFailed();
    } finally { lock.current = false; setBusy(null); }
  }

  return <form className="editor enrollment-form" noValidate onSubmit={(event) => void close(event)}>
    <HaloTabs value={source} onValueChange={(value) => setSource(value as EnrollmentDraft["source"])}>
      <HaloTabsList variant="pill" className="enrollment-tabs" aria-label="Tipo de pago">
        <HaloTabsTrigger value="new" disabled={!!busy}>Registrar primer pago</HaloTabsTrigger>
        <HaloTabsTrigger value="prepaid" disabled={!!busy}>El socio ya pertenece</HaloTabsTrigger>
        <HaloTabsIndicator variant="pill" />
      </HaloTabsList>
    </HaloTabs>
    <MemberFields enrollment name={draft?.name} dateOfBirth={draft?.dateOfBirth} gender={draft?.gender} />
    <div className="enrollment-pin-row">
      <div className="ticket-pin">
        <label>PIN de 4 a 12 dígitos<input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 12))}
          inputMode="numeric" autoComplete="off" minLength={4} maxLength={12} pattern="[0-9]{4,12}" required /></label>
        <button className="button button-secondary" disabled={!!busy} type="button"
          onClick={() => void draw()}>{busy === "pin" ? "Sorteando…" : "Sortear PIN"}</button>
      </div>
    </div>
    <div className="enrollment-plan-section">
      {plans.length ? <PlanFields enrollment plans={plans} initialPlanId={draft?.planId} initialAmount={draft?.amount} />
        : <p className="muted">Planes del gimnasio pendientes de carga.</p>}
      {source === "prepaid" && <label>Fecha que abonó<input type="date" max={gymDate()} value={paidOn} required
        onChange={(event) => setPaidOn(event.target.value)} /></label>}
    </div>
    {error && <Notice>{error}</Notice>}
    <button className="button button-primary enrollment-submit" disabled={!!busy || !plans.length} type="submit">
      {busy === "close" ? "Guardando…" : "Cerrar inscripción"}
    </button>
  </form>;
}
