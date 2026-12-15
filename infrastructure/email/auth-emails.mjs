import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { renderEmail } from "../../src/lib/mail-layout.mjs";
export { renderEmail };

const security = "Wenn du das nicht warst, melde dich bitte sofort bei unserem Support.";

export const messages = {
  "confirm-sign-up": {
    subject: "Dein Bestätigungscode für JobBridge",
    preview: "Bestätige deine E-Mail-Adresse, um dein JobBridge-Konto einzurichten.",
    heading: "E-Mail bestätigen",
    body: 'Willkommen bei JobBridge! Gib diesen Code ein, um deine <span style="white-space:nowrap">E-Mail-Adresse</span> zu bestätigen.',
    code: true,
    notice: 'Teile den Code mit niemandem. Wenn du dich nicht registriert hast, kannst du diese <span style="white-space:nowrap">E-Mail</span> ignorieren.',
  },
  "invite-user": {
    subject: "Deine Einladung zu JobBridge",
    preview: "Nimm deine Einladung an und richte dein Konto ein.",
    heading: "Willkommen bei JobBridge",
    body: "Du wurdest zu JobBridge eingeladen. Nimm die Einladung an, um dein Konto auf {{ .SiteURL }} einzurichten.",
    action: "Einladung annehmen",
    notice: "Du hast keine Einladung erwartet? Dann kannst du diese E-Mail ignorieren.",
  },
  "magic-link": {
    subject: "Deine Anmeldung bei JobBridge",
    preview: "Mit deinem persönlichen Code oder Link kannst du dich anmelden.",
    heading: "Bei JobBridge anmelden",
    body: "Gib diesen Code dort ein, wo du deine Anmeldung gestartet hast.",
    code: true,
    action: "Alternativ per Link anmelden",
    notice: "Teile weder den Code noch den Link. Wenn du die Anmeldung nicht gestartet hast, kannst du diese E-Mail ignorieren.",
  },
  "change-email-address": {
    subject: "Neue E-Mail-Adresse für JobBridge bestätigen",
    preview: "Bestätige die Änderung deiner E-Mail-Adresse.",
    heading: "Neue E-Mail-Adresse bestätigen",
    body: "Du möchtest die E-Mail-Adresse deines JobBridge-Kontos von <strong>{{ .Email }}</strong> in <strong>{{ .NewEmail }}</strong> ändern.",
    action: "Änderung bestätigen",
    notice: "Du hast diese Änderung nicht angefordert? Öffne den Link nicht und melde dich bei unserem Support.",
  },
  "reset-password": {
    subject: "Dein Passwort für JobBridge zurücksetzen",
    preview: "Über den persönlichen Link kannst du ein neues Passwort festlegen.",
    heading: "Passwort zurücksetzen",
    body: "Du hast ein neues Passwort für dein JobBridge-Konto angefordert. Hier kannst du es festlegen.",
    action: "Neues Passwort festlegen",
    notice: "Du hast das nicht angefordert? Ignoriere diese E-Mail. Dein bisheriges Passwort bleibt gültig.",
  },
  reauthentication: {
    subject: "Dein Sicherheitscode für JobBridge",
    preview: "Bestätige, dass du die Änderung selbst angefordert hast.",
    heading: "Identität bestätigen",
    body: "Gib diesen Code bei JobBridge ein, um die Änderung an deinem Konto zu bestätigen.",
    code: true,
    notice: "Gib den Code nicht weiter. Wenn du die Änderung nicht angefordert hast, melde dich bitte bei unserem Support.",
  },
  "password-changed": {
    subject: "Dein JobBridge-Passwort wurde geändert",
    preview: "Bitte prüfe, ob du das Passwort selbst geändert hast.",
    heading: "Passwort geändert",
    body: "Das Passwort für dein JobBridge-Konto mit der E-Mail-Adresse <strong>{{ .Email }}</strong> wurde geändert.",
    notice: security,
  },
  "email-address-changed": {
    subject: "Deine E-Mail-Adresse bei JobBridge wurde geändert",
    preview: "Die E-Mail-Adresse für dein Konto hat sich geändert.",
    heading: "E-Mail-Adresse geändert",
    body: "Die E-Mail-Adresse deines JobBridge-Kontos wurde von <strong>{{ .OldEmail }}</strong> in <strong>{{ .Email }}</strong> geändert.",
    notice: security,
  },
  "phone-number-changed": {
    subject: "Deine Telefonnummer bei JobBridge wurde geändert",
    preview: "Die Telefonnummer für dein Konto hat sich geändert.",
    heading: "Telefonnummer geändert",
    body: "Die Telefonnummer für dein JobBridge-Konto <strong>{{ .Email }}</strong> wurde von <strong>{{ .OldPhone }}</strong> in <strong>{{ .Phone }}</strong> geändert.",
    notice: security,
  },
};

// This generates static templates only. Publishing is a separate dashboard operation.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error("Bitte einen Ausgabeordner angeben.");
  const output = resolve(process.argv[2]);
  mkdirSync(output, { recursive: true });
  const subjects = {};
  for (const [name, message] of Object.entries(messages)) {
    const file = `${name}.html`;
    subjects[file] = message.subject;
    writeFileSync(resolve(output, file), renderEmail(message));
  }
  writeFileSync(resolve(output, "subjects.json"), JSON.stringify(subjects, null, 2) + "\n");
}
