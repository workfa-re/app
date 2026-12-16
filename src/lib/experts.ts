export const subjects = {
    math: "Mathematik",
    german: "Deutsch",
    english: "Englisch",
    french: "Französisch",
    spanish: "Spanisch",
    latin: "Latein",
    biology: "Biologie",
    chemistry: "Chemie",
    physics: "Physik",
    informatics: "Informatik",
    history: "Geschichte",
    geography: "Erdkunde",
    politics: "Politik",
    economics: "Wirtschaft",
    music: "Musik",
    art: "Kunst",
} as const;
export type Subject = keyof typeof subjects;
export const subjectIds = Object.keys(subjects) as Subject[];
export const levels = Array.from({ length: 13 }, (_, i) => i + 1);
export const isSubject = (value: unknown): value is Subject =>
    typeof value === "string" && Object.hasOwn(subjects, value);

export type ExpertRequest = {
    id: string;
    subject: Subject;
    method: "call" | "manual" | "certificate";
    status: "open" | "reviewing" | "approved" | "needs_info" | "rejected";
    level: number | null;
    requested: number | null;
    until: string | null;
    grantedOn?: string | null;
    active: boolean;
    callAt: string | null;
    booking?: "scheduled" | "confirmed" | "reschedule" | "cancelled" | "missed" | null;
    meetingId?: string | null;
    proposalAt?: string | null;
    attended?: boolean;
    expired?: boolean | null;
    withdrawn?: boolean;
    createdAt?: string;
    feedback: string | null;
};
export type Expertise =
    | { requests: ExpertRequest[]; canSubmit: boolean; error?: never }
    | { error: string; requests?: never; canSubmit?: never };
export type Scope = { tutor_subject?: string | null; tutor_level?: number | null };
export function readScope(form: FormData) {
    const subject = form.get("tutor_subject"),
        level = Number(form.get("tutor_level"));
    return isSubject(subject) && levels.includes(level) ? { tutor_subject: subject, tutor_level: level } : null;
}
export function allows({ tutor_subject, tutor_level }: Scope, records: ExpertRequest[] = []) {
    return (
        !!tutor_level &&
        records.some((r) => r.active && r.subject === tutor_subject && (r.level ?? 0) >= tutor_level)
    );
}
export function scopeLabel({ tutor_subject, tutor_level }: Scope) {
    return isSubject(tutor_subject) && tutor_level
        ? `${subjects[tutor_subject]} · Klasse ${tutor_level}`
        : "Nachhilfe";
}
export function expertPath({ tutor_subject, tutor_level }: Scope = {}) {
    const base = "/app-home/profile/experts";
    return isSubject(tutor_subject) ? `${base}?subject=${tutor_subject}&level=${tutor_level ?? ""}` : base;
}
