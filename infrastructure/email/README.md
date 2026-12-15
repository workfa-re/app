# JobBridge account emails

On 2026-12-15 the Supabase Auth sender name was changed to **JobBridge**.
All six authentication templates and the three enabled security notifications
(password, email and phone changes) were saved and reloaded to verify the
subjects and HTML. The other notification switches were left unchanged.

## Shared design

The registration email defines the layout for all nine messages. The sender
name, headings, code and links remain readable with remote content disabled.
Codes stay in one text node. Link-based actions use the existing Supabase URL.

The website's glass mark and bridge illustration have light and dark PNG
versions in `public/brand/email/v1/`. The directory also includes the website's
Geist Latin font and its license. Mail readers can fall back to the light
images and system fonts. The font has a public cross-origin header scoped to
that file. Deploy and verify assets on `my.jobbridge.app` before updating Auth.
Keep old URLs available for existing messages when adding new versions.

## Updating the templates

Edit `auth-emails.mjs` and run the following from the repository root.

```sh
out=$(mktemp -d)
node infrastructure/email/auth-emails.mjs "$out"
cp "$out/confirm-sign-up.html" "$out/invite-user.html" infrastructure/email/
npm test -- src/__tests__/onboardingEmails.test.ts
```

The generator writes nine HTML files and a matching `subjects.json`. Keep
the two checked-in examples in sync. Preview each changed message using
sample data, including a narrow screen and dark mode. Keep the Supabase
placeholders intact. Signup uses `{{ .Token }}` for code entry in the app.
Invitations use `{{ .SiteURL }}` and `{{ .ConfirmationURL }}`.

Publish the subject and HTML separately in Supabase Auth under Email Templates.
Reload the saved version and compare it with the generated files. Deploying
the web app leaves the dashboard settings unchanged.

## App links

Use `https://my.jobbridge.app` for the production Supabase Site URL, Auth
callbacks, and all app links in HTML and plain text. Keep the Supabase
verification placeholders, which include the one-time token and redirect.
For compatibility with previously issued links see the
[domain migration notes](../../docs/operations/jobbridge-domain.md).

## Family notifications

The application and the Auth generator use the same HTML layout in
`src/lib/mail-layout.mjs`. Edit the family copy in `src/lib/guardian/family-mail.ts`.
The server sends HTML and text over the existing private SMTP connection.
A personal consent receipt keeps its fragment. Tutoring notifications carry
only a link to the authenticated family area. Opening an email or its link
never commits a spending decision. No family templates need to be pasted
into Supabase Auth.

## Transport

Supabase Auth uses `JobBridge <anmeldung@m.workfa.re>` and a dedicated
SMTP account on the verified EU Mailgun domain `m.workfa.re` with STARTTLS
on `smtp.eu.mailgun.org:587`. The application uses a separate SMTP account
for parental permissions and membership receipts with `freigabe@m.workfa.re`.
Both logins were verified during the October migration. Keep credentials
private and preserve sender addresses when changing the display name.

## October 2026 delivery history

A separately authorized operator delivery test initially failed permanently
with `4.1.8 Sender address rejected: Domain not found`. The new subdomain had
no MX records. Only `m.workfa.re` received the two EU Mailgun MX records,
`mxa.eu.mailgun.org` and `mxb.eu.mailgun.org`, both priority 10. Authoritative,
Cloudflare and Google DNS returned both records. The apex Microsoft 365 MX
and other application records were preserved. Retrying that failed diagnostic
with the same Message-ID produced Mailgun `Delivered` and recipient-server
response `2.0.0` on 2026-10-24 at 20:34 Europe/Berlin. That diagnostic only
verified acceptance by the recipient server.
