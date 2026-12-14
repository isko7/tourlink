"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { updateOwnAgency } from "@/lib/actions/admin";

export function OwnAgencyForm({
  agency,
}: {
  agency: { name: string; shortName: string; color: string; defaultDeparture: string | null; canCreateTrips: boolean };
}) {
  const [state, action, pending] = useActionState(updateOwnAgency, undefined);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Raison sociale *</label>
        <input id="name" name="name" required defaultValue={agency.name} className="field" />
      </div>
      <div>
        <label className="label" htmlFor="shortName">Libellé court (légendes des exports) *</label>
        <input id="shortName" name="shortName" required defaultValue={agency.shortName} className="field uppercase" />
      </div>
      <div>
        <label className="label" htmlFor="color">Couleur dans les exports</label>
        <input id="color" name="color" type="color" defaultValue={`#${agency.color}`} className="h-9 w-full cursor-pointer rounded-lg border border-border bg-surface" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="defaultDeparture">Ville de départ habituelle</label>
        <input id="defaultDeparture" name="defaultDeparture" defaultValue={agency.defaultDeparture ?? ""} className="field uppercase" />
      </div>
      {/* Read-only: only the super admin grants this right; the server ignores this field. */}
      <label className="flex items-center gap-2 text-sm text-muted sm:col-span-2">
        <input type="checkbox" checked={agency.canCreateTrips} disabled readOnly className="accent-[var(--accent)]" />
        Permettre la création de dossiers
      </label>
      {state?.error && <Alert tone="danger" className="sm:col-span-2">{state.error}</Alert>}
      {state?.ok && <Alert tone="success" className="sm:col-span-2">{state.ok}</Alert>}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}
