"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/api";
import type { AdminData, DeskData, TrainingPlan } from "@/lib/models";
import { Notice } from "./shared";
import { useStaffApi } from "./staff-access";
import { gymDate } from "@/lib/rules";
import { EnrollmentConfirmation, EnrollmentDialog, useEnrollmentDialog } from "./enrollment-dialog";
import { AttendanceCalendar, DayRecords, RenewalForm } from "./reception-activity";
import { GymLinksDialog } from "./gym-links-dialog";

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

export function DeskPanel({ feed, members, refreshMembers, canManageLinks }: {
  feed: ReturnType<typeof useDesk>; members: AdminData["users"]; refreshMembers: () => Promise<void>; canManageLinks: boolean;
}) {
  const api = useStaffApi();
  const enrollment = useEnrollmentDialog();
  const [mode, setMode] = useState<"history" | "renew" | "links">();
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [notice, setNotice] = useState("");
  const [closedPin, setClosedPin] = useState("");
  const [closedHomeCode, setClosedHomeCode] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<TrainingPlan[]>("plans").then((data) => { if (active) setPlans(data); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [api]);

  function open(id?: string) {
    setNotice("");
    setClosedPin("");
    void enrollment.open(id);
  }

  function saved() {
    void feed.refresh();
    void refreshMembers().catch(() => setError("Actualizá el panel para ver los cambios."));
  }

  return <>
    <div className="reception-actions">
      <button className="button button-primary" type="button" disabled={enrollment.pending} onClick={() => void open()}>Agregar inscripción</button>
      <button className="button button-primary" type="button" onClick={() => setMode("renew")}>Renovar cuota</button>
      <button className="button button-secondary" type="button" onClick={() => setMode("history")}>Historial de ingresos</button>
      {canManageLinks && <button className="button button-secondary" type="button" onClick={() => setMode("links")}>Editar redes y Google Maps</button>}
    </div>
    {(enrollment.error || error) && <Notice>{enrollment.error || error}</Notice>}
    {feed.error && <Notice>{feed.error}</Notice>}
    {notice && <Notice kind="success">{notice}</Notice>}
    {closedPin && <EnrollmentConfirmation pin={closedPin} homeCode={closedHomeCode} hide={() => {
      setClosedPin(""); setClosedHomeCode("");
    }} />}
    <DayRecords date={gymDate()} revision={feed.data} />
    {Boolean(feed.data?.tickets.length) && <section className="admin-panel editor">
      <h2>Inscripciones pendientes de cierre</h2>
      <ul className="ticket-list">
        {feed.data?.tickets.map((item) => <li key={item.id}><button type="button" className="button button-secondary"
          disabled={enrollment.pending} onClick={() => void open(item.id)}>
          <span>{item.name || `Inscripción ${item.id.slice(-6).toUpperCase()}`}</span>
          <small>{time.format(new Date(item.createdAt))}</small>
        </button></li>)}
      </ul>
    </section>}
    {mode === "history" && <AttendanceCalendar close={() => setMode(undefined)} />}
    {mode === "links" && <GymLinksDialog close={() => setMode(undefined)} saved={() => {
      setMode(undefined);
      setNotice("Enlaces del gimnasio guardados.");
    }} />}
    {mode === "renew" && <RenewalForm members={members} plans={plans} close={() => setMode(undefined)} onSaved={() => {
      setMode(undefined);
      setNotice("Cuota renovada.");
      saved();
    }} />}
    {enrollment.ticket && <EnrollmentDialog ticket={enrollment.ticket} plans={plans} dismiss={enrollment.dismiss}
      onFailed={() => void feed.refresh()} onClosed={(pin, homeCode) => {
        enrollment.dismiss();
        setClosedPin(pin);
        setClosedHomeCode(homeCode);
        saved();
      }} />}
  </>;
}
