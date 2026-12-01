"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, Loader2, Mic, Send, X } from "@/components/admin/ServerIcons";
import LeoLauncher from "@/components/leo/LeoLauncher";
import LeoActionCenter from "@/components/leo/LeoActionCenter";
import { useChatViewport } from "@/components/leo/useChatViewport";
import { useLeoConversation } from "@/components/leo/LeoConversationContext";
import LeoRealtimeVoice from "@/components/leo/LeoRealtimeVoice";

export default function TenantLeoFloatingButton({ referenceStyle = false }: { referenceStyle?: boolean } = {}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const viewportRef = useChatViewport(open);
  const [voice, setVoice] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const { sessionId, messages, busy, error, toolCalls, sendMessage, setSessionId, appendTranscript } = useLeoConversation();
  const [, section, resource] = pathname.split("/");
  const pageContext = { pathname, section: section || "overview", resourceType: resource || section || "portal" };

  useEffect(() => {
    if (!open || voice) return;
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
    else viewportRef.current?.focus({ preventScroll: true });
  }, [open, voice, viewportRef]);

  useEffect(() => {
    const panel = log.current;
    if (open && panel) panel.scrollTop = panel.scrollHeight;
  }, [open, messages, toolCalls, busy]);

  const close = useCallback(() => {
    setVoice(false);
    setOpen(false);
    launcher.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, close]);

  return <>
    {referenceStyle ? <LeoLauncher buttonRef={launcher} open={open} controls={open ? "tenant-leo-chat" : undefined} onClick={() => open ? close() : setOpen(true)}><Bot size={17}/></LeoLauncher> : <button ref={launcher} type="button" className={`leo-launcher ${pathname === "/portal/campaigns" ? "leo-campaign-launcher" : ""} fixed bottom-6 right-6 z-[120] flex h-12 items-center gap-2 rounded-full border border-violet-300/30 bg-slate-950 px-4 text-sm font-semibold text-white shadow-2xl`} aria-expanded={open} aria-controls={open ? "tenant-leo-chat" : undefined} onClick={() => open ? close() : setOpen(true)}><Bot size={18}/>Super Leo</button>}
    {open && <aside ref={viewportRef} id="tenant-leo-chat" aria-label="Tenant Super Leo" tabIndex={-1} className="leo-viewport-panel tenant-leo-viewport fixed inset-x-3 bottom-20 z-[121] flex h-[min(640px,calc(100dvh-100px))] min-h-0 flex-col overflow-hidden rounded-2xl border border-violet-300/25 bg-slate-950 text-white shadow-2xl sm:left-auto sm:right-6 sm:w-[420px]">
      <header className="tenant-leo-header flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2">
        <div className="tenant-leo-title"><strong className="block text-base">Super Leo</strong><small className="block text-xs leading-4 text-slate-400">Leo is locked to this organization and your current permissions.</small></div>
        <div className="tenant-leo-header-actions flex gap-1">
          <button type="button" onClick={() => setVoice(!voice)} aria-pressed={voice} className="grid h-11 min-w-11 place-items-center rounded-lg px-2 text-sm hover:bg-white/10" aria-label={voice ? "Return to messages" : "Open voice controls"}>{voice ? "Chat" : <Mic size={18}/>}</button>
          <button type="button" onClick={close} aria-label="Close Super Leo" className="tenant-leo-close rounded-lg"><X size={18} aria-hidden="true"/><span>Close</span></button>
        </div>
      </header>
      <div ref={log} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {voice && <LeoRealtimeVoice tenantSurface sessionId={sessionId} pageContext={pageContext} onSessionId={setSessionId} onTranscript={appendTranscript} onCallEnded={() => setVoice(false)}/>}
        <div role="log" aria-label="Leo conversation" className="grid gap-3">
          {!messages.length && !voice && <p className="text-sm leading-6 text-slate-300">Ask Leo to check your workspace, investigate an issue, or help with a dashboard task.</p>}
          {messages.map((item, index) => <div key={index} className={item.role === "user" ? "text-right" : "text-left"}>
            <div className={`inline-block max-w-[92%] whitespace-pre-wrap rounded-xl px-3 py-2.5 text-sm leading-6 [overflow-wrap:anywhere] ${item.role === "user" ? "bg-violet-950" : "bg-white/5"}`}>{item.content}</div>
          </div>)}
        </div>
        {busy && <p role="status" className="my-3 flex items-center gap-2 text-sm text-slate-300"><Loader2 size={16}/>Leo is working…</p>}
        {error && <p role="alert" className="my-3 text-sm text-rose-300">{error}</p>}
        <LeoActionCenter/>
      </div>
      {!voice && <form className="flex shrink-0 items-end gap-2 border-t border-white/10 p-3" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const message = String(new FormData(form).get("message") || "").trim();
        if (!message || busy) return;
        form.reset();
        void sendMessage(message, pageContext);
      }}>
        <textarea ref={input} name="message" rows={1} required aria-label="Message to Super Leo" placeholder="Message Super Leo" className="min-h-11 min-w-0 flex-1 resize-none rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-base text-white"/>
        <button type="submit" disabled={busy} aria-label="Send message" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-violet-600 disabled:opacity-50"><Send size={17}/></button>
      </form>}
    </aside>}
  </>;
}
