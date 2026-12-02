"use client";

import { CalendarDays, ChevronRight, ClipboardList, Dumbbell, ScanLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { HomeData } from "@/lib/models";
import { StaffEntry } from "./staff-entry";
import { MemberProfile } from "./member-profile";
import { formatDate, Loading, Notice, Shell, useSession } from "./shared";

export function HomeScreen() {
  const { session, configurationError } = useSession();
  if (session === undefined) return <Loading />;
  if (!session?.member) return <main className="pin-login">
    <p className="brand">GYM<span className="brand-accent">PRO</span></p>
    <section className="pin-login-content">
      <h1>Escaneá el QR o NFC de tu gimnasio</h1>
      <p className="muted">Ingresá tu PIN desde el QR o NFC de la entrada para registrar tu asistencia.</p>
      <Link className="button button-primary" href="/desde-casa">Entrar desde casa</Link>
      {configurationError && <Notice>El acceso no está disponible en este momento.</Notice>}
    </section>
    <footer className="pin-footer"><StaffEntry /></footer>
  </main>;
  const sessionId = `${session.uid}:${session.authTime}`;
  return <MemberHome key={sessionId} sessionId={sessionId} />;
}

const welcomeStorageKey = "gympro:dismissed-welcome";

function Welcome({ data, onDismiss }: { data: HomeData; onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onDismiss();
  }

  const { membershipStatus, user } = data;
  const expiry = user.paymentExpiryDate ? formatDate(user.paymentExpiryDate) : null;
  const messages = {
    active: "Tu cuota está al día.",
    expiring: `Tu cuota vence pronto, el ${expiry}.`,
    expired: `Tu cuota venció el ${expiry}. Podés renovarla en recepción.`,
    unregistered: "Todavía no tenés una cuota activa. Consultá en recepción.",
  };

  return <dialog ref={dialog} className="welcome-dialog" aria-labelledby="welcome-heading" aria-describedby="welcome-membership"
    onClick={dismiss} onCancel={(event) => { event.preventDefault(); dismiss(); }}>
    <div className="welcome-card">
      <h2 id="welcome-heading">¡Te damos la bienvenida, {user.name}!</h2>
      <p id="welcome-membership" className={membershipStatus === "active" ? "muted" : "notice notice-warning"}>
        {messages[membershipStatus]}
      </p>
      <button className="button button-primary" type="button" autoFocus>Ir a Inicio</button>
    </div>
  </dialog>;
}

function MemberHome({ sessionId }: { sessionId: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [showWelcome, setShowWelcome] = useState(() => {
    try {
      return sessionStorage.getItem(welcomeStorageKey) !== sessionId;
    } catch {
      return true;
    }
  });

  function dismissWelcome() {
    try {
      sessionStorage.setItem(welcomeStorageKey, sessionId);
    } catch {
      // The welcome can still close if storage is unavailable.
    }
    setShowWelcome(false);
    heading.current?.focus();
  }

  const [data, setData] = useState<HomeData>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    api<HomeData>("home").then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [attempt]);

  return <Shell area="Socios">
    {error ? <><Notice>{error}</Notice><button className="button button-secondary" onClick={() => { setError(""); retry(attempt + 1); }}>Reintentar</button></>
      : !data ? <Loading /> : <>
        {showWelcome && <Welcome data={data} onDismiss={dismissWelcome} />}
        <section className="hero">
          <div>
            <p className="section-tag"><span /> Mi entrenamiento</p>
            <h1 ref={heading} tabIndex={-1}>Hola, {data.user.name.split(" ")[0]}</h1>
            <p className="muted">Elegí una rutina para empezar.</p>
          </div>
          <div className="hero-icon"><Dumbbell size={58} strokeWidth={1.25} aria-hidden /></div>
        </section>
        <div className="quick-grid">
          <div className="tile"><CalendarDays size={21} aria-hidden /><div><span>Cuota</span><strong>
            {data.user.paymentExpiryDate
              ? `${data.membershipStatus === "expired" ? "Venció" : "Vence"} el ${formatDate(data.user.paymentExpiryDate)}`
              : "Sin vencimiento registrado"}
          </strong></div></div>
          <div className="tile"><ScanLine size={22} aria-hidden /><div><span>Asistencia de hoy</span>
            <strong>{data.attendanceToday ? "Registrada" : "Escaneá el QR o NFC de la entrada"}</strong></div></div>
        </div>
        <MemberProfile user={data.user} />
        <section aria-labelledby="routine-heading">
          <h2 id="routine-heading">Mis rutinas</h2>
          {data.routines.length === 0 ? <p className="empty">Todavía no tenés rutinas asignadas.</p> : <div className="routine-grid">
            {data.routines.map((routine) => <Link className="routine-link" key={routine.id} href={`/entrenar/${routine.id}`}>
              <span className="small-icon"><ClipboardList size={22} aria-hidden /></span>
              <span><strong>{routine.routineName}</strong><span>{routine.exercises.length} {routine.exercises.length === 1 ? "ejercicio" : "ejercicios"}</span></span>
              <ChevronRight size={20} aria-hidden />
            </Link>)}
          </div>}
        </section>
      </>}
  </Shell>;
}
