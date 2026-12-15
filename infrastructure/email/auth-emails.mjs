import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const assetRoot = "https://my.jobbridge.app/brand/email/v1";
const font = "Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif";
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

function primary({ code, action }) {
  // A single text node keeps the entire OTP selectable, including leading zeros.
  const token = code ? `<tr>
            <td class="token${action ? " with-link" : ""}" dir="ltr" style="padding:23px 0 ${action ? 0 : 25}px;font-size:37px;line-height:54px;letter-spacing:.085em;font-weight:580;color:#1645c9;white-space:nowrap;font-variant-numeric:tabular-nums;user-select:all;-webkit-user-select:all">{{ .Token }}</td>
          </tr>` : "";
  if (!action) return token;

  return `${token}<tr>
            <td style="padding:${code ? 0 : 12}px 0 12px">
              <a class="action" href="{{ .ConfirmationURL }}" style="display:inline-block;padding:12px 0;color:#1645c9;font-size:19px;line-height:26px;letter-spacing:-.02em;font-weight:610;text-decoration:underline;text-underline-offset:4px">${action}</a>
            </td>
          </tr>`;
}

export function renderEmail(message) {
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
  <meta name="x-apple-disable-message-reformatting">
  <title>${message.subject}</title>
  <!--[if !mso]><!-->
  <style>
    @font-face { font-family:Geist; font-style:normal; font-weight:100 900; font-display:swap; src:url("${assetRoot}/Geist-Latin.woff2") format("woff2") }
  </style>
  <!--<![endif]-->
  <style>
    :root { color-scheme:light dark; supported-color-schemes:light dark }
    body, table, td, a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100% }
    table { border-spacing:0; mso-table-lspace:0pt; mso-table-rspace:0pt }
    a[x-apple-data-detectors] { color:inherit!important; text-decoration:none!important }
    img { border:none; display:block }
    a:focus-visible { outline:2px solid #1645c9; outline-offset:4px }
    .links a:hover { text-decoration:underline!important; text-underline-offset:3px }
    h1, p { text-wrap:balance }
    .prose strong { font-weight:600; overflow-wrap:anywhere; word-break:break-word }
    @media only screen and (min-width:581px) {
      .gutter { padding:48px 40px 56px!important }
      .title { font-size:40px!important; line-height:46px!important }
      .token { font-size:50px!important; line-height:62px!important }
      .art { width:188px!important }
    }
    .token { user-select:all; -webkit-user-select:all; font-variant-numeric:tabular-nums lining-nums; font-feature-settings:"tnum" 1, "lnum" 1 }
    @media only screen and (max-width:580px) {
      .gutter { padding:18px 26px 34px!important }
      .intro { padding-top:29px!important }
      .title { font-size:34px!important; line-height:39px!important }
      .prose { font-size:17px!important; line-height:26px!important }
      .token { font-size:43px!important; line-height:54px!important; letter-spacing:.075em!important; padding:22px 0 23px!important }
      .token.with-link { padding-bottom:0!important }
      .sign { padding-top:31px!important }
      .art { width:43%!important }
      .links { padding-top:34px!important }
    }
    @media only screen and (max-width:365px) {
      .gutter { padding:12px 20px 24px!important }
      .title { font-size:30px!important; line-height:35px!important }
      .token { font-size:37px!important }
      .sign td { font-size:15px!important; line-height:23px!important }
      .art { width:39%!important }
      .links a { font-size:14px!important }
      .links { padding-top:25px!important }
      .links .gap { padding-right:15px!important }
    }
    @media (prefers-color-scheme:dark) {
      .paper { background-color:#000!important }
      .ink { color:#fafafa!important }
      .prose { color:#e0e0e2!important }
      .links a { color:#bbbbbf!important }
      .token, .action { color:#94b6ff!important }
    }
  </style>
  <!--[if mso]><style>body, table, td, p, a, h1 { font-family:Arial,sans-serif!important }</style><![endif]-->
</head>
<body class="paper" style="margin:0;padding:0;background-color:#fff">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;opacity:0">${message.preview}</div>
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#ffffff" class="paper">
    <tr>
      <td align="center" class="gutter" style="padding:48px 6% 56px">
        <!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" align="center" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;table-layout:fixed;margin:0 auto;text-align:left;overflow-wrap:anywhere;word-break:break-word;font-family:${font}">
          <tr>
            <td align="left">
              <table role="presentation" border="0" cellspacing="0" cellpadding="0" style="margin-left:-10px">
                <tr>
                  <td valign="middle" width="64" style="width:64px">
                    <picture>
                      <source media="(prefers-color-scheme:dark)" srcset="${assetRoot}/glass-dark.png">
                      <img width="64" height="76" src="${assetRoot}/glass.png" alt="" style="display:block;width:64px;height:76px">
                    </picture>
                  </td>
                  <td valign="middle" class="ink" style="font-family:${font};color:#0d233f;font-size:24px;line-height:28px;letter-spacing:-.057em;font-weight:715">JobBridge</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="intro" style="padding:42px 0 0">
              <h1 class="title ink" style="margin:0;color:#0d233f;font-size:32px;line-height:38px;font-weight:650;letter-spacing:-.052em">${message.heading}</h1>
              <p class="prose" style="margin:16px 0 0;font-size:18px;line-height:28px;letter-spacing:-.012em;font-weight:425;color:#304155">${message.body}</p>
            </td>
          </tr>
          ${primary(message)}
          <tr>
            <td style="padding-top:${message.code || message.action ? 0 : 20}px">
              <p class="prose" style="margin:0;color:#304155;font-size:18px;line-height:28px;letter-spacing:-.012em;font-weight:425">${message.notice}</p>
            </td>
          </tr>
          <tr>
            <td class="sign" style="padding-top:38px">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="font-family:${font}">
                <tr>
                  <td class="ink" valign="middle" style="font-size:17px;line-height:26px;letter-spacing:-.015em;font-weight:425;color:#0d233f">Viele Grüße<br><strong style="font-weight:620">Dein JobBridge-Team</strong></td>
                  <td class="art" width="188" valign="middle" align="right" style="width:39%">
                    <picture>
                      <source media="(prefers-color-scheme:dark)" srcset="${assetRoot}/bridge-dark.png">
                      <img src="${assetRoot}/bridge.png" width="188" alt="" style="display:block;width:100%;max-width:188px;height:auto;margin-left:auto">
                    </picture>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="links" style="padding-top:40px;font-size:0;line-height:0">
              <a class="gap" href="mailto:support@jobbridge.team" style="display:inline-block;padding:8px 26px 8px 0;color:#536273;font-size:15px;line-height:24px;font-weight:475;text-decoration:none">Support</a>
              <a class="gap" href="https://my.jobbridge.app/legal/impressum" style="display:inline-block;padding:8px 26px 8px 0;color:#536273;font-size:15px;line-height:24px;font-weight:475;text-decoration:none">Impressum</a>
              <a href="https://my.jobbridge.app/legal/datenschutz" style="display:inline-block;padding:8px 0;color:#536273;font-size:15px;line-height:24px;font-weight:475;text-decoration:none">Datenschutz</a>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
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
