"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";

export function StaffEntry() {
  const clicks = useRef(0);
  const router = useRouter();
  return <button className="pin-staff-entry" type="button" onClick={() => {
    clicks.current += 1;
    if (clicks.current === 4) {
      clicks.current = 0;
      router.push("/admin");
    }
  }}>Acceso del equipo</button>;
}
