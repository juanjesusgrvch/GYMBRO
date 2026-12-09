"use client";

import { CalendarDays, ClipboardList, Dumbbell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/lib/api";
import type { AdminData, HomeData } from "@/lib/models";
import { formatDate, Loading, Notice } from "./shared";
import { useStaffApi } from "./staff-access";
import { RoutineWorkspace } from "./routine-workspace";
import { ExerciseCatalogPanel } from "./exercise-catalog-panel";
import { HaloSelectField } from "./ui/halo-select-field";

export function DeveloperMemberPreview() {
  const api = useStaffApi();
  const [roster, setRoster] = useState<AdminData>();
  const [uid, setUid] = useState("");
  const [member, setMember] = useState<HomeData>();
  const [tab, setTab] = useState<"routines" | "exercises">("routines");
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    void api<AdminData>("admin").then((data) => {
      if (!current) return;
      setRoster(data);
      setUid(data.users[0]?.id ?? "");
    }).catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api]);

  const previewApi = useCallback(<T,>(action: string, body: object = {}) => {
    switch (action) {
      case "home": return api<T>("developer-member-preview", { uid });
      case "routine-preferences": return api<T>("routine-member-preferences", { uid });
      case "member-routine": return api<T>("developer-member-routine-save", { uid, routine: { ...body, userId: uid } });
      case "workout-exercise-ids": return api<T>("staff-workout-exercise-ids", { uid });
      case "workout-history": return api<T>("staff-workout-history", { ...body, uid });
      case "workout-record": return api<T>("staff-workout-record", { ...body, uid });
      case "workout-active": return api<T>("staff-workout-active", { ...body, uid });
      case "start": return api<T>("staff-workout-start", { ...body, uid });
      case "workout-save": return api<T>("staff-workout-save", { ...body, uid });
      default: return api<T>(action, body);
    }
  }, [api, uid]);

  useEffect(() => {
    let current = true;
    setMember(undefined);
    setError("");
    if (!uid) return;
    void api<HomeData>("developer-member-preview", { uid }).then((data) => {
      if (current) { setMember(data); setError(""); }
    }).catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, uid]);

  const refreshMember = useCallback(async () => {
    setMember(await previewApi<HomeData>("home"));
  }, [previewApi]);

  if (!roster && !error) return <Loading label="Cargando socios…" />;
  return <section className="developer-member-preview">
    <div className="desk-heading developer-member-select">
      <div><h2>Vista previa del socio</h2><p className="muted">La sesión sigue autenticada como Desarrollo. Esta vista solo cambia la perspectiva.</p></div>
      {roster?.users.length ? <HaloSelectField label="Socio local" value={uid || roster.users[0].id}
        onChange={setUid} options={roster.users.map(({ id, name }) => ({ value: id, label: name }))} />
        : <p className="muted">No hay socios locales.</p>}
    </div>
    {error && <Notice>{error}</Notice>}
    {roster && !roster.users.length && <Notice kind="warning">No hay socios cargados en este gimnasio. Creá uno desde Socios y volvé a elegir esta vista.</Notice>}
    {!member && uid && !error && <Loading label="Cargando el panel del socio…" />}
    {member && <>
      <section className="hero">
        <div>
          <p className="section-tag"><span /> Hola, {member.user.name.split(" ")[0]}</p>
          <h1>{member.gym.name}</h1>
          <p className={`member-online${member.attendanceToday ? " member-online-active" : ""}`}>
            <span aria-hidden /> {member.attendanceToday ? "Online · Ingreso de hoy registrado" : "Sin ingreso hoy"}
          </p>
        </div>
        <div className="hero-icon"><Dumbbell size={58} strokeWidth={1.25} aria-hidden /></div>
      </section>
      <div className="tile member-dues"><CalendarDays size={21} aria-hidden /><div>
        <strong>{member.membershipStatus === "expired" ? "Cuota vencida" : member.membershipStatus === "unregistered" ? "Sin cuota registrada" : "Cuota activa"}</strong>
        <span>{member.user.paymentExpiryDate
          ? `${member.membershipStatus === "expired" ? "Venció el" : "Próximo vencimiento"} ${formatDate(member.user.paymentExpiryDate)}`
          : "Consultá en Recepción"}</span>
      </div></div>
      <nav className="admin-tabs" aria-label="Vista del socio">
        <button type="button" aria-pressed={tab === "routines"} onClick={() => setTab("routines")}><ClipboardList size={19} /> Rutinas</button>
        <button type="button" aria-pressed={tab === "exercises"} onClick={() => setTab("exercises")}><Dumbbell size={19} /> Ejercicios</button>
      </nav>
      {tab === "routines"
        ? <RoutineWorkspace key={`preview-routines-${uid}`} api={previewApi} memberId={uid}
          data={{ exercises: member.exercises, routines: member.routines, users: [] }} refresh={refreshMember}
          initialPreferences={member.user.trainingPreferences} persistPreferences={false} />
        : <ExerciseCatalogPanel key={`preview-exercises-${uid}`} api={previewApi} memberId={uid} exercises={member.exercises} />}
    </>}
  </section>;
}
