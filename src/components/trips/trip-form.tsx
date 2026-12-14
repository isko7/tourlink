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
  notes: string | null;
}

export function TripForm({
  action,
  initial,
  agencies,
  ownerChoices,
  submitLabel,
  onDone,
}: {
  action: (state: ActionResult, form: FormData) => Promise<ActionResult>;
  initial?: TripFormValues;
  /** On creation: agencies offered as participants. */
  agencies?: { id: string; name: string; mine: boolean }[];
  /** Super admin only (no agency of their own): master agencies that can own the trip. */
  ownerChoices?: { id: string; name: string }[];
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
          <input id="name" name="name" required defaultValue={initial?.name} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="reference">Référence</label>
          <input id="reference" name="reference" defaultValue={initial?.reference ?? ""} className="field font-mono" />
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
        <div className="sm:col-span-3">
          <label className="label" htmlFor="notes">Notes internes</label>
          <textarea id="notes" name="notes" rows={2} defaultValue={initial?.notes ?? ""} className="field" />
        </div>
      </div>

      {ownerChoices && (
        <div>
          <label className="label" htmlFor="ownerAgencyId">Agence créatrice du dossier *</label>
          <select id="ownerAgencyId" name="ownerAgencyId" required className="field" defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {ownerChoices.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-muted">Cette agence gérera le dossier : elle verra tous les clients et pourra le modifier.</p>
        </div>
      )}

      {agencies && (
        <fieldset>
          <legend className="label">Agences participantes</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {agencies.map((a) => (
              <label key={a.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
                <input type="checkbox" name="agencyIds" value={a.id} defaultChecked disabled={a.mine} className="accent-[var(--accent)]" />
                {a.name}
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
