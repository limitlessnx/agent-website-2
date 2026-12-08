import type { Metadata } from "next";
export const metadata: Metadata = { title: "Flux Studio Drive Backups Privacy Policy", description: "How Flux Studio Drive Backups handles Google Drive data.", alternates: { canonical: "/flux-studio/drive-backups/privacy" } };
export default function FluxStudioDriveBackupsPrivacy() {
  return <main style={{ maxWidth: 760, margin: "0 auto", padding: "112px 24px 64px" }}>
    <h1>Flux Studio Drive Backups Privacy Policy</h1>
    <p>This policy applies to the Flux Studio Drive Backups utility operated by Fluxknight.</p>
    <h2>Data we access</h2>
    <p>With your consent, the utility requests the Google Drive per-file scope (<code>drive.file</code>). It is designed to use a private archive folder and the backup files it creates there. Those files can include finished videos, thumbnails, and quality reports. The worker checks relevant file and folder details such as ownership, sharing settings, file size, and file integrity.</p>
    <h2>How we use and store it</h2>
    <p>We use this data only to write, verify, and recover your requested backups. The worker is designed to keep the authorization credential in restricted deployment settings so it can back up files in the background. We do not use Drive data for advertising or to train AI models, sell it, or make it public. Google Drive stores the backups in your account; Flux Studio’s hosting and worker services process the data needed to run and verify the backup.</p>
    <h2>Control and deletion</h2>
    <p>You can revoke access from <a href="https://myaccount.google.com/connections">your Google Account connections</a>. Revoking access stops future backups; it does not delete files already saved in your Drive. You can remove those files in Drive. For questions or help removing connection data held by Flux Studio, use the contact information in <a href="/privacy">Fluxknight’s Privacy Policy</a>.</p>
    <p>Flux Studio Drive Backups’ use and transfer of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
    <p><a href="/flux-studio/drive-backups">Back to Flux Studio Drive Backups</a></p>
  </main>;
}
