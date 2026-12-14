"use client";

import { useActionState, useState, useTransition } from "react";
import { KeyRound, Plus, Trash, UserPlus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { createUser, deleteUser, resetUserPassword, updateUser, type AdminResult } from "@/lib/actions/admin";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: "superadmin" | "admin" | "user";
  active: boolean;
  lastLoginAt: Date | null;
  agencyId: string | null;
  agencyName: string | null;
}

const ROLE = { superadmin: "Super-admin", admin: "Administrateur", user: "Utilisateur" } as const;

export function UsersAdmin({ users, agencies, meId, isSuperadmin }: { users: UserRow[]; agencies: { id: string; name: string }[]; meId: string; isSuperadmin: boolean }) {
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<AdminResult>(undefined);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<AdminResult>) => start(async () => setMsg(await fn()));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Utilisateurs</h1>
        <p className="mt-1 text-sm text-muted">
          {isSuperadmin ? "Tous les comptes, toutes agences." : `Les comptes de ${agencies[0]?.name}.`} Un administrateur gère les comptes de son agence.
        </p>
      </div>
      <Card>
        <CardHeader
          title={`${users.length} compte(s)`}
          actions={
            <Button variant="primary" onClick={() => setCreating(true)}>
              <UserPlus className="size-4" /> Nouvel utilisateur
            </Button>
          }
        />
        {msg?.error && <div className="px-5 pt-3"><Alert tone="danger">{msg.error}</Alert></div>}
        {msg?.ok && <div className="px-5 pt-3"><Alert tone="success">{msg.ok}</Alert></div>}
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-surface-2/60 text-left text-xs text-muted">
            <tr>
              <th className="px-5 py-2 font-medium">Utilisateur</th>
              {isSuperadmin && <th className="px-3 py-2 font-medium">Agence</th>}
              <th className="px-3 py-2 font-medium">Rôle</th>
              <th className="px-3 py-2 font-medium">Dernière connexion</th>
              <th className="px-3 py-2 font-medium">Actif</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map((u) => {
              const editable = u.role !== "superadmin";
              return (
                <tr key={u.id} className={u.active ? "" : "opacity-50"}>
                  <td className="px-5 py-2.5">
                    <div className="font-medium">{u.name}{u.id === meId && <span className="ml-1 text-xs text-muted">(vous)</span>}</div>
                    <div className="text-xs text-muted">{u.email}</div>
                  </td>
                  {isSuperadmin && <td className="px-3 py-2.5 text-xs">{u.agencyName ?? "—"}</td>}
                  <td className="px-3 py-2.5">
                    {editable ? (
                      <select
                        defaultValue={u.role}
                        disabled={pending}
                        onChange={(e) => run(() => updateUser(u.id, { role: e.target.value as "admin" | "user", active: u.active, name: u.name }))}
                        className="field h-8 w-40 py-0"
                      >
                        <option value="admin">Administrateur</option>
                        <option value="user">Utilisateur</option>
                      </select>
                    ) : (
                      <Badge tone="accent">{ROLE[u.role]}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">
                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais"}
                  </td>
                  <td className="px-3 py-2.5">
                    {editable && (
                      <input
                        type="checkbox"
                        defaultChecked={u.active}
                        disabled={pending}
                        onChange={(e) => run(() => updateUser(u.id, { role: u.role as "admin" | "user", active: e.target.checked, name: u.name }))}
                        className="accent-[var(--accent)]"
                        aria-label="Actif"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {editable && (
                      <span className="inline-flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Réinitialiser le mot de passe"
                          onClick={() => {
                            const p = prompt(`Nouveau mot de passe pour ${u.email} (10 caractères min.) :`);
                            if (p) run(() => resetUserPassword(u.id, p));
                          }}
                        >
                          <KeyRound className="size-3.5" />
                        </Button>
                        {u.id !== meId && (
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Supprimer"
                            onClick={() => {
                              if (confirm(`Supprimer le compte ${u.email} ?`)) run(() => deleteUser(u.id));
                            }}
                          >
                            <Trash className="size-3.5" />
                          </Button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      {creating && <CreateUserModal agencies={agencies} isSuperadmin={isSuperadmin} onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateUserModal({ agencies, isSuperadmin, onClose }: { agencies: { id: string; name: string }[]; isSuperadmin: boolean; onClose: () => void }) {
  const [state, action, pending] = useActionState(async (s: AdminResult, f: FormData) => {
    const r = await createUser(s, f);
    if (r?.ok) onClose();
    return r;
  }, undefined);
  return (
    <Modal open onClose={onClose} title="Nouvel utilisateur" description="Communiquez le mot de passe initial à l'utilisateur ; il pourra le changer depuis son compte.">
      <form action={action} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Nom complet *</label>
          <input name="name" required className="field" />
        </div>
        <div className="sm:col-span-2">
          <label className="label">E-mail *</label>
          <input name="email" type="email" required className="field" />
        </div>
        {isSuperadmin && (
          <div>
            <label className="label">Agence *</label>
            <select name="agencyId" required className="field">
              {agencies.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label">Rôle</label>
          <select name="role" defaultValue="user" className="field">
            <option value="user">Utilisateur</option>
            <option value="admin">Administrateur de l'agence</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="label">Mot de passe initial * (10 caractères min.)</label>
          <input name="password" type="text" required minLength={10} className="field font-mono" autoComplete="new-password" />
        </div>
        {state?.error && <Alert tone="danger" className="sm:col-span-2">{state.error}</Alert>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            <Plus className="size-4" /> Créer
          </Button>
        </div>
      </form>
    </Modal>
  );
}
