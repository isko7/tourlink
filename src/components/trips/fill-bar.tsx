import { cn } from "@/components/ui/cn";

/** Remplissage du voyage : nombre de clients / places max. */
export function FillBar({ value, max, className }: { value: number; max: number | null; className?: string }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const over = max != null && value > max;
  return (
    <div className={cn("min-w-28", className)}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold tabular-nums text-fg">
          {value}
          <span className="font-normal text-muted"> / </span>
          {max != null ? (
            <span className="font-normal text-muted">{max}</span>
          ) : (
            <span className="font-normal text-muted" title="Pas de nombre de places maximum">∞</span>
          )}
        </span>
        {max != null && <span className={cn("tabular-nums", over ? "text-danger" : "text-muted")}>{over ? "complet +" : `${pct} %`}</span>}
      </div>
      {max != null && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className={cn("h-full rounded-full", over ? "bg-danger" : pct >= 90 ? "bg-warning" : "bg-accent")} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
