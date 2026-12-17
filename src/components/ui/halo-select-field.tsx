"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";

export interface HaloSelectOption { value: string; label: string; disabled?: boolean }

export function HaloSelectField({ label, value, defaultValue = "", options, onChange, placeholder = "Seleccionar", allLabel, disabled, name, required, selectedLabel }: {
  label?: string; value?: string; defaultValue?: string; options: HaloSelectOption[]; onChange?: (value: string) => void;
  placeholder?: string; allLabel?: string; disabled?: boolean; name?: string; required?: boolean; selectedLabel?: string;
}) {
  const id = useId();
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const current = value ?? uncontrolled;
  const allOption = options.find((option) => option.value === "__all__");
  const hasAllOption = Boolean(allLabel || allOption);
  const selectedValue = current && current !== "__all__" && options.some((option) => option.value === current)
    ? current : "";

  return <div className="halo-select-field">
    {label && <label className="field-caption" htmlFor={id}>{label}</label>}
    <span className="halo-native-select-wrap">
      <select id={id} className="halo-native-select" name={name} value={selectedValue} required={required} disabled={disabled}
        onChange={(event) => {
          const selection = event.currentTarget.value;
          if (value === undefined) setUncontrolled(selection);
          onChange?.(selection);
        }}>
        {hasAllOption
          ? <option value="">{allLabel ?? allOption?.label}</option>
          : <option value="" disabled={required}>{placeholder}</option>}
        {options.filter((option) => option.value !== "__all__").map((option) => <option key={option.value} value={option.value}
          disabled={option.disabled}>{option.value === current && selectedLabel ? selectedLabel : option.label}</option>)}
      </select>
      <ChevronDown className="halo-native-select-chevron" size={17} aria-hidden="true" />
    </span>
  </div>;
}
