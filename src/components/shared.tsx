"use client";

import { Dumbbell, LoaderCircle, LogOut } from "lucide-react";
import { onIdTokenChanged, signOut } from "firebase/auth";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { clientAuth } from "@/lib/firebase-client";
import { defaultGymId, gymIdPattern, staffRole, type StaffRole } from "@/lib/access";
import type { DateOnly } from "@/lib/models";

export function Brand({ href = "/", title = "GYMPRO", logoUrl }: { href?: string; title?: string; logoUrl?: string | null }) {
  return <Link href={href} className="brand" aria-label={`${title}, inicio`}>
    <span className="brand-icon">{logoUrl ? <img src={logoUrl} alt="" /> : <Dumbbell size={23} aria-hidden />}</span>
    <span>{title === "GYMPRO" ? <>GYM<span className="brand-accent">PRO</span></> : title}</span>
  </Link>;
}

export function Loading({ label = "Cargando…" }: { label?: string }) {
  return <div className="loading" role="status"><LoaderCircle className="spin" size={21} /> {label}</div>;
}

export function Notice({ children, kind = "error" }: { children: ReactNode; kind?: "error" | "warning" | "success" }) {
  return <div className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}

type Session = { uid: string; authTime: string; gymId: string; role: StaffRole | null; member: boolean } | null;

export function useSession(mode: "default" | "gym" = "default") {
  const [session, setSession] = useState<Session | undefined>(undefined);
  const [configurationError, setConfigurationError] = useState(false);
  useEffect(() => {
    let valid = true;
    let revision = 0;
    try {
      const stop = onIdTokenChanged(clientAuth(mode), async (user) => {
        const observation = ++revision;
        if (!user) {
          if (valid) setSession(null);
          return;
        }
        try {
          const { authTime, claims, signInProvider } = await user.getIdTokenResult();
          if (valid && observation === revision) {
            const gymId = typeof claims.gymId === "string" && gymIdPattern.test(claims.gymId) ? claims.gymId : defaultGymId;
            setSession({ uid: user.uid, authTime, gymId, role: signInProvider === "password" ? staffRole(claims) : null,
              member: signInProvider === "custom" && claims.member === true && (claims.qr === true || claims.homeAccess === true) });
          }
        } catch {
          if (valid && observation === revision) setSession(null);
        }
      });
      return () => { valid = false; stop(); };
    } catch {
      setConfigurationError(true);
      setSession(null);
    }
  }, [mode]);
  return { session, configurationError };
}

export function Shell({ children, area, mode = "default", showArea = false, footer, title, logoUrl, actions, hideLogout = false }: {
  children: ReactNode; area: string; mode?: "default" | "gym"; showArea?: boolean; footer?: ReactNode; title?: string; logoUrl?: string | null; actions?: ReactNode; hideLogout?: boolean;
}) {
  const [error, setError] = useState("");
  return <>
    <header className="topbar">
      <div className="topbar-inner">
        <Brand href={mode === "gym" ? "/?acceso=gimnasio" : "/"} title={title || "GYMPRO"} logoUrl={logoUrl} />
        <span className={showArea ? "area-label area-label-mobile" : "area-label"}>{area}</span>
        {actions}
        {!hideLogout && <button className="button button-quiet logout" type="button" onClick={() => {
          void signOut(clientAuth(mode)).catch(() => setError("No se pudo cerrar la sesión. Volvé a intentar."));
        }}><LogOut size={17} aria-hidden /> <span>Cerrar SesiÃ³n</span></button>}
      </div>
    </header>
    <main className="shell">
      {error && <Notice>{error}</Notice>}
      {children}
      {footer}
    </main>
  </>;
}

export function formatDate(date: DateOnly) {
  return new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));
}

export function formatWeight(weight: number) {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 }).format(weight);
}
