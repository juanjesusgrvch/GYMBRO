"use client"

import type { CSSProperties, ReactNode } from "react"
import { motion } from "motion/react"
import { cn } from "@/lib/utils"

export interface GradientButtonItem {
  id: string
  label: string
  icon: ReactNode
  accent?: string
}

export function GradientButtonGroup({
  items,
  activeId,
  onChange,
  className,
}: {
  items: GradientButtonItem[]
  activeId: string
  onChange: (id: string) => void
  className?: string
}) {
  return <nav aria-label="Secciones de administración" className={cn("gym-gradient-nav", className)}>
    {items.map((item) => {
      const active = activeId === item.id
      return <button key={item.id} type="button" role="tab" aria-selected={active}
        aria-current={active ? "page" : undefined} onClick={() => onChange(item.id)}
        className="gym-gradient-tab" style={{ "--tab-accent": item.accent ?? "#dff35a" } as CSSProperties}>
        {active && <motion.span className="gym-gradient-tab-active" layoutId="gym-gradient-active" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
        <span className="gym-gradient-tab-content">{item.icon}<span>{item.label}</span></span>
      </button>
    })}
  </nav>
}
