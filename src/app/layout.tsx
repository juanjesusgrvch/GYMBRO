import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GYMPRO", template: "%s | GYMPRO" },
  description: "Asistencia, rutinas y seguimiento de tu entrenamiento.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="es-AR"><body>{children}</body></html>;
}
