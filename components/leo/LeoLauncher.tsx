"use client";

export default function LeoLauncher({ buttonRef, open, controls, onClick, children }: {
  buttonRef?: React.Ref<HTMLButtonElement>; open: boolean; controls?: string; onClick: () => void; children: React.ReactNode;
}) {
  return <button ref={buttonRef} type="button" aria-label="Open Agent Leo" aria-expanded={open} aria-controls={controls} onClick={onClick} className="leo-launcher fixed bottom-6 right-6 z-[120] flex h-12 min-w-12 items-center justify-center gap-2 rounded-full border border-violet-300/30 bg-slate-950 px-4 text-white shadow-2xl transition hover:-translate-y-0.5 hover:border-violet-200/60 focus:outline-none focus:ring-2 focus:ring-violet-300/50 max-md:bottom-[82px] max-md:right-3">{children}<span className="text-xs font-semibold">Leo</span></button>;
}
