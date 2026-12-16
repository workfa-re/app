import { ExpertIcon } from "@/components/experts/ExpertIcon";
import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Expertise } from "@/lib/experts";
import { expertPath, subjects } from "@/lib/experts";
import styles from "./Experts.module.css";

export function ExpertEntry({ data, className }: { data: Expertise; className?: string }) {
    const earned = [...new Set(data.requests?.filter((r) => r.active).map((r) => subjects[r.subject]))];
    const meeting = data.requests
        ?.filter((r) => r.callAt && !r.expired && !r.attended && r.status === "reviewing")
        .sort((a, b) => Date.parse(a.callAt!) - Date.parse(b.callAt!))[0];
    const question = data.requests?.find((r) => r.status === "needs_info");
    const pending = data.requests?.some((r) => r.status === "reviewing" || r.status === "open");
    return (
        <Link href={expertPath()} className={className ?? styles.entry}>
            <Image src="/illustrations/auszeichnung.svg" unoptimized alt="" width="68" height="72" />
            <span>
                <strong>Expertenbereich {earned.length > 0 && <ExpertIcon />}</strong>
                <span>
                    {meeting?.callAt
                        ? `${subjects[meeting.subject]} · ${new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date(meeting.callAt))} Uhr (Berlin)`
                        : question
                          ? `Rückfrage zu ${subjects[question.subject]}`
                          : pending
                            ? "Dein Antrag wird geprüft"
                            : earned.length
                              ? earned.join(" · ")
                              : "Fächer und Nachweise"}
                </span>
            </span>
            <ChevronRight size={20} aria-hidden="true" />
        </Link>
    );
}
