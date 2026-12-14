"use client";

import { useMemo, useState, useTransition } from "react";
import { FileUp, Pencil, Search, Trash, UserPlus, Users } from "lucide-react";
import { AgencyChip, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Empty } from "@/components/ui/empty";
import { deleteTravelers } from "@/lib/actions/trips";
import { frDate, ROOM_LABEL, SALE_LABEL } from "@/lib/format";
import type { Traveler } from "@/db/schema";
import { exportUrl, ExportMenu } from "./export-menu";
import { ImportModal } from "./import-modal";
import { TravelerModal } from "./traveler-modal";
import type { WorkspaceData } from "./types";

/** The passport must remain valid 6 months after the return date (the most common rule). */
function docWarning(t: Traveler, endDate: string): string | null {
  if (!t.docExpiryDate) return null;
  const limit = new Date(endDate);
  limit.setMonth(limit.getMonth() + 6);
  if (t.docExpiryDate < endDate) return "Expirée avant le retour";
  if (t.docExpiryDate < limit.toISOString().slice(0, 10)) return "Expire moins de 6 mois après le retour";
  return null;
}

export function TravelersTab({ data }: { data: WorkspaceData }) {
  const [q, setQ] = useState("");
  const [agencyFilter, setAgencyFilter] = useState("");
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ t: Traveler | null } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [pending, start] = useTransition();
  const agencyById = useMemo(() => new Map(data.agencies.map((a) => [a.id, a])), [data.agencies]);
  const roomById = useMemo(() => new Map(data.rooms.map((r) => [r.id, r])), [data.rooms]);

  const canEdit = (t: { agencyId: string }) => data.me.manages || t.agencyId === data.me.agencyId;
  const agencyOrder = useMemo(() => new Map(data.agencies.map((a, i) => [a.id, i])), [data.agencies]);
  const rows = useMemo(() => {
    const needle = q.trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return data.travelers.filter((t) => {
      if (agencyFilter && t.agencyId !== agencyFilter) return false;
      const complete = t.birthDate && t.docNumber && t.docExpiryDate && t.nationality;
      if (onlyIncomplete && (complete || t.isTourLeader || t.masked)) return false;
      if (!needle) return true;
      return `${t.lastName} ${t.firstName} ${t.maidenName ?? ""} ${t.docNumber ?? ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(needle);
    }).sort(
      (a, b) =>
        (agencyOrder.get(a.agencyId) ?? 99) - (agencyOrder.get(b.agencyId) ?? 99) ||
        Number(b.isTourLeader) - Number(a.isTourLeader) ||
        a.position - b.position,
    );
  }, [data.travelers, q, agencyFilter, onlyIncomplete, agencyOrder]);

  const editableRows = rows.filter(canEdit);
  const allSelected = editableRows.length > 0 && editableRows.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(editableRows.map((r) => r.id)));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const removeSelected = () =>
    start(async () => {
      if (!confirm(`Supprimer ${selected.size} voyageur(s) du dossier ?`)) return;
      await deleteTravelers(data.trip.id, [...selected]);
      setSelected(new Set());
    });

  return (
    <Card>
      <CardHeader
        title="Voyageurs & APIS"
        description={
          data.me.manages
            ? "Identité et pièce d'identité de chaque voyageur, pour l'APIS fusionné."
            : "Tous les voyageurs du dossier. L'identité des clients des autres agences est masquée ; vous ne modifiez que les vôtres."
        }
        actions={
          <>
            <Button variant="primary" onClick={() => setImportOpen(true)}>
              <FileUp className="size-4" /> Importer une liste APIS
            </Button>
            <Button onClick={() => setEditing({ t: null })}>
              <UserPlus className="size-4" /> Voyageur
            </Button>
            <ExportMenu
              items={[
                { label: "APIS fusionné", hint: "Excel", href: exportUrl(data.trip.id, "apis", "xlsx") },
                { label: "APIS fusionné", hint: "CSV", href: exportUrl(data.trip.id, "apis", "csv") },
                { label: "APIS fusionné", hint: "PDF", href: exportUrl(data.trip.id, "apis", "pdf") },
              ]}
            />
          </>
        }
      />
      <p className="border-b border-border bg-surface-2/40 px-5 py-2 text-xs text-muted">
        {data.retention.purgedAt
          ? `Données d'identité supprimées le ${frDate(data.retention.purgedAt.toISOString().slice(0, 10))} (RGPD, ${data.retention.months} mois après le retour). Celles ajoutées depuis seront supprimées à leur tour.`
          : `Les données d'identité (naissance, nationalité, pièce d'identité…) seront supprimées automatiquement le ${frDate(data.retention.purgeDate)}, ${data.retention.months} mois après le retour (RGPD).`}
      </p>
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, prénom, n° de pièce…" className="field pl-9" />
        </div>
        {data.agencies.length > 1 && (
          <select value={agencyFilter} onChange={(e) => setAgencyFilter(e.target.value)} className="field w-auto">
            <option value="">Toutes les agences</option>
            {data.agencies.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={onlyIncomplete} onChange={(e) => setOnlyIncomplete(e.target.checked)} className="accent-[var(--accent)]" />
          APIS incomplets
        </label>
        {selected.size > 0 && (
          <Button variant="danger" size="sm" onClick={removeSelected} disabled={pending} className="ml-auto">
            <Trash className="size-3.5" /> Supprimer ({selected.size})
          </Button>
        )}
      </div>
      {data.travelers.length === 0 ? (
        <Empty icon={<Users className="size-8" />} title="Aucun voyageur">
          Importez une rooming list ou une liste APIS, ou ajoutez les voyageurs à la main.
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-surface-2/60 text-left text-xs text-muted">
              <tr>
                <th className="w-8 px-3 py-2">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Tout sélectionner" className="accent-[var(--accent)]" />
                </th>
                <th className="px-2 py-2 font-medium">Voyageur</th>
                <th className="px-2 py-2 font-medium">Agence</th>
                <th className="px-2 py-2 font-medium">Naissance</th>
                <th className="px-2 py-2 font-medium">Nat.</th>
                <th className="px-2 py-2 font-medium">Pièce</th>
                <th className="px-2 py-2 font-medium">Expiration</th>
                <th className="px-2 py-2 font-medium">Départ</th>
                <th className="px-2 py-2 font-medium">Chambre</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((t) => {
                const a = agencyById.get(t.agencyId);
                const room = t.roomId ? roomById.get(t.roomId) : undefined;
                const warn = t.masked ? null : docWarning(t, data.trip.endDate);
                const complete = t.birthDate && t.docNumber && t.docExpiryDate && t.nationality;
                return (
                  <tr key={t.id} className={cn("group hover:bg-surface-2/50", selected.has(t.id) && "bg-accent-soft/40")}>
                    <td className="px-3 py-2">
                      {canEdit(t) && (
                        <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label="Sélectionner" className="accent-[var(--accent)]" />
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted">{t.civility}</span>
                        <span className="font-medium">{t.lastName || (t.isTourLeader ? "Tour leader" : "—")}</span>
                        <span>{t.firstName}</span>
                        {t.isTourLeader && <Badge tone="accent">TL</Badge>}
                        {t.saleStatus !== "confirmed" && <Badge tone="warning">{SALE_LABEL[t.saleStatus]}</Badge>}
                        {!complete && !t.isTourLeader && !t.masked && <Badge tone="danger">APIS incomplet</Badge>}
                      </div>
                      {t.maidenName && t.maidenName !== t.lastName && <div className="text-xs text-muted">née {t.maidenName}</div>}
                    </td>
                    <td className="px-2 py-2">{a && <AgencyChip name={a.shortName} color={a.color} />}</td>
                    <td className="px-2 py-2 tabular-nums">
                      {frDate(t.birthDate)}
                      {t.birthPlace && <div className="text-xs text-muted">{t.birthPlace}</div>}
                    </td>
                    <td className="px-2 py-2">{t.nationality}</td>
                    <td className="px-2 py-2">
                      {t.docNumber && (
                        <span className="font-mono text-xs">
                          {!t.masked && <span className="text-muted">{t.docType === "I" ? "CNI" : "PP"}</span>} {t.docNumber}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 tabular-nums">
                      {frDate(t.docExpiryDate)}
                      {warn && <div className="text-xs text-danger">{warn}</div>}
                    </td>
                    <td className="px-2 py-2 text-xs">{t.departureCity}</td>
                    <td className="px-2 py-2 text-xs text-muted">{room ? ROOM_LABEL[room.type] : "—"}</td>
                    <td className="px-2 py-2">
                      {canEdit(t) && (
                        <button onClick={() => setEditing({ t })} className="rounded-md p-1 text-muted hover:bg-surface hover:text-fg" aria-label="Modifier">
                          <Pencil className="size-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted">Aucun voyageur ne correspond aux filtres.</p>}
        </div>
      )}
      {importOpen && <ImportModal open onClose={() => setImportOpen(false)} data={data} kind="apis" />}
      {editing && <TravelerModal open onClose={() => setEditing(null)} data={data} traveler={editing.t} />}
    </Card>
  );
}
