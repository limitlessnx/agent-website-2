import type { Metadata } from "next";
export const metadata: Metadata = { title: "Flux Studio Drive Backups", description: "Private Google Drive backups for Flux Studio exports.", alternates: { canonical: "/flux-studio/drive-backups" } };
export default function FluxStudioDriveBackups() {
  return <main style={{ maxWidth: 760, margin: "0 auto", padding: "112px 24px 64px" }}>
    <h1>Flux Studio Drive Backups</h1>
    <p>A Fluxknight utility for saving finished Flux Studio video exports and their accompanying files in the channel owner’s private Google Drive archive.</p>
    <h2>Why we ask for Google Drive access</h2>
    <p>The backup worker needs your permission to create an archive folder, save approved backup files, and read them back to check that the upload is intact. With your consent, it can do this in the background without your browser being open.</p>
    <p>The app requests Google’s per-file permission, not access to browse your entire Drive. This connection does not publish to YouTube or change your YouTube account.</p>
    <p><a href="/flux-studio/drive-backups/privacy">Read the Flux Studio Drive Backups Privacy Policy</a>.</p>
  </main>;
}
