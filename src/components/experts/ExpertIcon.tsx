/** JobBridge-Fachauszeichnung, with a folded blue ribbon and a gold star. */
export function ExpertIcon({ size = 21 }: { size?: number }) {
    return (
        <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" strokeLinejoin="round">
            <path
                d="M7.8 12.5 4.7 22l4.4-1.6 2 2.4L13 14m3.3-1.6 3.1 9.5-4.1-1.6-2.2 2.3L11 14"
                fill="#326CEA"
                stroke="#164EBB"
                strokeWidth="1.1"
            />
            <circle cx="12" cy="9.4" r="8" fill="#FFDA7D" stroke="#AF650C" strokeWidth="1.3" />
            <path
                d="m12 4.5 1.65 3.23 3.48.5-2.52 2.52.6 3.49L12 12.58l-3.18 1.66.58-3.49-2.55-2.52 3.52-.5Z"
                fill="#814508"
            />
        </svg>
    );
}
