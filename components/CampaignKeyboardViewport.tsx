"use client";

import { useEffect } from "react";

/** Hide only floating campaign chrome while a software keyboard occupies the viewport.
 * Do not lock scrolling, blur inputs, force zoom, or reset any draft state. */
export default function CampaignKeyboardViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const media = window.matchMedia("(max-width: 900px)");
    let frame: number | null = null;
    let baseline = (viewport?.height ?? window.innerHeight) * (viewport?.scale ?? 1);
    let width = window.innerWidth;
    const height = () => (viewport?.height ?? window.innerHeight) * (viewport?.scale ?? 1);
    function update() {
      frame = null;
      const active = document.activeElement;
      const editing = active instanceof HTMLElement &&
        Boolean(active.closest(".campaign-v2, [data-campaign-editor]")) &&
        active.matches("textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=hidden]), [contenteditable=true]");
      const currentHeight = height();
      if (Math.abs(width - window.innerWidth) > 30) {
        width = window.innerWidth;
        baseline = Math.max(currentHeight, window.innerHeight);
      }
      if (!editing) baseline = currentHeight;
      else baseline = Math.max(baseline, currentHeight);
      const keyboard = media.matches && editing && Math.max(baseline, window.innerHeight) - currentHeight > 120;
      if (keyboard) root.dataset.campaignKeyboard = "open";
      else delete root.dataset.campaignKeyboard;
    }
    function schedule() {
      if (frame === null) frame = requestAnimationFrame(update);
    }
    update();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      delete root.dataset.campaignKeyboard;
    };
  }, []);
  return null;
}
