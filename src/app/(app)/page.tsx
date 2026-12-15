import Link from "next/link";
import { CalendarDays, Check, Plus, Search, Luggage } from "lucide-react";
import { requireActor } from "@/lib/auth/session";
import { listTrips, PAGE_SIZE } from "@/lib/data/trips";
import { dateRange, nights, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { AgencyChip, Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Empty } from "@/components/ui/empty";
import { FillBar } from "@/components/trips/fill-bar";

export const metadata = { title: "Dossiers" };

const SCOPES = [
  { key: "upcoming", label: "À venir" },
  { key: "past", label: "Passés" },
  { key: "all", label: "Tous" },
] as const;

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ q?: string; scope?: string; page?: string; mine?: string }> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const scope = (SCOPES.find((s) => s.key === sp.scope)?.key ?? "upcoming") as "upcoming" | "past" | "all";
  const page = Math.max(1, Number(sp.page) || 1);
  // Agencies that can create trips may narrow the list to the ones they created.
  const canFilterMine = actor.isMaster && !actor.isSuperadmin;
  const mine = canFilterMine && sp.mine === "1";
  const { items, total } = await listTrips(actor, { q: sp.q, scope, page, mine });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const merged = { q: sp.q, scope, mine: mine ? "1" : undefined, page: undefined, ...o };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "" && !(k === "scope" && v === "upcoming")) u.set(k, String(v));
    const s = u.toString();
    return s ? `/?${s}` : "/";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dossiers de voyage</h1>
          <p className="mt-1 text-sm text-muted">
            {actor.isSuperadmin
              ? "Tous les dossiers, toutes agences confondues."
              : actor.isMaster
                ? "Les dossiers créés par votre agence et ceux auxquels elle participe."
                : `Les dossiers auxquels ${actor.agencyName} participe. Vous voyez tous les voyageurs, mais l'identité des clients des autres agences est masquée.`}
          </p>
        </div>
        {actor.isMaster && (
          <Link href="/trips/new" className={buttonClass("primary")}>
            <Plus className="size-4" /> Nouveau dossier
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-border bg-surface p-0.5">
          {SCOPES.map((s) => (
            <Link
              key={s.key}
              href={qs({ scope: s.key })}
              className={cn("rounded-md px-3 py-1 text-sm", scope === s.key ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg")}
            >
              {s.label}
            </Link>
          ))}
        </div>
        <form className="relative min-w-60 flex-1 sm:max-w-xs" action="/">
          <input type="hidden" name="scope" value={scope} />
          {mine && <input type="hidden" name="mine" value="1" />}
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={sp.q} placeholder="Rechercher un voyage, une référence…" className="field pl-9" />
        </form>
        {canFilterMine && (
          <Link href={qs({ mine: mine ? undefined : "1" })} className="flex items-center gap-2 text-sm text-muted hover:text-fg" role="checkbox" aria-checked={mine}>
            <span className={cn("flex size-4 items-center justify-center rounded border", mine ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface")}>
              {mine && <Check className="size-3" />}
            </span>
            Uniquement mes dossiers
          </Link>
        )}
        <span className="ml-auto text-sm text-muted">{total} dossier{total > 1 ? "s" : ""}</span>
      </div>

      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <Empty icon={<Luggage className="size-8" />} title="Aucun dossier">
            {actor.isMaster ? "Créez un dossier de voyage pour que les agences partenaires puissent y charger leurs listes." : "Aucun dossier ne vous a encore été ouvert."}
          </Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-surface-2/60 text-left text-xs text-muted">
              <tr>
                <th className="px-5 py-2.5 font-medium">Voyage</th>
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Dates</th>
                <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Agence</th>
                <th className="px-3 py-2.5 font-medium">Remplissage</th>
                <th className="px-5 py-2.5 text-right font-medium">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((t) => (
                <tr key={t.id} className="group relative hover:bg-surface-2/50">
                  <td className="px-5 py-3">
                    <Link href={`/trips/${t.id}`} className="font-medium text-fg after:absolute after:inset-0">
                      {t.name}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      {t.reference && <span className="font-mono">{t.reference}</span>}
                      {t.createdBy && <span className="lg:hidden">Créé par {t.createdBy}</span>}
                      <span className="md:hidden">{dateRange(t.startDate, t.endDate)}</span>
                    </div>
                  </td>
                  <td className="hidden px-3 py-3 md:table-cell">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="size-4 text-muted" />
                      <span className="tabular-nums">{dateRange(t.startDate, t.endDate)}</span>
                    </div>
                    <div className="ml-6 text-xs text-muted">{nights(t.startDate, t.endDate)} nuits</div>
                  </td>
                  <td className="hidden px-3 py-3 lg:table-cell">
                    {t.createdBy && <AgencyChip name={t.createdBy} color={t.createdByColor ?? "A8D08D"} />}
                  </td>
                  <td className="px-3 py-3">
                    <FillBar value={t.pax} max={t.maxPax} />
                    {(!t.manages || t.tl > 0) && (
                      <div className="mt-1 text-xs text-muted">
                        {!t.manages && <>dont {t.mine} chez vous</>}
                        {t.manages && t.tl > 0 && <>+ {t.tl} TL</>}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          {page > 1 && <Link className={buttonClass("secondary", "sm")} href={qs({ page: page - 1 })}>Précédent</Link>}
          <span className="text-muted">Page {page} / {pages}</span>
          {page < pages && <Link className={buttonClass("secondary", "sm")} href={qs({ page: page + 1 })}>Suivant</Link>}
        </div>
      )}
    </div>
  );
}
