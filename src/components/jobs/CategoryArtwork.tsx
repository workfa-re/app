"use client";

import { useState } from "react";
import { getCategoryById } from "@/lib/constants/jobCategories";
import styles from "./CategoryArtwork.module.css";

interface CategoryArtworkProps {
    categoryId?: string | null;
    previewImageUrl?: string | null;
    className?: string;
}

export function CategoryArtwork({ categoryId, previewImageUrl, className = "" }: CategoryArtworkProps) {
    const category = getCategoryById(categoryId) ?? getCategoryById("other")!;
    const CategoryIcon = category.icon;
    const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(() => new Set());
    const photo = previewImageUrl && !failedSources.has(previewImageUrl) ? previewImageUrl : null;
    const drawing = `/illustrations/categories/${category.id}.svg`;
    const still = failedSources.has(drawing) ? null : drawing;
    const markFailed = (source: string) => setFailedSources(current => new Set(current).add(source));
    const symbol = (compact = false) => still ? <picture className={styles.symbol}>
        <img src={still} alt="" loading="lazy" decoding="async" width={128} height={128}
            onError={() => markFailed(still)} />
    </picture> : <CategoryIcon size={compact ? 16 : 32} strokeWidth={1.45} aria-hidden="true" />;

    return <span className={`${styles.artwork} ${className}`} data-photo={Boolean(photo) || undefined}
        role="img" aria-label={photo ? `Foto zur Aufgabe · ${category.label}` : category.label}>
        <span className={styles.visual} aria-hidden="true">
            {photo ? <img className={styles.photo} src={photo} alt="" loading="lazy" decoding="async" width={128} height={128}
                onError={() => markFailed(photo)} /> : symbol()}
        </span>
        {photo ? <span className={styles.badge} aria-hidden="true">{symbol(true)}</span> : null}
    </span>;
}
