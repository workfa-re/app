"use client";

import { useEffect, useId, useRef, useState } from "react";
import { matchStreet, normalizedStreet, streetDirectory, type Street } from "@/lib/youth-street";
import styles from "./YouthStreet.module.css";

type YouthStreetProps = {
    city: string;
    initial: string;
    onStreetChange?: (value: string, match: Street | undefined) => void;
};

export function YouthStreet({ city, initial, onStreetChange }: YouthStreetProps) {
    const id = useId();
    const [rows, setRows] = useState<Street[] | null>(null);
    const [value, setValue] = useState(initial);
    const [focused, setFocused] = useState(false);
    const [active, setActive] = useState(-1);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        let current = true;
        void streetDirectory(city).then(data => { if (current) setRows(data?.rows ?? []); })
            .catch(() => { if (current) setRows([]); });
        return () => { current = false; };
    }, [city]);
    const key = normalizedStreet(value);
    const match = rows && matchStreet(rows, value);
    const hits = key.length > 1 && rows && !match
        ? rows.filter(([name]) => normalizedStreet(name).includes(key))
            .sort(([a], [b]) => Number(normalizedStreet(b).startsWith(key)) - Number(normalizedStreet(a).startsWith(key)))
            .slice(0, 5) : [];
    const expanded = !!(focused && hits.length);
    const invalid = !!(value.trim() && !match && rows);
    const hint = invalid && (!focused || !hits.length)
        ? "Wähle deine Straße ohne Hausnummer aus oder lass das Feld frei."
        : "Für ungefähre Entfernungen zu Jobs. Ohne Hausnummer.";
    function change(next: string) {
        setValue(next);
        onStreetChange?.(next, rows ? matchStreet(rows, next) : undefined);
    }
    function select(name: string) {
        change(name);
        setActive(-1);
        input.current?.setCustomValidity("");
        input.current?.focus();
    }
    useEffect(() => {
        input.current?.setCustomValidity(invalid ? "Wähle deine Straße aus der Liste oder lass das Feld frei." : "");
    }, [invalid]);
    return <div className="onboarding-field">
        <label htmlFor={id}>Straße in {city} <span className={styles.optional}>(optional)</span></label>
        {rows?.length === 0 ? <p className="onboarding-field-hint" role="status">Die Straßensuche ist gerade nicht verfügbar. Du kannst ohne Straße fortfahren.</p> : <>
            <div className={styles.container}>
                <input id={id} ref={input} role="combobox" aria-autocomplete="list" aria-expanded={expanded}
                    aria-controls={expanded ? id + "-list" : undefined}
                    aria-activedescendant={expanded && active >= 0 ? id + "-" + active : undefined}
                    aria-describedby={id + "-hint"} autoComplete="off" spellCheck={false} maxLength={120}
                    placeholder="Straßenname" value={value} disabled={rows === null}
                    onChange={event => { change(event.target.value); setFocused(true); setActive(-1); }}
                    onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setActive(-1); }}
                    onKeyDown={event => {
                        if (event.nativeEvent.isComposing || !hits.length) return;
                        if (event.key === "Escape") { setFocused(false); setActive(-1); }
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                            event.preventDefault();
                            setFocused(true);
                            setActive(index => event.key === "ArrowDown" ? (index + 1) % hits.length : index <= 0 ? hits.length - 1 : index - 1);
                        }
                        if (event.key === "Enter" && expanded && (active >= 0 || hits.length === 1)) {
                            event.preventDefault();
                            select(hits[Math.max(active, 0)][0]);
                        }
                    }} />
                <input type="hidden" name="street" value={match?.[0] ?? ""} />
                {expanded && <ul id={id + "-list"} role="listbox" aria-label="Straßenvorschläge" className={styles.list}>
                    {hits.map(([name], i) => <li role="option" key={name} id={id + "-" + i} aria-selected={i === active}
                        onMouseDown={event => event.preventDefault()} onClick={() => select(name)}>
                        {name}
                    </li>)}
                </ul>}
            </div>
            <p className="onboarding-field-hint" id={id + "-hint"}>{hint}{" "}
                <a className={styles.source} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
            </p>
        </>}
    </div>;
}
