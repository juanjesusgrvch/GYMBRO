"use client";

import { CalendarDays, ClipboardList, Dumbbell, Facebook, Instagram, MapPin, MessageCircle, Music2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorMessage, gymApi } from "@/lib/api";
import { attendanceChannel } from "@/lib/access";
import { clientAuth } from "@/lib/firebase-client";
import { signOut } from "firebase/auth";
import { gymLinkKeys, gymLinkLabels, type GymLinks } from "@/lib/gym-links";
import type { HomeData, TrainingData } from "@/lib/models";
import { RoutineWorkspace } from "./routine-workspace";
import { ExerciseCatalogPanel } from "./exercise-catalog-panel";
import { StaffEntry } from "./staff-entry";
import { MemberProfile } from "./member-profile";
import { formatDate, Loading, Notice, Shell, useSession } from "./shared";
import { showPolishedToast } from "./ui/halo-toast";

const socialIcons = { whatsapp: MessageCircle, facebook: Facebook, instagram: Instagram, tiktok: Music2, maps: MapPin };

export function HomeScreen({ mode }: { mode: "default" | "gym" }) {
  const { session, configurationError } = useSession(mode);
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
  const sessionId = `${mode}:${session.uid}:${session.authTime}`;
  return <MemberHome key={sessionId} sessionId={sessionId} uid={session.uid} gymId={session.gymId} mode={mode} />;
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

function MemberLinks({ links }: { links?: GymLinks }) {
  const visible = gymLinkKeys.filter((key) => links?.[key]);
  if (!visible.length) return null;
  return <footer className="member-social" aria-label="Redes del gimnasio">
    {visible.map((key) => {
      const Icon = socialIcons[key];
      return <a key={key} className="button button-secondary" href={links?.[key]} aria-label={gymLinkLabels[key]}
        title={gymLinkLabels[key]} target="_blank" rel="noopener noreferrer"><Icon size={20} aria-hidden /></a>;
    })}
  </footer>;
}

function MemberHome({ sessionId, uid, gymId, mode }: { sessionId: string; uid: string; gymId: string; mode: "default" | "gym" }) {
  const request = mode === "gym" ? gymApi : api;
  const heading = useRef<HTMLHeadingElement>(null);
  const [showWelcome, setShowWelcome] = useState(() => {
    if (mode === "gym") return false;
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
  const [showDuesToast, setShowDuesToast] = useState(true);
  const [tab, setTab] = useState<"routines" | "exercises">("routines");
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [liveOpenRoutineId, setLiveOpenRoutineId] = useState("");
  const previousLiveRoutine = useRef<string | undefined>(undefined);
  useEffect(() => {
    let active = true;
    request<HomeData>("home").then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [attempt, request]);

  useEffect(() => {
    if (!data) return;
    let active = true;
    const poll = () => void request<TrainingData | null>("workout-active-any").then((next) => {
      if (!active) return;
      const nextId = next?.workout.routineId ?? "";
      const previousId = previousLiveRoutine.current;
      if (previousId === undefined) { previousLiveRoutine.current = nextId; return; }
      if (previousId && previousId !== nextId) {
        const previousName = data.routines.find(({ id }) => id === previousId)?.routineName ?? "la sesión activa";
        showPolishedToast({ title: `Tu instructor cerró la sesión de ${previousName}`, duration: 4200 });
      }
      if (nextId && nextId !== previousId) {
        const routineName = data.routines.find(({ id }) => id === nextId)?.routineName ?? "tu rutina";
        showPolishedToast({ title: `Tu instructor inició un entrenamiento activo: ${routineName}`, description: "Podés abrirlo desde este aviso.", duration: 7000,
          action: { label: "Abrir entrenamiento", onClick: () => { setTab("routines"); setLiveOpenRoutineId(nextId); } } });
      }
      previousLiveRoutine.current = nextId;
    }).catch(() => {});
    poll();
    const timer = window.setInterval(poll, 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [data, request]);

  const day = data?.today;
  useEffect(() => {
    if (!day) return;
    let active = true;
    let loading = false;
    async function refreshAttendance() {
      if (loading) return;
      loading = true;
      try {
        const status = await request<Pick<HomeData, "attendanceToday" | "today">>("member-attendance");
        if (!active) return;
        if (status.today !== day) {
          const latest = await request<HomeData>("home");
          if (active) setData(latest);
        } else setData((previous) => previous && previous.attendanceToday !== status.attendanceToday
          ? { ...previous, attendanceToday: status.attendanceToday } : previous);
      } catch { /* The dashboard refreshes attendance on the next visit or update. */ }
      finally { loading = false; }
    }
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") void refreshAttendance(); };
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(attendanceChannel);
    if (channel) channel.onmessage = (event) => { if (event.data === gymId) void refreshAttendance(); };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);
    const interval = window.setInterval(refreshWhenVisible, 30_000);
    return () => {
      active = false;
      channel?.close();
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [day, gymId, request]);

  return <Shell area={mode === "gym" ? "En el gimnasio" : "Desde casa"} title={data?.gym.name} logoUrl={data?.gym.logoUrl} mode={mode} showArea hideLogout
    actions={<MemberProfile api={request} onLogout={() => void signOut(clientAuth(mode))} />} footer={<MemberLinks links={data?.links} />}>
    {error ? <><Notice>{error}</Notice><button className="button button-secondary" onClick={() => { setError(""); retry(attempt + 1); }}>Reintentar</button></>
      : !data ? <Loading /> : <>
        {showWelcome && <Welcome data={data} onDismiss={dismissWelcome} />}
        <section className="hero">
          <div>
            <h1 ref={heading} tabIndex={-1}>Hola, {data.user.name.split(" ")[0]}</h1>
            <p className={`member-online${data.attendanceToday ? " member-online-active" : ""}`}>
              <span aria-hidden /> {data.attendanceToday ? "Online · Ingreso de hoy registrado" : "Sin ingreso hoy"}
            </p>
          </div>
          <div className="hero-icon"><Dumbbell size={58} strokeWidth={1.25} aria-hidden /></div>
        </section>
        {showDuesToast && <div className="tile member-dues"><CalendarDays size={21} aria-hidden /><div>
          <button type="button" className="member-dues-close" aria-label="Ocultar aviso de cuota" onClick={() => setShowDuesToast(false)}>×</button>
          <strong>{data.membershipStatus === "expired" ? "Cuota vencida" : data.membershipStatus === "unregistered" ? "Sin cuota registrada" : "Cuota activa"}</strong>
          <span>{data.user.paymentExpiryDate
            ? `${data.membershipStatus === "expired" ? "Venció el" : "Próximo vencimiento"} ${formatDate(data.user.paymentExpiryDate)}`
            : "Consultá en Recepción"}</span>
          {data.user.paymentExpiryDate && <small className="member-dues-notice">{(() => {
            const expiryDay = Date.parse(`${data.user.paymentExpiryDate}T00:00:00Z`);
            const today = Date.parse(`${data.today}T00:00:00Z`);
            const remaining = Math.round((expiryDay - today) / 86_400_000);
            if (remaining > 1) return `Te quedan ${remaining} días de cuota.`;
            if (remaining === 1) return "Te queda 1 día de cuota.";
            if (remaining === 0) return "Tu cuota vence hoy.";
            return `Tu cuota está vencida hace ${Math.abs(remaining)} ${Math.abs(remaining) === 1 ? "día" : "días"}.`;
          })()}</small>}
        </div></div>}
        <nav className="admin-tabs" aria-label="Mi entrenamiento">
          <button type="button" aria-pressed={tab === "routines"} onClick={() => setTab("routines")}><ClipboardList size={19} /> Rutinas</button>
          <button type="button" aria-pressed={tab === "exercises"} onClick={() => setTab("exercises")}><Dumbbell size={19} /> Ejercicios</button>
        </nav>
        {tab === "routines" ? <RoutineWorkspace api={request} memberId={uid} liveOpenRoutineId={liveOpenRoutineId} data={{ ...data, users: [] }}
          initialPreferences={data.user.trainingPreferences}
          refresh={async () => setData(await request<HomeData>("home"))} /> : <ExerciseCatalogPanel api={request} memberId={uid} exercises={data.exercises} />}
      </>}
  </Shell>;
}
