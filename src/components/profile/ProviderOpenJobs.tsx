"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { getProviderJobs } from "@/app/actions/provider-jobs";
import styles from "./UserProfileModal.module.css";

type Offer = Awaited<ReturnType<typeof getProviderJobs>>["jobs"][number];
const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

export function ProviderOpenJobs({ providerId, preview = false }: { providerId: string; preview?: boolean }) {
    const [jobs, setJobs] = useState<Offer[]>([]);
    const [offset, setOffset] = useState(0);
    const [retry, setRetry] = useState(0);
    const [more, setMore] = useState(false);
    const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

    useEffect(() => {
        let active = true;
        import("@/app/actions/provider-jobs").then(({ getProviderJobs }) => getProviderJobs(providerId, offset)).then(result => {
            if (!active) return;
            setJobs(current => offset === 0 ? result.jobs : [
                ...current, ...result.jobs.filter(job => !current.some(other => other.id === job.id)),
            ]);
            setMore(result.hasMore);
            setState("ready");
        }).catch(() => { if (active) setState("failed"); });
        return () => { active = false; };
    }, [providerId, offset, retry]);

    if (state === "ready" && !jobs.length) return null;
    return <section className={styles.section} aria-label="Aktuelle Jobs">
        <h2>Aktuelle Jobs</h2>
        {jobs.length > 0 && <ul className={styles.offerList}>{jobs.map(job => {
            const summary = <span><strong>{job.title}</strong><small>{[
                    job.wage !== null ? `${euro.format(job.wage)} ${job.fixed ? "pauschal" : "/ Std."}` : "",
                    job.location,
                ].filter(Boolean).join(" · ")}</small></span>;
            return <li key={job.id}>{preview
                ? <div className={styles.offerLink}>{summary}</div>
                : <a href={job.href} className={styles.offerLink}>{summary}<ChevronRight size={17} aria-hidden="true" /></a>}
            </li>;
        })}</ul>}
        {state === "loading" && <p role="status">Jobs werden geladen …</p>}
        {state === "failed" && <button className={styles.offersAction} type="button" onClick={() => {
            setState("loading"); setRetry(value => value + 1);
        }}>Jobs erneut laden</button>}
        {state === "ready" && more && <button className={styles.offersAction} type="button" onClick={() => {
                setState("loading"); setOffset(offset + 10);
            }}>Weitere Jobs</button>}
    </section>;
}
