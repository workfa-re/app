import styles from "./StaffBadge.module.css";

export function StaffBadge({ compact = false }: { compact?: boolean }) {
    return (
        <span className={styles.badge} title="Offizielles JobBridge-Team">
            <span className={styles.mark} aria-hidden="true" />
            <span>{compact ? <><span className="sr-only">JobBridge-</span>Team</> : "JobBridge-Team"}</span>
        </span>
    );
}
