/** The hand-drawn award, with a heavier outline for small sizes. */
export function ExpertIcon({ size = 23 }: { size?: number }) {
    return (
        <svg
            aria-hidden="true"
            width={size}
            height={size}
            viewBox="11 0 134 165"
            fill="none"
            stroke="#1546b9"
            strokeWidth="6.4"
            strokeLinejoin="round"
            strokeLinecap="round"
        >
            <path fill="#c9dfff" d="M50 81q-4 25-26 62l21-5 7 18 29-60 13 58 16-19 19 9-21-71Z" />
            <path d="m36 139 20-40m46 42-11-45m26 37-12-36" />
            <path
                fill="#f1f7ff"
                d="M64 17c10-14 18-12 25 0 14-7 23-1 24 11 15-1 19 11 15 19 14 7 11 21 1 24 4 15-4 22-16 22-2 16-15 19-24 13-9 12-23 10-28-3-13 6-24-2-22-15-16-3-19-14-12-23-13-8-10-23 3-26-2-13 10-20 19-16 4-10 9-11 15-6Z"
            />
            <path d="M75 26c19-2 39 13 38 33-1 26-24 41-44 35-36-7-39-63 6-68ZM78 40l6 13 16 2-12 11 2 16-15-9-14 6 3-14-11-13 17 1Z" />
        </svg>
    );
}
