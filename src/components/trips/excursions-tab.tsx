"use client";

import { useMemo, useState, useTransition } from "react";
import { CalendarDays, FileUp, ListChecks, Mountain, Pencil, Plus, Trash } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { AgencyChip, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { Modal } from "@/components/ui/modal";
import { deleteExcursion, saveExcursion, setRegistrations } from "@/lib/actions/trips";
import { frDate } from "@/lib/format";
import { exportUrl, ExportMenu } from "./export-menu";
import { ImportModal } from "./import-modal";
import { travelerName, type WorkspaceData } from "./types";

type Exc = WorkspaceData["excursions"][number];

export function ExcursionsTab({ data }: { data: WorkspaceData }) {
  const [editing, setEditing] = useState<{ e: Exc | null } | null>(null);
  const [registering, setRegistering] = useState<Exc | null>(null);
  const [importing, setImporting] = useState<Exc | null>(null);
  const [pending, start] = useTransition();
  const byId = useMemo(() => new Map(data.travelers.map((t) => [t.id, t])), [data.travelers]);
  const agencyById = useMemo(() => new Map(data.agencies.map((a) => [a.id, a])), [data.agencies]);
  const agencyOrder = useMemo(() => new Map(data.agencies.map((a, i) => [a.id, i])), [data.agencies]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Excursions facultatives"
          description={
            data.me.manages
              ? "Créez les excursions du voyage ; chaque agence y inscrit ses clients (à la main ou en chargeant sa liste)."
              : "Inscrivez vos clients aux excursions proposées, à la main ou en chargeant votre liste."
          }
          actions={
            <>
              {data.me.manages && (
                <Button variant="primary" onClick={() => setEditing({ e: null })}>
                  <Plus className="size-4" /> Nouvelle excursion
                </Button>
              )}
              {data.excursions.length > 0 && (
                <ExportMenu
                  label="Tout exporter"
                  items={[
                    { label: "Toutes (un onglet par excursion)", hint: "Excel", href: exportUrl(data.trip.id, "excursion", "xlsx", "all") },
                    { label: "Toutes (une page par excursion)", hint: "PDF", href: exportUrl(data.trip.id, "excursion", "pdf", "all") },
                  ]}
                />
              )}
            </>
          }
        />
        {data.excursions.length === 0 && (
          <Empty icon={<Mountain className="size-8" />} title="Aucune excursion">
            {data.me.manages ? "Ajoutez les excursions facultatives proposées pendant le voyage." : "Les agences organisatrices n'ont pas encore ajouté d'excursion."}
          </Empty>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {data.excursions.map((e) => {
          const people = (e.travelerIds.map((id) => byId.get(id)).filter(Boolean) as WorkspaceData["travelers"]).sort(
            (a, b) => (agencyOrder.get(a.agencyId) ?? 99) - (agencyOrder.get(b.agencyId) ?? 99) || a.position - b.position,
          );
          const full = e.capacity != null && e.totalRegistered >= e.capacity;
          return (
            <Card key={e.id} className="flex flex-col">
              <div className="flex items-start justify-between gap-3 px-5 pt-4">
                <div className="min-w-0">
                  <h3 className="font-semibold">{e.name}</h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                    {e.date && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="size-3.5" /> {frDate(e.date)}
                      </span>
                    )}
                    {e.price && <span>{e.price}</span>}
                    {e.includeTourLeader && <span>avec tour leader</span>}
                  </div>
                </div>
                <Badge tone={full ? "warning" : "accent"} className="text-xs">
                  {e.totalRegistered}
                  {e.capacity != null ? ` / ${e.capacity}` : ""} inscrit{e.totalRegistered > 1 ? "s" : ""}
                </Badge>
              </div>
              {e.description && <p className="px-5 pt-2 text-sm text-muted">{e.description}</p>}
              <div className="flex-1 px-5 py-3">
                {people.length === 0 ? (
                  <p className="text-sm text-muted">Aucun inscrit.</p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {people.map((t) => {
                      const a = agencyById.get(t.agencyId);
                      return (
                        <li key={t.id} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-xs">
                          {a && <AgencyChip name="" color={a.color} />}
                          {travelerName(t)}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
                <Button size="sm" onClick={() => setRegistering(e)}>
                  <ListChecks className="size-3.5" /> Inscriptions
                </Button>
                <Button size="sm" onClick={() => setImporting(e)}>
                  <FileUp className="size-3.5" /> Importer une liste
                </Button>
                <ExportMenu
                  size="sm"
                  items={[
                    { label: e.name, hint: "Excel", href: exportUrl(data.trip.id, "excursion", "xlsx", e.id) },
                    { label: e.name, hint: "PDF", href: exportUrl(data.trip.id, "excursion", "pdf", e.id) },
                  ]}
                />
                {data.me.manages && (
                  <span className="ml-auto flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing({ e })} aria-label="Modifier">
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      aria-label="Supprimer"
                      onClick={() =>
                        start(async () => {
                          if (confirm(`Supprimer l'excursion « ${e.name} » et ses inscriptions ?`)) await deleteExcursion(data.trip.id, e.id);
                        })
                      }
                    >
                      <Trash className="size-3.5" />
                    </Button>
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {editing && <ExcursionModal data={data} excursion={editing.e} onClose={() => setEditing(null)} />}
      {registering && <RegistrationModal data={data} excursion={registering} onClose={() => setRegistering(null)} />}
      {importing && <ImportModal open onClose={() => setImporting(null)} data={data} kind="excursion" excursionId={importing.id} />}
    </div>
  );
}

function ExcursionModal({ data, excursion, onClose }: { data: WorkspaceData; excursion: Exc | null; onClose: () => void }) {
  const [v, setV] = useState({
    name: excursion?.name ?? "",
    date: excursion?.date ?? "",
    description: excursion?.description ?? "",
    price: excursion?.price ?? "",
    capacity: excursion?.capacity?.toString() ?? "",
    includeTourLeader: excursion?.includeTourLeader ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      const r = await saveExcursion(data.trip.id, excursion?.id ?? null, {
        name: v.name,
        date: v.date || null,
        description: v.description || null,
        price: v.price || null,
        capacity: v.capacity ? Number(v.capacity) : null,
        includeTourLeader: v.includeTourLeader,
      });
      if (r?.error) setError(r.error);
      else onClose();
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={excursion ? "Modifier l'excursion" : "Nouvelle excursion"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} disabled={pending}>Enregistrer</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Nom de l'excursion *</label>
          <input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className="field" autoFocus />
        </div>
        <div>
          <label className="label">Date</label>
          <input type="date" value={v.date} min={data.trip.startDate} max={data.trip.endDate} onChange={(e) => setV({ ...v, date: e.target.value })} className="field" />
        </div>
        <div>
          <label className="label">Prix (indicatif)</label>
          <input value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} placeholder="45 €" className="field" />
        </div>
        <div>
          <label className="label">Places max</label>
          <input type="number" min={1} value={v.capacity} onChange={(e) => setV({ ...v, capacity: e.target.value })} className="field" />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={v.includeTourLeader} onChange={(e) => setV({ ...v, includeTourLeader: e.target.checked })} className="accent-[var(--accent)]" />
          Le tour leader participe
        </label>
        <div className="sm:col-span-2">
          <label className="label">Description</label>
          <textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} className="field" />
        </div>
      </div>
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
    </Modal>
  );
}

function RegistrationModal({ data, excursion, onClose }: { data: WorkspaceData; excursion: Exc; onClose: () => void }) {
  const editable = new Set(data.travelers.filter((t) => data.me.manages || t.agencyId === data.me.agencyId).map((t) => t.id));
  const [selected, setSelected] = useState(new Set(excursion.travelerIds.filter((id) => editable.has(id))));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const agencyById = new Map(data.agencies.map((a) => [a.id, a]));
  // Only the agencies the user may sign up: all of them for the trip's manager, otherwise their own.
  const groups = data.agencies
    .filter((a) => data.me.manages || a.id === data.me.agencyId)
    .map((a) => ({ agency: a, people: data.travelers.filter((t) => t.agencyId === a.id) }))
    .filter((g) => g.people.length);
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const submit = () =>
    start(async () => {
      const r = await setRegistrations(data.trip.id, excursion.id, [...selected]);
      if (r?.error) setError(r.error);
      else onClose();
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Inscriptions — ${excursion.name}`}
      description={data.me.manages ? "Cochez les voyageurs inscrits, toutes agences." : "Cochez vos clients inscrits."}
      footer={
        <>
          <span className="mr-auto text-sm text-muted">{selected.size} sélectionné(s)</span>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} disabled={pending}>Enregistrer</Button>
        </>
      }
    >
      {groups.length === 0 ? (
        <p className="text-sm text-muted">Aucun voyageur dans le dossier.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.agency.id}>
              <div className="mb-1 flex items-center justify-between">
                <AgencyChip name={g.agency.name} color={agencyById.get(g.agency.id)!.color} className="font-medium text-fg" />
                <button
                  className="text-xs text-accent hover:underline"
                  onClick={() =>
                    setSelected((s) => {
                      const n = new Set(s);
                      const all = g.people.every((p) => n.has(p.id));
                      g.people.forEach((p) => (all ? n.delete(p.id) : n.add(p.id)));
                      return n;
                    })
                  }
                >
                  Tout cocher / décocher
                </button>
              </div>
              <div className="grid gap-0.5 sm:grid-cols-2">
                {g.people.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-2">
                    <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} className="accent-[var(--accent)]" />
                    {travelerName(t)}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
    </Modal>
  );
}
