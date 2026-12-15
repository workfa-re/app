import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const support = '<a class="link" style="color:#1645c9;text-decoration:underline" href="mailto:support@jobbridge.team">support@jobbridge.team</a>';
const security = "Wenn du das nicht warst, melde dich bitte sofort bei unserem Support.";

export const messages = {
  "confirm-sign-up": {
    subject: "Dein Bestätigungscode für JobBridge",
    preview: "Bestätige deine E-Mail-Adresse, um dein Konto einzurichten.",
    heading: "E-Mail bestätigen",
    body: "Willkommen bei JobBridge! Gib diesen Code bei der Registrierung ein, um deine E-Mail-Adresse zu bestätigen.",
    code: true,
    note: "Der Code gilt nur einmal. Nutze den zuletzt angeforderten Code und gib ihn nicht weiter.",
    notice: "Du hast dich nicht registriert? Dann kannst du diese E-Mail ignorieren.",
  },
  "invite-user": {
    subject: "Deine Einladung zu JobBridge",
    preview: "Nimm deine Einladung an und richte dein Konto ein.",
    heading: "Willkommen bei JobBridge",
    body: "Du hast eine Einladung zu JobBridge erhalten. Nimm sie an, um dein Konto auf {{ .SiteURL }} einzurichten.",
    action: "Einladung annehmen",
    notice: "Du hast keine Einladung erwartet? Dann kannst du diese E-Mail ignorieren.",
  },
  "magic-link": {
    subject: "Deine Anmeldung bei JobBridge",
    preview: "Mit deinem persönlichen Code oder Link kannst du dich anmelden.",
    heading: "Bei JobBridge anmelden",
    body: "Gib diesen Code dort ein, wo du deine Anmeldung gestartet hast.",
    code: true,
    note: 'Du kannst dich auch <a class="link" style="color:#1645c9;text-decoration:underline" href="{{ .ConfirmationURL }}">über diesen Link anmelden</a>. Verwende nur eine der beiden Möglichkeiten.',
    notice: "Du hast dich nicht angemeldet? Ignoriere diese E-Mail. Gib den Code und den Link an niemanden weiter.",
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
    body: "Du hast ein neues Passwort für dein JobBridge-Konto angefordert. Über diesen Link kannst du es festlegen.",
    action: "Neues Passwort festlegen",
    notice: "Du hast das nicht angefordert? Ignoriere diese E-Mail. Dein bisheriges Passwort bleibt gültig.",
  },
  reauthentication: {
    subject: "Dein Sicherheitscode für JobBridge",
    preview: "Bestätige, dass du die Änderung selbst angefordert hast.",
    heading: "Identität bestätigen",
    body: "Gib diesen Code bei JobBridge ein, um die Änderung an deinem Konto zu bestätigen.",
    code: true,
    note: "Teile diesen Code mit niemandem. Auch unser Support fragt dich nie danach.",
    notice: "Du hast keine Änderung angefordert? Verwende den Code nicht und melde dich bei unserem Support.",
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

function primary(message) {
  if (message.code) {
    // One uninterrupted text node for copy, paste and automatic code suggestions.
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px">
      <tr><td class="code" align="center" dir="ltr" bgcolor="#eef3ff" style="padding:20px 0 20px 6px;border-radius:16px;color:#1645c9;font-size:36px;font-weight:700;letter-spacing:6px;line-height:44px;font-variant-numeric:tabular-nums;white-space:nowrap;user-select:all">{{ .Token }}</td></tr>
    </table>`;
  }
  if (!message.action) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px">
    <tr><td class="button" bgcolor="#1645c9" style="border-radius:28px;mso-padding-alt:15px 24px">
      <a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:15px 24px;font-size:16px;font-weight:600;line-height:22px;text-decoration:none;color:#ffffff">${message.action}</a>
    </td></tr>
  </table>`;
}

export function renderEmail(message) {
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no">
  <title>${message.subject}</title>
  <style>
    body, table, td, a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100% }
    table { border-spacing:0; mso-table-lspace:0pt; mso-table-rspace:0pt }
    a[x-apple-data-detectors] { color:inherit!important; text-decoration:none!important }
    @media only screen and (max-width:540px) {
      .pad { padding:18px 10px!important }
      .content { padding:26px 20px!important }
      .code { font-size:29px!important; line-height:38px!important; padding:16px 0 16px 4px!important; letter-spacing:4px!important }
      .headline { font-size:27px!important; line-height:32px!important; margin-top:28px!important }
    }
    @media (prefers-color-scheme:dark) {
      .paper { background-color:#000000!important }
      .panel { background-color:#141414!important; border-color:#303030!important }
      .ink { color:#ffffff!important }
      .copy { color:#d5d5d7!important }
      .muted { color:#bcbcbf!important }
      .code { background-color:#262626!important; color:#ffffff!important }
      .link { color:#9bbaff!important }
      .foot { border-color:#363636!important }
      .button { background-color:#ffffff!important }
      .button a { color:#101010!important }
    }
  </style>
</head>
<body class="paper" style="margin:0;padding:0;background:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;opacity:0">${message.preview}</div>
  <table role="presentation" class="paper" bgcolor="#f6f7f9" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr><td class="pad" align="center" style="padding:36px 16px">
      <!--[if mso]><table role="presentation" width="544" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:544px;table-layout:fixed">
        <tr><td class="panel content" bgcolor="#ffffff" align="left" style="padding:36px 38px;border:1px solid #e8e9ed;border-radius:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;overflow-wrap:anywhere;word-break:break-word">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td width="38" height="38" bgcolor="#1645c9" align="center" valign="middle" style="width:38px;height:38px;border-radius:50%">
                <img src="https://my.jobbridge.app/brand/jobbridge-mark-compact.png" alt="" width="26" height="16" style="display:block;border:0">
              </td>
              <td class="ink" style="padding-left:10px;font-size:23px;letter-spacing:-1px;line-height:28px;font-weight:700;color:#111111">JobBridge</td>
            </tr>
          </table>
          <h1 class="ink headline" style="margin:36px 0 12px;color:#111111;font-size:32px;line-height:37px;letter-spacing:-1.1px;font-weight:700">${message.heading}</h1>
          <p class="copy" style="margin:0;color:#353538;font-size:16px;line-height:25px">${message.body}</p>
          ${primary(message)}
          ${message.note ? `<p class="muted" style="margin:16px 0 0;color:#59595e;font-size:14px;line-height:21px">${message.note}</p>` : ""}
          <div class="foot" style="margin-top:28px;border-top:1px solid #e4e5e9;padding-top:22px">
            <p class="copy" style="margin:0;color:#404043;font-size:14px;line-height:22px">${message.notice}</p>
            <p class="copy" style="margin:12px 0 0;color:#404043;font-size:14px;line-height:22px">JobBridge Support &nbsp;${support}</p>
          </div>
        </td></tr>
        <tr><td class="muted" align="center" style="padding:20px 6px 0;font-size:13px;line-height:22px;color:#606065">
          <a class="muted" href="https://jobbridge.app/" style="color:#606065;text-decoration:none;font-weight:600">JobBridge</a>
          &nbsp;·&nbsp; <a class="muted" href="https://my.jobbridge.app/legal/impressum" style="color:#606065;text-decoration:underline">Impressum</a>
          &nbsp;·&nbsp; <a class="muted" href="https://my.jobbridge.app/legal/datenschutz" style="color:#606065;text-decoration:underline">Datenschutz</a>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>
`.replace(/^ +$/gm, "");
}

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
