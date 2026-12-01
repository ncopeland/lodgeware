import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { canManageSiteSettings } from "@/lib/roles";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { siteBaseUrl } from "@/lib/site-url";
import { emptyStoredMail, mailSettingsView } from "@/lib/mail-settings";
import { storedMailFromRow } from "@/lib/mail-runtime";
import { saveMailSettings, sendTestMail } from "@/lib/mail-settings-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Email", robots: { index: false, follow: false } };

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MailSettingsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const officer = await getOfficerOrNull();
  if (!officer || !canManageSiteSettings(officer.role)) notFound();
  const lodge = await getLodge();
  const row = await prisma.mailSettings.findUnique({ where: { lodgeId: lodge.id } });
  let siteHost = "localhost";
  try {
    siteHost = new URL(siteBaseUrl()).hostname;
  } catch {
    siteHost = "localhost";
  }
  const view = mailSettingsView(row ? storedMailFromRow(row) : emptyStoredMail(), process.env, siteHost);
  const sp = (await searchParams) || {};
  const ok = first(sp.ok);
  const error = first(sp.error);
  return (
    <>
      <h1>Email</h1>
      <p className="muted">
        Outgoing mail for this lodge. A saved SMTP password is not shown again.
      </p>
      {view.killed === "demo" ? (
        <p className="flash" role="status">
          Demo mode does not send email unless the host sets MAIL_ENABLED=1.
        </p>
      ) : null}
      {view.killed === "host" ? (
        <p className="flash" role="status">
          Mail is turned off on this host (MAIL_DISABLED).
        </p>
      ) : null}
      {ok ? <p className="flash" role="status">{ok}</p> : null}
      {error ? <p className="flash" role="alert">{error}</p> : null}

      <form className="stack" action={saveMailSettings} style={{ marginTop: "1rem" }}>
        <label htmlFor="from-name">
          Sender name
          <input id="from-name" name="fromName" defaultValue={view.fromName} maxLength={120} />
        </label>
        <label htmlFor="from-address">
          Sender address
          {view.fromLocked ? (
            <input id="from-address" value={view.hostFrom} readOnly aria-describedby="from-lock" />
          ) : (
            <input
              id="from-address"
              name="fromAddress"
              defaultValue={view.fromAddress}
              placeholder={view.defaultFrom}
              inputMode="email"
              autoComplete="off"
            />
          )}
          <span className="field-help" id="from-lock">
            {view.fromLocked
              ? "Set by host (CONTACT_FROM)."
              : `Allowed domains: ${view.allowedDomains.join(", ")}. Blank uses ${view.defaultFrom}.`}
          </span>
        </label>
        <label htmlFor="reply-to">
          Reply-To
          <input id="reply-to" name="replyTo" defaultValue={view.replyTo} inputMode="email" autoComplete="off" />
          <span className="field-help">Used for password reset. Contact and petition replies still go to the person who wrote.</span>
        </label>

        <fieldset>
          <legend>Contact recipients</legend>
          {view.recipientsLocked ? (
            <p className="field-help">Set by host (CONTACT_TO): {view.hostTo}</p>
          ) : (
            <>
              <label className="check-row" htmlFor="contact-secretary">
                <input id="contact-secretary" type="checkbox" name="contactSecretary" defaultChecked={view.contactRoles.includes("secretary")} />
                <span>Secretary</span>
              </label>
              <label className="check-row" htmlFor="contact-wm">
                <input id="contact-wm" type="checkbox" name="contactWm" defaultChecked={view.contactRoles.includes("wm")} />
                <span>Worshipful Master</span>
              </label>
              <label htmlFor="contact-extra">
                Other addresses
                <input id="contact-extra" name="contactExtra" defaultValue={view.contactExtra} autoComplete="off" />
              </label>
            </>
          )}
        </fieldset>

        <fieldset>
          <legend>Petition recipients</legend>
          {view.recipientsLocked ? (
            <p className="field-help">Set by host (CONTACT_TO): {view.hostTo}</p>
          ) : (
            <>
              <label className="check-row" htmlFor="petition-secretary">
                <input id="petition-secretary" type="checkbox" name="petitionSecretary" defaultChecked={view.petitionRoles.includes("secretary")} />
                <span>Secretary</span>
              </label>
              <label className="check-row" htmlFor="petition-wm">
                <input id="petition-wm" type="checkbox" name="petitionWm" defaultChecked={view.petitionRoles.includes("wm")} />
                <span>Worshipful Master</span>
              </label>
              <label htmlFor="petition-extra">
                Other addresses
                <input id="petition-extra" name="petitionExtra" defaultValue={view.petitionExtra} autoComplete="off" />
              </label>
            </>
          )}
        </fieldset>

        <fieldset>
          <legend>Transport</legend>
          {view.transportLocked ? (
            <p className="field-help">Set by host ({view.hostTransport || "environment"}).</p>
          ) : (
            <>
              <label className="check-row" htmlFor="transport-sendmail">
                <input id="transport-sendmail" type="radio" name="transport" value="sendmail" defaultChecked={view.transport !== "smtp"} />
                <span>Local sendmail</span>
              </label>
              <label className="check-row" htmlFor="transport-smtp">
                <input id="transport-smtp" type="radio" name="transport" value="smtp" defaultChecked={view.transport === "smtp"} />
                <span>SMTP</span>
              </label>
              <label htmlFor="smtp-host">
                SMTP host
                <input id="smtp-host" name="smtpHost" defaultValue={view.smtpHost} autoComplete="off" />
              </label>
              <label htmlFor="smtp-port">
                Port
                <input id="smtp-port" name="smtpPort" inputMode="numeric" defaultValue={String(view.smtpPort)} />
              </label>
              <label className="check-row" htmlFor="smtp-secure">
                <input id="smtp-secure" type="checkbox" name="smtpSecure" defaultChecked={view.smtpSecure} />
                <span>TLS</span>
              </label>
              <label htmlFor="smtp-user">
                Username
                <input id="smtp-user" name="smtpUser" defaultValue={view.smtpUser} autoComplete="off" />
              </label>
              <label htmlFor="smtp-password">
                Password
                <input id="smtp-password" name="smtpPassword" type="password" autoComplete="new-password" defaultValue="" />
                <span className="field-help">
                  {view.smtpPasswordSet ? "A password is saved. Leave this blank to keep it." : "No password is saved."}
                </span>
              </label>
              {view.smtpPasswordSet ? (
                <label className="check-row" htmlFor="clear-password">
                  <input id="clear-password" type="checkbox" name="clearSmtpPassword" />
                  <span>Remove the saved password</span>
                </label>
              ) : null}
            </>
          )}
        </fieldset>
        <button type="submit">Save email settings</button>
      </form>

      <form action={sendTestMail} style={{ marginTop: "1rem" }}>
        <button type="submit">Send test email</button>
        <p className="field-help">Sends to {officer.email} using the saved settings.</p>
      </form>
    </>
  );
}
