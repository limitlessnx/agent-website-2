"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { attachPropertyVideo, validatePropertyVideo, type PendingPropertyVideo, type VideoSurface } from "@/lib/property-video-client";

export default function PropertyVideoUploader({ propertyId, surface = "dashboard" }: { propertyId: string; surface?: VideoSurface }) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<PendingPropertyVideo | null>(null);
  const router = useRouter();
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function upload() {
    if (busy || !pending.current) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      validatePropertyVideo(pending.current.file);
      await attachPropertyVideo(propertyId, surface, pending.current);
      pending.current = null;
      setSelected(false);
      if (input.current) input.current.value = "";
      setMessage("Video added to this listing.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not attach video.");
    } finally { setBusy(false); }
  }

  return <div className="media-uploader">
    <label className="media-file-control">
      <span>Property video (MP4, up to 16 MB)</span>
      <input ref={input} type="file" accept=".mp4,video/mp4" disabled={busy} onChange={event => {
        const file = event.target.files?.[0];
        pending.current = file ? { file } : null;
        setSelected(Boolean(file));
        setMessage("");
        setError("");
      }} />
    </label>
    <button type="button" disabled={busy || !selected} onClick={upload}>{busy ? "Uploading video…" : "Add video"}</button>
    {message ? <p role="status">{message}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}
