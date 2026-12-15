import { ExpertIcon } from "@/components/experts/ExpertIcon";
import { levels, subjects, subjectIds, scopeLabel, type Scope } from "@/lib/experts";
import styles from "./Experts.module.css";

export function ExpertBadge({ scope }: { scope?: Scope }) {
    return (
        <span className={styles.mark} title="Expertenjob · Fachwissen erforderlich">
            <ExpertIcon />
            <span className="sr-only">Expertenjob · </span>
            <span className={styles.requirement}>{scope ? scopeLabel(scope) : "Nachhilfe"}</span>
        </span>
    );
}

type Selection = { subject: string; level: string };
export function TutorFields({ value, onChange }: { value: Selection; onChange: (value: Selection) => void }) {
    return (
        <fieldset className={styles.tutor}>
            <legend className="sr-only">Anforderungen für die Nachhilfe</legend>
            <ExpertBadge
                scope={
                    value.subject && value.level
                        ? { tutor_subject: value.subject, tutor_level: Number(value.level) }
                        : undefined
                }
            />
            <p>
                {value.subject && value.level
                    ? `Wer sich bewirbt, braucht eine Freigabe für ${scopeLabel({ tutor_subject: value.subject, tutor_level: Number(value.level) })} oder höher.`
                    : "Nur Personen mit einer passenden Freigabe für Fach und Klassenstufe können sich bewerben."}
            </p>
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
