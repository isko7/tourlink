"use client";

import { useMemo, useState } from "react";
import { BedDouble, FileUp, Pencil, Plus } from "lucide-react";
import { AgencyChip, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { ROOM_LABEL, SALE_LABEL } from "@/lib/format";
import type { Room } from "@/db/schema";
import { exportUrl, ExportMenu } from "./export-menu";
import { ImportModal } from "./import-modal";
import { RoomModal } from "./room-modal";
import { travelerName, type WorkspaceData } from "./types";

const ORDER: Room["type"][] = ["single", "double", "twin", "triple", "quad", "other"];

export function RoomingTab({ data }: { data: WorkspaceData }) {
  const [importOpen, setImportOpen] = useState(false);
  const [roomModal, setRoomModal] = useState<{ room: Room | null } | null>(null);
  const agencyById = useMemo(() => new Map(data.agencies.map((a, i) => [a.id, { ...a, order: i }])), [data.agencies]);
  const occupants = useMemo(() => {
    const m = new Map<string, WorkspaceData["travelers"]>();
    for (const t of data.travelers) if (t.roomId) m.set(t.roomId, [...(m.get(t.roomId) ?? []), t]);
    return m;
  }, [data.travelers]);
  const sections = ORDER.map((type) => ({
    type,
    rooms: data.rooms
      .filter((r) => r.type === type)
      .sort((a, b) => (agencyById.get(a.agencyId)?.order ?? 99) - (agencyById.get(b.agencyId)?.order ?? 99) || a.position - b.position),
  })).filter((s) => s.rooms.length);
  const roomIds = new Set(data.rooms.map((r) => r.id));
  const unassigned = data.travelers
    .filter((t) => !t.roomId || !roomIds.has(t.roomId))
    .sort((a, b) => (agencyById.get(a.agencyId)?.order ?? 99) - (agencyById.get(b.agencyId)?.order ?? 99) || a.position - b.position);
  const tripLabel = data.trip.name;

  return (
    <Card>
      <CardHeader
        title="Répartition des chambres"
        description={
          data.me.manages
            ? "Toutes les agences. La couleur de chaque agence est reprise dans l'export Word / PDF."
            : "Chambres de toutes les agences. Vous ne modifiez que les vôtres ; recharger votre rooming list remplace vos chambres actuelles."
        }
        actions={
          <>
            <Button variant="primary" onClick={() => setImportOpen(true)}>
              <FileUp className="size-4" /> Importer une rooming list
            </Button>
            <Button onClick={() => setRoomModal({ room: null })}>
              <Plus className="size-4" /> Chambre
            </Button>
            <ExportMenu
              items={[
                { label: "Rooming list", hint: "Word", href: exportUrl(data.trip.id, "rooming", "docx") },
                { label: "Rooming list", hint: "PDF", href: exportUrl(data.trip.id, "rooming", "pdf") },
                { label: "Rooming list", hint: "Excel", href: exportUrl(data.trip.id, "rooming", "xlsx") },
              ]}
            />
          </>
        }
      />
      {sections.length === 0 && unassigned.length === 0 ? (
        <Empty icon={<BedDouble className="size-8" />} title="Aucune chambre pour l'instant">
          Importez la rooming list reçue de l'agence (Word, Excel, CSV ou PDF) : les chambres et les voyageurs de {tripLabel} sont créés automatiquement.
        </Empty>
      ) : (
        <div className="divide-y divide-border">
          {sections.map((s) => (
            <section key={s.type} className="px-5 py-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                {ROOM_LABEL[s.type]}
                <span className="rounded-full bg-surface-2 px-1.5 text-xs font-normal tabular-nums text-muted">{s.rooms.length}</span>
              </h3>
              <ul className="space-y-1">
                {s.rooms.map((r, i) => {
                  const occ = occupants.get(r.id) ?? [];
                  const agency = agencyById.get(r.agencyId);
                  const deps = [...new Set(occ.map((o) => o.departureCity).filter(Boolean))];
                  return (
                    <li key={r.id} className="group flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-2 py-1.5 hover:bg-surface-2/70">
                      <span className="w-8 font-mono text-xs text-muted">{String(i + 1).padStart(3, "0")}</span>
                      <span className="min-w-0 flex-1 text-sm">
                        {occ.length === 0 ? (
                          <span className="text-muted">(vide)</span>
                        ) : (
                          occ.map((t, j) => (
                            <span key={t.id}>
                              {j > 0 && <span className="text-muted">, </span>}
                              {travelerName(t)}
                              {t.saleStatus !== "confirmed" && (
                                <Badge tone="warning" className="ml-1">{SALE_LABEL[t.saleStatus]}</Badge>
                              )}
                            </span>
                          ))
                        )}
                      </span>
                      {deps.length > 0 && <span className="text-xs text-muted">Départ {deps.join(" / ")}</span>}
                      {agency && <AgencyChip name={agency.shortName} color={agency.color} className="w-24" />}
                      {(data.me.manages || r.agencyId === data.me.agencyId) ? (
                        <button
                          onClick={() => setRoomModal({ room: r })}
                          className="rounded-md p-1 text-muted opacity-0 transition hover:bg-surface hover:text-fg group-hover:opacity-100 focus:opacity-100"
                          aria-label="Modifier la chambre"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      ) : (
                        <span className="size-5.5" />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {unassigned.length > 0 && (
            <section className="px-5 py-4">
              <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">
                Sans chambre <Badge tone="warning">{unassigned.length}</Badge>
              </h3>
              <p className="mb-2 text-xs text-muted">Voyageurs présents dans le dossier (APIS, saisie manuelle…) mais pas encore logés.</p>
              <div className="flex flex-wrap gap-2">
                {unassigned.map((t) => (
                  <span key={t.id} className="rounded-lg border border-border px-2 py-1 text-sm">
                    {travelerName(t)}
                    <span className="ml-1.5 text-xs text-muted">{agencyById.get(t.agencyId)?.shortName}</span>
                  </span>
                ))}
              </div>
            </section>
          )}
          {data.agencies.length > 1 && (
            <section className="flex flex-wrap gap-x-5 gap-y-1 px-5 py-3 text-xs text-muted">
              {data.agencies.map((a) => {
                const c = data.totals.byAgency[a.id];
                return (
                  <span key={a.id} className="inline-flex items-center gap-1.5">
                    <AgencyChip name={a.shortName} color={a.color} />
                    <span className="tabular-nums text-fg">
                      {c?.pax ?? 0} pax{c?.tl ? ` + ${c.tl} TL` : ""}
                      {a.quota != null && <span className="text-muted"> / {a.quota}</span>}
                    </span>
                  </span>
                );
              })}
            </section>
          )}
        </div>
      )}
      {importOpen && <ImportModal open onClose={() => setImportOpen(false)} data={data} kind="rooming" />}
      {roomModal && <RoomModal open onClose={() => setRoomModal(null)} data={data} room={roomModal.room} />}
    </Card>
  );
}
