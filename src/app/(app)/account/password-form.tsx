"use client";

import { useActionState } from "react";
import { changePassword } from "@/lib/actions/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action} className="space-y-3">
      <h3 className="text-sm font-semibold">Changer de mot de passe</h3>
      <div>
        <label className="label">Mot de passe actuel</label>
        <input name="current" type="password" required autoComplete="current-password" className="field" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Nouveau mot de passe</label>
          <input name="password" type="password" required minLength={10} autoComplete="new-password" className="field" />
        </div>
        <div>
          <label className="label">Confirmation</label>
          <input name="confirm" type="password" required minLength={10} autoComplete="new-password" className="field" />
        </div>
      </div>
      {state?.error && <Alert tone="danger">{state.error}</Alert>}
      {state?.ok && <Alert tone="success">{state.ok}</Alert>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={pending}>Enregistrer</Button>
      </div>
    </form>
  );
}
