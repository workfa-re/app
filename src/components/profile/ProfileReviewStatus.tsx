import { Star } from "lucide-react";
import styles from "./ProfileReviewStatus.module.css";

export function ProfileReviewStatus() {
    return <p className={styles.status}><Star size={15} strokeWidth={1.6} aria-hidden="true" />Noch keine öffentlichen Bewertungen</p>;
}
