import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, ChevronRight } from "lucide-react";
import type { Expertise } from "@/lib/experts";
import { expertPath, subjects } from "@/lib/experts";
import styles from "./Experts.module.css";

export function ExpertEntry({ data, className }: { data: Expertise; className?: string }) {
    const earned = [...new Set(data.requests?.filter((r) => r.active).map((r) => subjects[r.subject]))];
    const review = data.requests?.some((r) => r.status === "needs_info" || r.callAt);
    const pending = data.requests?.some((r) => r.status === "reviewing" || r.status === "open");
    return (
        <Link href={expertPath()} className={className ?? styles.entry}>
            <Image src="/illustrations/auszeichnung.svg" unoptimized alt="" width="68" height="72" />
            <span>
                <strong>Expertenbereich {earned.length > 0 && <BadgeCheck size={18} />}</strong>
                <span>
                    {review
                        ? "Es gibt eine Rückmeldung"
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
