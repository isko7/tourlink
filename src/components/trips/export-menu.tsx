"use client";

import { Download, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

export interface ExportItem {
  label: string;
  hint?: string;
  href: string;
}

/** Menu déroulant de téléchargements (liens directs : le navigateur gère le fichier). */
export function ExportMenu({ items, label = "Exporter", size = "md", variant = "secondary" }: {
  items: ExportItem[];
  label?: string;
  size?: "sm" | "md";
  variant?: "primary" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className={buttonClass(variant, size)} aria-expanded={open}>
        <Download className="size-4" /> {label} <ChevronDown className="size-3.5 opacity-60" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 min-w-60 overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-xl">
          {items.map((i) => (
            <a
              key={i.href}
              href={i.href}
              onClick={() => setOpen(false)}
              className={cn("flex items-center justify-between gap-4 px-3 py-2 text-sm hover:bg-surface-2")}
            >
              <span>{i.label}</span>
              {i.hint && <span className="text-xs uppercase text-muted">{i.hint}</span>}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function exportUrl(tripId: string, type: string, format: string, excursionId?: string) {
  const q = new URLSearchParams({ type, format });
  if (excursionId) q.set("excursionId", excursionId);
  return `/api/trips/${tripId}/export?${q}`;
}
