import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { PolishedToaster } from "@/components/ui/halo-toast";
import { MotionPreferences } from "@/components/ui/motion-preferences";

export const metadata: Metadata = {
  title: { default: "GYMPRO", template: "%s | GYMPRO" },
  description: "Asistencia, rutinas y seguimiento de tu entrenamiento.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="es-AR" className="font-sans"><body><MotionPreferences>{children}<PolishedToaster /></MotionPreferences></body></html>;
}
