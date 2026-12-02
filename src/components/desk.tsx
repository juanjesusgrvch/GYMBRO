"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import type { DeskData, EnrollmentPayment, User } from "@/lib/models";
import { Notice } from "./shared";
import { useStaffApi } from "./staff-access";
import { newTicketId } from "@/lib/access";

const time = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires",
});

export function useDesk() {
  const request = useStaffApi();
  const [data, setData] = useState<DeskData>();
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<string[]>([]);
  const [overflow, setOverflow] = useState(0);
  const previous = useRef<number>(undefined);
  const inFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const task = request<DeskData>("desk").then((result) => {
      setData(result);
      setError("");
      const last = previous.current;
      const extra = last === undefined ? 0 : result.signInCount - last;
      previous.current = result.signInCount;
      if (extra > 3) {
        setToasts([]);
        setOverflow((current) => current + extra);
      } else if (extra > 0) {
        if (last !== undefined) setToasts(result.recentSignIns.filter((entry) => entry.sequence > last).reverse().map(({ name }) => name));
      }
    }).catch((reason) => setError(errorMessage(reason))).finally(() => { inFlight.current = null; });
    inFlight.current = task;
    return task;
  }, [request]);

  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible") void refresh(); };
    check();
    const timer = window.setInterval(check, 10_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [refresh]);

  useEffect(() => {
    if (!toasts.length) return;
    const timer = window.setTimeout(() => setToasts([]), 5200);
    return () => clearTimeout(timer);
  }, [toasts]);

  return { data, error, toasts, overflow, clearOverflow: () => setOverflow(0), refresh };
}

