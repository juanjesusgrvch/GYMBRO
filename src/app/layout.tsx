import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Figtree } from "next/font/google";
import { cn } from "@/lib/utils";
import { PolishedToaster } from "@/components/ui/halo-toast";
import { MotionPreferences } from "@/components/ui/motion-preferences";

const figtree = Figtree({subsets:['latin'],variable:'--font-sans'});

export const metadata: Metadata = {
  title: { default: "GYMPRO", template: "%s | GYMPRO" },
  description: "Asistencia, rutinas y seguimiento de tu entrenamiento.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="es-AR" className={cn("font-sans", figtree.variable)}><body><MotionPreferences>{children}<PolishedToaster /></MotionPreferences></body></html>;
}
