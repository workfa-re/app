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

// A temporary SMTP rejection or a failed connection before DATA cannot have
// queued a message. Never replay a message on an ambiguous final response.
function safeToRetry(error: unknown) {
    if (!error || typeof error !== "object") return false;
    const { responseCode, command, code } = error as { responseCode?: number; command?: string; code?: string };
    if (typeof responseCode === "number") return responseCode >= 400 && responseCode < 500;
    return command === "CONN" && ["ETIMEDOUT", "ECONNECTION", "ECONNREFUSED", "EDNS"].includes(code ?? "");
}

export async function deliver(
    email: string,
    letter: ReturnType<typeof codeLetter>,
    messageId?: string,
    team?: { award?: Buffer },
) {
    if (!guardianMailConfigured()) throw new Error("mail_unavailable");
    const start = Date.now();
    for (let attempt = 0; ; attempt++) {
        const transport = guardianTransport();
        try {
            const sender = currentMailSender(process.env.WORKFARE_GUARDIAN_MAIL_FROM || "");
            const info = await transport.sendMail({
                from: team ? { name: "JobBridge-Team", address: sender.match(/<([^<>]+)>\s*$/)?.[1] ?? sender } : sender,
                ...(team ? { replyTo: "support@jobbridge.team" } : {}),
                ...(team?.award ? {
                    attachments: [{
                        content: team.award,
                        cid: "award@jobbridge.team",
                        contentType: "image/png",
                        contentDisposition: "inline" as const,
                    }],
                } : {}),
                to: email, subject: letter.subject, text: letter.text, html: letter.html,
                ...(messageId ? { messageId } : {}),
                disableFileAccess: true, disableUrlAccess: true,
                headers: { "X-Mailgun-Track": "no", "X-Mailgun-Track-Clicks": "no", "X-Mailgun-Track-Opens": "no" },
            });
            const address = info.accepted?.[0];
            if (info.accepted?.length !== 1 || info.rejected?.length || typeof address !== "string" || address.toLowerCase() !== email.toLowerCase()) {
                throw new Error("mail_not_accepted");
            }
            return;
        } catch (error) {
            if (attempt || Date.now() - start > 5500 || !safeToRetry(error)) throw error;
        } finally { transport.close(); }
        await new Promise(resolve => setTimeout(resolve, 400));
    }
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