export function DeskPanel({ feed, members, refreshMembers }: { feed: ReturnType<typeof useDesk>; members: User[]; refreshMembers: () => Promise<void> }) {
  const request = useStaffApi();
  const [selected, setSelected] = useState("");
  const [active, setActive] = useState<DeskData["tickets"][number]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [closedPin, setClosedPin] = useState("");
  const ownTicket = useRef<string>(undefined);

  async function openTicket() {
    if (pending) return;
    ownTicket.current ??= newTicketId();
    setPending(true);
    setError("");
    try {
      await request("enroll-open", { ticketId: ownTicket.current });
      const ticket = { id: ownTicket.current, createdAt: new Date().toISOString() };
      ownTicket.current = undefined;
      setSelected(ticket.id);
      setActive(ticket);
      await feed.refresh();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const tickets = feed.data?.tickets ?? [];
  const ticket = tickets.find(({ id }) => id === selected) ?? (active?.id === selected ? active : undefined);
  return <>
    <section className="admin-panel" aria-label="Actividad del gimnasio">
      <div className="desk-counts">
        <div><span>Ingresos registrados</span><strong>{feed.data?.signInCount ?? "—"}{feed.overflow > 0
          && <button type="button" className="desk-extra" onClick={feed.clearOverflow} aria-label={`Marcar ${feed.overflow} nuevos ingresos como vistos`}>+{feed.overflow}</button>}</strong></div>
        <div><span>Inscripciones pendientes</span><strong>{feed.data ? tickets.length : "—"}</strong></div>
      </div>
      {feed.error && <Notice>{feed.error}</Notice>}
      <div className="desk-heading"><h2>Notificaciones e inscripciones</h2>
        <button type="button" className="button button-secondary" disabled={pending} onClick={() => void openTicket()}>Abrir ticket</button></div>
      {error && <Notice>{error}</Notice>}
      {closedPin && <Notice kind="success">Inscripción completada. Dictale el PIN <strong>{closedPin}</strong> al cliente.
        <button type="button" className="button button-quiet" onClick={() => setClosedPin("")}>Ocultar PIN</button></Notice>}
      {!tickets.length && feed.data && <p className="muted">No hay solicitudes pendientes.</p>}
      <ul className="ticket-list">
        {tickets.map((item) => <li key={item.id}><button type="button" className="button button-secondary"
          aria-pressed={item.id === selected} onClick={() => { setActive(undefined); setSelected(item.id); setClosedPin(""); }}>
          <span>Solicitud {item.id.slice(-6).toUpperCase()}</span><small>{time.format(new Date(item.createdAt))}</small>
        </button></li>)}
      </ul>
    </section>
    {ticket && <TicketForm key={ticket.id} id={ticket.id} members={members} onClosed={(pin) => {
      setSelected("");
      setActive(undefined);
      setClosedPin(pin);
      void feed.refresh();
      void refreshMembers().catch(() => setError("Inscripción guardada. Actualizá el panel para ver al socio."));
    }} />}
  </>;
}

function TicketForm({ id, members, onClosed }: { id: string; members: User[]; onClosed: (pin: string) => void }) {
  const [pin, setPin] = useState("");
  const [existingId, setExistingId] = useState("");
  const [paymentSource, setPaymentSource] = useState<EnrollmentPayment["source"]>("new");
  const [busy, setBusy] = useState<"pin" | "close" | null>(null);
  const [error, setError] = useState("");
  const request = useStaffApi();
  const existing = paymentSource === "existing" ? members.find(({ id }) => id === existingId) : undefined;

  async function draw() {
    setBusy("pin");
    setError("");
    try {
      setPin((await request<{ pin: string }>("enroll-pin", { ticketId: id })).pin);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(null);
    }
  }

  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy("close");
    setError("");
    try {
      let payment: object;
      if (paymentSource === "new") {
        const amount = String(values.get("amount") ?? "").trim();
        if (!/^\d{1,9}([.,]\d{1,2})?$/.test(amount) || Number(amount.replace(",", ".")) <= 0) {
          throw new Error("Ingresá un importe mayor a cero con hasta dos decimales.");
        }
        payment = { source: "new", days: Number(values.get("days")), amountCents: Math.round(Number(amount.replace(",", ".")) * 100) };
      } else {
        payment = { source: "existing", expiryDate: values.get("expiryDate") };
      }
      await request("enroll-close", { ticketId: id, name: values.get("name"), age: Number(values.get("age")), service: values.get("service"), pin, payment, existingMemberId: existing?.id });
      onClosed(pin);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(null);
    }
  }

  return <form className="admin-panel" onSubmit={close}>
    <h2>Inscripción {id.slice(-6).toUpperCase()}</h2>
    <label>Cómo registrar la cuota<select value={paymentSource} onChange={(event) => {
      setExistingId("");
      setPaymentSource(event.target.value === "existing" ? "existing" : "new");
    }}>
      <option value="new">Registrar primer pago</option>
      <option value="existing">El socio ya pagó</option>
    </select></label>
    {paymentSource === "existing" && members.length > 0 && <label>Cuenta del socio
      <select value={existingId} onChange={(event) => setExistingId(event.target.value)}>
        <option value="">Crear una cuenta nueva</option>
        {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select>
    </label>}
    <div className="editor-grid" key={existing?.id ?? "new"}>
      <label>Nombre y apellido<input name="name" required maxLength={100} autoComplete="off" defaultValue={existing?.name} /></label>
      <label>Edad<input name="age" type="number" inputMode="numeric" min={1} max={125} required defaultValue={existing?.age} /></label>
      <label>Tipo de servicio<input name="service" required maxLength={100} defaultValue={existing?.service ?? undefined} /></label>
      <div className="ticket-pin">
        <label>PIN de 4 dígitos<input value={pin} onChange={(event) => setPin(event.target.value)}
          inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4} required /></label>
        <button className="button button-secondary" disabled={!!busy} type="button"
          onClick={() => void draw()}>{busy === "pin" ? "Sorteando…" : "Sortear PIN"}</button>
      </div>
    </div>
    <fieldset className="repeat-fields">
      <legend>Cuota del socio</legend>
      {paymentSource === "new" ? <div className="editor-grid">
        <label>Importe cobrado ($)<input name="amount" inputMode="decimal" required maxLength={12} placeholder="0,00" /></label>
        <label>Vigencia<select name="days" defaultValue="30">
          <option value="1">1 día</option><option value="7">7 días</option><option value="30">30 días</option>
        </select></label>
      </div> : <label>Vencimiento de la cuota<input type="date" name="expiryDate" required key={existing?.id ?? "new"} defaultValue={existing?.paymentExpiryDate ?? undefined} /></label>}
    </fieldset>
    {error && <Notice>{error}</Notice>}
    <button className="button button-primary" disabled={!!busy} type="submit">{busy === "close" ? "Guardando…" : "Cerrar inscripción"}</button>
  </form>;
}
