"use client";

import { useState, useTransition } from "react";
import { Plus, Trash } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { linkAgency, unlinkAgency, updateTripAgency } from "@/lib/actions/trips";
import type { WorkspaceData } from "./types";

export function AgenciesTab({ data }: { data: WorkspaceData }) {
  const [toAdd, setToAdd] = useState(data.otherAgencies[0]?.id ?? "");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string; ok?: string } | undefined>) =>
    start(async () => {
      const r = await fn();
      setMsg(r?.error ? { tone: "danger", text: r.error } : r?.ok ? { tone: "success", text: r.ok } : null);
    });

  return (
    <Card>
      <CardHeader
        title="Agences participantes"
        description="Seules ces agences voient le dossier. Chacune voit tous les voyageurs, mais l'identité des clients des autres agences lui est masquée et elle ne modifie que les siens."
        actions={
          data.otherAgencies.length > 0 && (
            <div className="flex gap-2">
              <select value={toAdd} onChange={(e) => setToAdd(e.target.value)} className="field w-56">
                {data.otherAgencies.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
              <Button variant="primary" disabled={!toAdd || pending} onClick={() => run(() => linkAgency(data.trip.id, toAdd))}>
                <Plus className="size-4" /> Ajouter
              </Button>
            </div>
          )
        }
      />
      <table className="w-full text-sm">
        <thead className="border-b border-border bg-surface-2/60 text-left text-xs text-muted">
          <tr>
            <th className="px-5 py-2 font-medium">Agence</th>
            <th className="px-3 py-2 font-medium">Clients</th>
            <th className="px-3 py-2 font-medium">Places réservées</th>
            <th className="px-3 py-2 font-medium">Couleur des exports</th>
            <th className="w-12 px-3 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {data.agencies.map((a) => (
            <AgencyRow key={a.id} a={a} counts={data.totals.byAgency[a.id]} pending={pending} onSave={(quota, color) => run(() => updateTripAgency(data.trip.id, a.id, { quota, colorOverride: color }))} onRemove={() => {
              if (confirm(`Retirer ${a.name} du dossier ?`)) run(() => unlinkAgency(data.trip.id, a.id));
            }} />
          ))}
        </tbody>
      </table>
      {msg && <div className="px-5 py-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
    </Card>
  );
}

function AgencyRow({
  a,
  counts,
  pending,
  onSave,
  onRemove,
}: {
  a: WorkspaceData["agencies"][number];
  counts?: { pax: number; tl: number };
  pending: boolean;
  onSave: (quota: number | null, color: string | null) => void;
  onRemove: () => void;
}) {
  const [quota, setQuota] = useState(a.quota?.toString() ?? "");
  const [color, setColor] = useState(`#${a.color}`);
  const dirty = quota !== (a.quota?.toString() ?? "") || color.toUpperCase() !== `#${a.color}`.toUpperCase();
  return (
    <tr>
      <td className="px-5 py-2.5">
        <div className="font-medium">{a.name}</div>
        <div className="flex items-center gap-2 text-xs text-muted">
          {a.shortName}
          {a.isCreator && <Badge tone="accent">créateur du dossier</Badge>}
        </div>
      </td>
      <td className="px-3 py-2.5 tabular-nums">
        {counts?.pax ?? 0} pax{counts?.tl ? ` + ${counts.tl} TL` : ""}
      </td>
      <td className="px-3 py-2.5">
        <input type="number" min={0} value={quota} onChange={(e) => setQuota(e.target.value)} className="field h-8 w-24" placeholder="—" />
      </td>
      <td className="px-3 py-2.5">
        <div className="flex items-center gap-2">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border bg-surface" />
          {dirty && (
            <Button size="sm" variant="primary" disabled={pending} onClick={() => onSave(quota ? Number(quota) : null, color)}>
              Enregistrer
            </Button>
          )}
        </div>
      </td>
      <td className="px-3 py-2.5">
        {!a.isCreator && (
          <Button size="sm" variant="ghost" onClick={onRemove} aria-label="Retirer" disabled={pending}>
            <Trash className="size-3.5" />
          </Button>
        )}
      </td>
    </tr>
  );
}
