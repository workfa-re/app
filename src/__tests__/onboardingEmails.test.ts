import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { messages, renderEmail } from "../../infrastructure/email/auth-emails.mjs";
import { BRAND_SUPPORT_EMAIL } from "@/lib/constants";

const bindings = {
  "confirm-sign-up": ["Token"],
  "invite-user": ["SiteURL", "ConfirmationURL"],
  "magic-link": ["Token", "ConfirmationURL"],
  "reset-password": ["ConfirmationURL"],
  "change-email-address": ["Email", "NewEmail", "ConfirmationURL"],
  reauthentication: ["Token"],
  "password-changed": ["Email"],
  "email-address-changed": ["OldEmail", "Email"],
  "phone-number-changed": ["Email", "OldPhone", "Phone"],
};

describe("JobBridge account emails", () => {
  it("covers the active templates and ships the approved email assets", () => {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(bindings).sort());
    for (const file of ["Geist-Latin.woff2", "OFL.txt", "glass.png", "glass-dark.png", "bridge.png", "bridge-dark.png"]) {
      expect(statSync(`public/brand/email/v1/${file}`).size).toBeGreaterThan(0);
    }
  });

  for (const [name, message] of Object.entries(messages)) {
    it(`keeps the expected Supabase variables and contact links for ${name}`, () => {
      const html = renderEmail(message);
      const variables = [...html.matchAll(/{{ \.(\w+) }}/g)].map(match => match[1]);
      expect(variables).toEqual(bindings[name as keyof typeof bindings]);
      expect(message.subject).toContain("JobBridge");
      expect(message.subject).not.toContain("{{");
      expect(html).not.toMatch(/app\.jobbridge\.app|workfa(?:re|\.re)|<script|<form|<button|line-through|58219064|data:(?:font|image)|border-top|border-radius/i);
      expect(html).toContain(">JobBridge</td>");
      expect(html).toContain("Dein JobBridge-Team");
      for (const file of ["Geist-Latin.woff2", "glass.png", "glass-dark.png", "bridge.png", "bridge-dark.png"]) {
        expect(html).toContain(`https://my.jobbridge.app/brand/email/v1/${file}`);
      }
      expect(html).toContain(`href="mailto:${BRAND_SUPPORT_EMAIL}"`);
      for (const page of ["impressum", "datenschutz"]) {
        expect(html).toContain(`href="https://my.jobbridge.app/legal/${page}"`);
      }
      if (variables.includes("ConfirmationURL")) expect(html).toContain('href="{{ .ConfirmationURL }}"');
      if (variables.includes("Token")) {
        expect(html).toMatch(/<td class="token[^"]*" dir="ltr" style="[^"]*">{{ \.Token }}<\/td>/);
        expect(html.match(/<td class="token[^>]*>/)?.[0]).not.toMatch(/bgcolor|background/);
      }
    });
  }

  it.each(["confirm-sign-up", "invite-user"] as const)("checks in the current HTML for %s", name => {
    const source = readFileSync(`infrastructure/email/${name}.html`, "utf8");
    expect(source).toBe(renderEmail(messages[name]));
  });
});
