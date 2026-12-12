"use client";

import { useId, useRef, useState } from "react";
import { HaloSelect, HaloSelectContent, HaloSelectItem, HaloSelectTrigger, HaloSelectValue } from "./halo-select";

export interface HaloSelectOption { value: string; label: string; disabled?: boolean }

export function HaloSelectField({ label, value, defaultValue = "", options, onChange, placeholder = "Seleccionar", allLabel, disabled, name, required, selectedLabel }: {
  label?: string; value?: string; defaultValue?: string; options: HaloSelectOption[]; onChange?: (value: string) => void;
  placeholder?: string; allLabel?: string; disabled?: boolean; name?: string; required?: boolean; selectedLabel?: string;
}) {
  const id = useId();
  const fieldRef = useRef<HTMLDivElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const current = value ?? uncontrolled;
  const usesAllOption = options.some((option) => option.value === "__all__");
  const emptyLabel = allLabel ?? options.find((option) => option.value === current)?.label
    ?? options.find((option) => option.value === "__all__")?.label ?? placeholder;
  const selectedValue = !current || current === "__all__" || !options.some((option) => option.value === current) ? null : current;
  return <div className="halo-select-field" ref={fieldRef}>
    {label && <label className="field-caption" htmlFor={id}>{label}</label>}
    <HaloSelect id={id} value={selectedValue || null} name={name} required={required} disabled={disabled}
      placeholder={placeholder} onOpenChange={(open) => {
        if (open) setPortalContainer(fieldRef.current?.closest("dialog") ?? null);
      }} onValueChange={(next) => {
        const selection = next === "__all__" || next == null ? "" : String(next);
        if (value === undefined) setUncontrolled(selection);
        onChange?.(selection);
      }}>
      <HaloSelectTrigger className="gym-halo-select-trigger w-full"><HaloSelectValue placeholder={emptyLabel}>{selectedLabel}</HaloSelectValue></HaloSelectTrigger>
      <HaloSelectContent className="gym-halo-select-content" portalContainer={portalContainer}>
        {allLabel && !usesAllOption && <HaloSelectItem value="__all__" label={allLabel}>{allLabel}</HaloSelectItem>}
        {options.map((option, index) => <HaloSelectItem key={option.value} value={option.value} label={option.label} disabled={option.disabled} index={index}>
          {option.label}
        </HaloSelectItem>)}
      </HaloSelectContent>
    </HaloSelect>
  </div>;
}
