"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions/trips";

export interface TripFormValues {
  name: string;
  reference: string | null;
  startDate: string;
  endDate: string;
  maxPax: number | null;
  status: "draft" | "open" | "closed" | "archived";
  showDeparture: boolean | null;
  notes: string | null;
}

export function TripForm({
  action,
  initial,
  agencies,
  submitLabel,
  onDone,
}: {
  action: (state: ActionResult, form: FormData) => Promise<ActionResult>;
  initial?: TripFormValues;
  /** À la création : agences proposées comme participantes. */
  agencies?: { id: string; name: string; isMaster: boolean; mine: boolean }[];
  submitLabel: string;
  onDone?: () => void;
}) {
  const [state, formAction, pending] = useActionState(async (s: ActionResult, f: FormData) => {
    const r = await action(s, f);
    if (r?.ok) onDone?.();
    return r;
  }, undefined);
  return (
    <form action={formAction} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="name">Destination / intitulé *</label>
          <input id="name" name="name" required defaultValue={initial?.name} placeholder="CAP VERT" className="field" />
        </div>
        <div>
          <label className="label" htmlFor="reference">Référence</label>
          <input id="reference" name="reference" defaultValue={initial?.reference ?? ""} placeholder="27CAPVERT" className="field font-mono" />
        </div>
        <div>
          <label className="label" htmlFor="startDate">Départ *</label>
          <input id="startDate" name="startDate" type="date" required defaultValue={initial?.startDate} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="endDate">Retour *</label>
          <input id="endDate" name="endDate" type="date" required defaultValue={initial?.endDate} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="maxPax">Nombre de places max</label>
          <input id="maxPax" name="maxPax" type="number" min={1} defaultValue={initial?.maxPax ?? ""} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="status">Statut</label>
          <select id="status" name="status" defaultValue={initial?.status ?? "open"} className="field">
            <option value="draft">Brouillon</option>
            <option value="open">Ouvert aux agences</option>
            <option value="closed">Clôturé</option>
            <option value="archived">Archivé</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="showDeparture">Colonne « Départ » dans la rooming list</label>
          <select
            id="showDeparture"
            name="showDeparture"
            defaultValue={initial?.showDeparture == null ? "auto" : initial.showDeparture ? "yes" : "no"}
            className="field"
          >
            <option value="auto">Automatique (affichée s'il y a plusieurs villes de départ)</option>
            <option value="yes">Toujours afficher</option>
            <option value="no">Ne jamais afficher</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <label className="label" htmlFor="notes">Notes internes</label>
          <textarea id="notes" name="notes" rows={2} defaultValue={initial?.notes ?? ""} className="field" />
        </div>
      </div>

      {agencies && (
        <fieldset>
          <legend className="label">Agences participantes</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {agencies.map((a) => (
              <label key={a.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
                <input type="checkbox" name="agencyIds" value={a.id} defaultChecked={a.mine || a.isMaster} disabled={a.mine} className="accent-[var(--accent)]" />
                {a.name}
                {a.isMaster && <span className="text-xs text-muted">master</span>}
                {a.mine && <span className="ml-auto text-xs text-muted">votre agence</span>}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted">Les agences cochées verront ce dossier et pourront y charger leurs listes. Modifiable ensuite.</p>
        </fieldset>
      )}

      {state?.error && <Alert tone="danger">{state.error}</Alert>}
      {state?.ok && <Alert tone="success">{state.ok}</Alert>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Enregistrement…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
