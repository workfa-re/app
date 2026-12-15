/** Same trusted, pre-escaped HTML slots for Auth templates and family mail. */
export function renderEmail(message: {
    subject: string; preview: string; heading: string; body: string; notice: string;
    detail?: string; code?: boolean; tokenValue?: string; action?: string; href?: string;
}): string;
