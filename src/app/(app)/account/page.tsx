import { requireActor } from "@/lib/auth/session";
import { Card, CardHeader } from "@/components/ui/card";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Mon compte" };

export default async function AccountPage() {
  const actor = await requireActor();
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Mon compte</h1>
      <Card>
        <CardHeader title={actor.name} description={`${actor.email} · ${actor.agencyName ?? "Super-administrateur"}`} />
        <div className="p-5">
          <PasswordForm />
        </div>
      </Card>
    </div>
  );
}
