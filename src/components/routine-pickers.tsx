"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { AdminData, MemberRosterPage } from "@/lib/models";
import { normalizeRoutineLabel } from "@/lib/routine-options";
import { Notice } from "./shared";

type Choice = { id: string; name: string; detail?: string };

export function ChoiceInput({ label, placeholder, text, onChange, options, onChoose, required = true }: {
  label: string; placeholder?: string; text: string; onChange: (text: string) => void; options: Choice[];
  onChoose: (choice: Choice) => void; required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const base = useId();
  const expanded = open && options.length > 0;
  const active = index >= 0 && index < options.length ? index : -1;

  function choose(item: Choice) {
    onChoose(item);
    setOpen(false);
    setIndex(-1);
  }

  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setOpen(false); setIndex(-1); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setIndex(event.key === "ArrowDown" ? Math.min(active + 1, options.length - 1) : Math.max(active - 1, 0));
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      const item = options[active < 0 ? 0 : active];
      if (item) choose(item);
    }
  }

  return <div className="routine-picker" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <label>{label}<input role="combobox" aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? base : undefined}
      aria-activedescendant={expanded && active >= 0 ? `${base}-${active}` : undefined} value={text}
      placeholder={placeholder} autoComplete="off" required={required} onFocus={() => setOpen(true)}
      onChange={(event) => { setIndex(-1); setOpen(true); onChange(event.target.value); }} onKeyDown={keyboard} /></label>
    {expanded && <ul id={base} role="listbox" aria-label={label} className="routine-picker-menu">
      {options.map((item, i) => <li key={item.id} role="presentation">
        <button id={`${base}-${i}`} aria-selected={i === active} role="option" type="button" onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
          {item.name}{item.detail && <small>{item.detail}</small>}
        </button>
      </li>)}
    </ul>}
  </div>;
}

export function RoutineMemberPicker({ users, value, onChange, api, disabled, allowPin = true }: {
  users: AdminData["users"]; value: string; onChange: (id: string) => void; api: typeof request; disabled?: boolean; allowPin?: boolean;
}) {
  const [query, setQuery] = useState(users.find(({ id }) => id === value)?.name ?? "");
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const pendingSearch = useRef(0);
  const exactPin = allowPin && /^\d{4}$/.test(query.trim());
  const candidates = exactPin ? [] : users.filter(({ name }) => normalizeRoutineLabel(name).includes(normalizeRoutineLabel(query))).slice(0, 12);

  function pick(item: Choice) {
    setQuery(item.name);
    setError("");
    onChange(item.id);
  }

  async function findPin() {
    const serial = ++pendingSearch.current;
    setSearching(true);
    setError("");
    try {
      const { rows } = await api<MemberRosterPage>("members", { pin: query.trim() });
      if (serial !== pendingSearch.current) return;
      if (!rows[0]) throw new Error("No encontramos un socio con ese PIN.");
      pick(rows[0]);
    } catch (reason) { if (serial === pendingSearch.current) setError(errorMessage(reason)); }
    finally { if (serial === pendingSearch.current) setSearching(false); }
  }

  if (disabled) return <label>Socio<input readOnly value={users.find(({ id }) => id === value)?.name ?? "Socio asignado"} /></label>;
  return <div className="editor">
    <ChoiceInput label="Socio" placeholder="Buscar Registro de Ejercicio" text={query}
      onChange={(text) => { pendingSearch.current++; setSearching(false); setQuery(text); setError(""); onChange(""); }}
      options={candidates} onChoose={pick} />
    {exactPin && <button className="button button-secondary" type="button" disabled={searching} onClick={() => void findPin()}>
      {searching ? "Buscando…" : "Buscar PIN"}
    </button>}
    {error && <Notice>{error}</Notice>}
  </div>;
}
