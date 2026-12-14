"use client";

import { useActionState, useState, useTransition } from "react";
import { Building, Pencil, Plus, Trash } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { Modal } from "@/components/ui/modal";
import { deleteAgency, saveAgency, type AdminResult } from "@/lib/actions/admin";

interface AgencyRow {
  id: string;
  name: string;
  shortName: string;
  isMaster: boolean;
  color: string;
  defaultDeparture: string | null;
  active: boolean;
  users: number;
}

export function AgenciesAdmin({ agencies }: { agencies: AgencyRow[] }) {
  const [editing, setEditing] = useState<{ a: AgencyRow | null } | null>(null);
  const [msg, setMsg] = useState<AdminResult>(undefined);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Agences</h1>
        <p className="mt-1 text-sm text-muted">
          Les agences <strong>master</strong> peuvent créer des dossiers et gèrent ceux qu'elles ont créés. Cette mention n'est visible que par vous.
        </p>
      </div>
      <Card>
        <CardHeader
          title={`${agencies.length} agence(s)`}
          actions={
            <Button variant="primary" onClick={() => setEditing({ a: null })}>
              <Plus className="size-4" /> Nouvelle agence
            </Button>
          }
        />
        {msg?.error && <div className="px-5 pt-3"><Alert tone="danger">{msg.error}</Alert></div>}
        {msg?.ok && <div className="px-5 pt-3"><Alert tone="success">{msg.ok}</Alert></div>}
        {agencies.length === 0 ? (
          <Empty icon={<Building className="size-8" />} title="Aucune agence" />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-surface-2/60 text-left text-xs text-muted">
              <tr>
                <th className="px-5 py-2 font-medium">Agence</th>
                <th className="px-3 py-2 font-medium">Rôle</th>
                <th className="px-3 py-2 font-medium">Couleur</th>
                <th className="px-3 py-2 font-medium">Départ habituel</th>
                <th className="px-3 py-2 font-medium">Utilisateurs</th>
                <th className="w-10 px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {agencies.map((a) => (
                <tr key={a.id} className={a.active ? "" : "opacity-50"}>
                  <td className="px-5 py-2.5">
                    <div className="font-medium">{a.name}</div>
                    <div className="text-xs text-muted">{a.shortName}{!a.active && " · désactivée"}</div>
                  </td>
                  <td className="px-3 py-2.5">{a.isMaster ? <Badge tone="accent">Master</Badge> : <Badge>Partenaire</Badge>}</td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-2 font-mono text-xs">
                      <span className="size-4 rounded ring-1 ring-black/10" style={{ background: `#${a.color}` }} />#{a.color}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-xs">{a.defaultDeparture ?? "—"}</td>
                  <td className="px-3 py-2.5 tabular-nums">{a.users}</td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing({ a })} aria-label="Modifier">
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Supprimer"
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            if (!confirm(`Supprimer définitivement l'agence ${a.name} et ses ${a.users} utilisateur(s) ?`)) return;
                            setMsg(await deleteAgency(a.id));
                          })
                        }
                      >
                        <Trash className="size-3.5" />
                      </Button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {editing && <AgencyModal agency={editing.a} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AgencyModal({ agency, onClose }: { agency: AgencyRow | null; onClose: () => void }) {
  const [state, action, pending] = useActionState(async (s: AdminResult, f: FormData) => {
    const r = await saveAgency(agency?.id ?? null, s, f);
    if (r?.ok) onClose();
    return r;
  }, undefined);
  return (
    <Modal open onClose={onClose} title={agency ? `Modifier ${agency.name}` : "Nouvelle agence"}>
      <form action={action} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Raison sociale *</label>
          <input name="name" required defaultValue={agency?.name} className="field" />
        </div>
        <div>
          <label className="label">Libellé court (légendes) *</label>
          <input name="shortName" required defaultValue={agency?.shortName} className="field uppercase" />
        </div>
        <div>
          <label className="label">Couleur dans les exports</label>
          <input name="color" type="color" defaultValue={`#${agency?.color ?? "A8D08D"}`} className="h-9 w-full cursor-pointer rounded-lg border border-border bg-surface" />
        </div>
        <div>
          <label className="label">Ville de départ habituelle</label>
          <input name="defaultDeparture" defaultValue={agency?.defaultDeparture ?? ""} className="field uppercase" />
        </div>
        <div className="flex flex-col justify-end gap-2 pb-1 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="isMaster" defaultChecked={agency?.isMaster} className="accent-[var(--accent)]" />
            Agence master : permettre la création de dossiers
          </label>
          {agency && (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="active" defaultChecked={agency.active} className="accent-[var(--accent)]" />
              Agence active
            </label>
          )}
        </div>
        {state?.error && <Alert tone="danger" className="sm:col-span-2">{state.error}</Alert>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={pending}>Enregistrer</Button>
        </div>
      </form>
    </Modal>
  );
}
