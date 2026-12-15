import "server-only";
import { codeLetter, receiptLetter, requestLetter } from "./family-mail";
import type { FamilyItem } from "./family-requests";
import nodemailer from "nodemailer";
import { currentMailSender } from "@/lib/brand-compat";

/** Explicit transactional SMTP configuration, never an Auth-admin account workaround. */
export function guardianMailConfigured() {
    if (process.env.WORKFARE_DEMO_ENABLED === "true") return false;
    try { guardianSmtpOptions(); return true; } catch { return false; }
}

function guardianSmtpOptions() {
    const url = new URL(process.env.WORKFARE_GUARDIAN_SMTP_URL!);
    const from = process.env.WORKFARE_GUARDIAN_MAIL_FROM || "";
    if (!["smtp:", "smtps:"].includes(url.protocol) || (url.pathname && url.pathname !== "/") || url.search || url.hash || !url.hostname || !url.username || !url.password
        || !from || from.length > 320 || /[\r\n]/.test(from)) throw new Error("mail_configuration");
    return {
        host: url.hostname, port: Number(url.port || (url.protocol === "smtps:" ? 465 : 587)), secure: url.protocol === "smtps:",
        ...(url.username ? { auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } } : {}),
        connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 10_000, requireTLS: true,
        tls: { minVersion: "TLSv1.2" },
    } as const;
}
function guardianTransport() { return nodemailer.createTransport(guardianSmtpOptions()); }

async function deliver(email: string, letter: ReturnType<typeof codeLetter>) {
    if (!guardianMailConfigured()) throw new Error("mail_unavailable");
    const transport = guardianTransport();
    try {
        await transport.sendMail({
            from: currentMailSender(process.env.WORKFARE_GUARDIAN_MAIL_FROM || ""),
            to: email, ...letter,
            disableFileAccess: true, disableUrlAccess: true,
            headers: { "X-Mailgun-Track": "no", "X-Mailgun-Track-Clicks": "no", "X-Mailgun-Track-Opens": "no" },
        });
    } finally { transport.close(); }
}

export async function sendGuardianCode(email: string, code: string) {
    return deliver(email, codeLetter(code));
}
export async function sendGuardianReceipt(email: string, receiptUrl: string) {
    return deliver(email, receiptLetter(receiptUrl));
}
export async function sendGuardianLinkedReceipt(email: string, childName: string | null, receiptUrl: string, familyUrl: string) {
    return deliver(email, receiptLetter(receiptUrl, { childName, familyUrl }));
}
export async function sendFamilyRequest(email: string, item: FamilyItem, familyUrl: string) {
    return deliver(email, requestLetter(item, familyUrl));
}
