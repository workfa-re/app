import { BadgeCheck } from "lucide-react";
import { levels, subjects, subjectIds, scopeLabel, type Scope } from "@/lib/experts";
import styles from "./Experts.module.css";

export function ExpertBadge({ scope }: { scope?: Scope }) {
    return (
        <span className={styles.mark} title="Expertenjob · Fachwissen erforderlich">
            <BadgeCheck aria-hidden="true" size={17} strokeWidth={2} />
            <span className="sr-only">Expertenjob · </span>
            {scope ? scopeLabel(scope) : "Expertenjob"}
        </span>
    );
}

type Selection = { subject: string; level: string };
export function TutorFields({ value, onChange }: { value: Selection; onChange: (value: Selection) => void }) {
    return (
        <fieldset className={styles.tutor}>
            <legend className="sr-only">Anforderungen für die Nachhilfe</legend>
            <ExpertBadge />
            <p>Nur Personen mit geprüften Kenntnissen für dieses Fach und diese Klasse können sich bewerben.</p>
            <div className={styles.fields}>
                <label>
                    Schulfach
                    <select
                        name="tutor_subject"
                        required
                        value={value.subject}
                        onChange={(e) => onChange({ ...value, subject: e.target.value })}
                    >
                        <option value="">Fach wählen</option>
                        {subjectIds.map((s) => (
                            <option key={s} value={s}>
                                {subjects[s]}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Klassenstufe
                    <select
                        name="tutor_level"
                        required
                        value={value.level}
                        onChange={(e) => onChange({ ...value, level: e.target.value })}
                    >
                        <option value="">Klasse wählen</option>
                        {levels.map((l) => (
                            <option key={l} value={l}>
                                Klasse {l}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
        </fieldset>
    );
}
