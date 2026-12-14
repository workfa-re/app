import { BRAND_EMAIL, BRAND_NAME } from "@/lib/constants";

/** Display stored region names without modifying profiles or business records. */
export function currentBrandLabel(value: string | null | undefined): string {
  return value?.trim().replace(/\b(?:workfare|job[ _-]?bridge)\b/gi, BRAND_NAME) || BRAND_NAME;
}

/** Only migrate our own public mailboxes. Personal team addresses stay separate. */
export function currentContactEmail(value: string | null | undefined): string {
  const email = value?.trim();
  if (!email) return BRAND_EMAIL;
  const match = /^([^@\s]+)@(?:workfare\.team|workfa\.re|jobbridge\.(?:app|team))$/i.exec(email);
  if (!match) return email;
  const mailbox = match[1];
  const domain = /^(?:kontakt|support|presse|datenschutz)$/i.test(mailbox) ? "jobbridge.app" : "jobbridge.team";
  return mailbox + "@" + domain;
}

// Enable only after the dedicated administration service and its access check are available.
export const ADMIN_PORTAL_URL = process.env.NEXT_PUBLIC_JOBBRIDGE_ADMIN_ENABLED === "true"
  ? "https://admin.jobbridge.team" : undefined;
