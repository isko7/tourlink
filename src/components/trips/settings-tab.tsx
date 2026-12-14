"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { deleteTrip, updateTrip } from "@/lib/actions/trips";
import { TripForm } from "./trip-form";
import type { WorkspaceData } from "./types";

export function SettingsTab({ data }: { data: WorkspaceData }) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Informations du dossier" />
        <div className="p-5">
          <TripForm action={updateTrip.bind(null, data.trip.id)} initial={data.trip} submitLabel="Enregistrer" />
        </div>
      </Card>
      <Card className="border-danger/30">
        <CardHeader
          title="Supprimer le dossier"
          description="Supprime définitivement le dossier, ses voyageurs, chambres, excursions et inscriptions, pour toutes les agences."
          actions={
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  if (prompt(`Pour confirmer, tapez le nom du voyage : ${data.trip.name}`) === data.trip.name) await deleteTrip(data.trip.id);
                })
              }
            >
              Supprimer le dossier
            </Button>
          }
        />
      </Card>
    </div>
  );
}
