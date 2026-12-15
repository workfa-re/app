import { BRAND_EMAIL, BRAND_NAME } from "@/lib/constants";

/** Display stored region names without modifying profiles or business records. */
export function currentBrandLabel(value: string | null | undefined): string {
  return value?.trim().replace(/\b(?:workfare|job[ _-]?bridge)\b/gi, BRAND_NAME) || BRAND_NAME;
}

/** Keep the verified SMTP address and any custom sender name intact. */
export function currentMailSender(from: string): string {
  return from.replace(/^(?:"Workfare"|Workfare)(?=[ \t]*<)/i, BRAND_NAME);
}

/** Link first-party contacts to their Microsoft 365 mailboxes. */
export function currentContactEmail(value: string | null | undefined): string {
  const email = value?.trim();
  if (!email) return BRAND_EMAIL;
  return email.replace(/^([^@\s]+)@(?:workfare\.team|workfa\.re|jobbridge\.(?:app|team))$/i, "$1@jobbridge.team");
}

// Enable only after the dedicated administration service and its access check are available.
export const ADMIN_PORTAL_URL = process.env.NEXT_PUBLIC_JOBBRIDGE_ADMIN_ENABLED === "true"
  ? "https://admin.jobbridge.team" : undefined;
