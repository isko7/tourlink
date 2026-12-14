import { CircleCheck, CircleX, Info, TriangleExclamationPoint } from "lucide-react";
import { cn } from "./cn";

const STYLES = {
  info: ["bg-accent-soft text-accent border-accent/20", Info],
  success: ["bg-success-soft text-success border-success/20", CircleCheck],
  warning: ["bg-warning-soft text-warning border-warning/25", TriangleExclamationPoint],
  danger: ["bg-danger-soft text-danger border-danger/20", CircleX],
} as const;

export function Alert({ tone = "info", children, className }: { tone?: keyof typeof STYLES; children: React.ReactNode; className?: string }) {
  const [cls, Icon] = STYLES[tone];
  return (
    <div className={cn("flex gap-2 rounded-lg border px-3 py-2 text-sm", cls, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
