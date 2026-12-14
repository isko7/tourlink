"use client";

import { useMemo, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { deleteRoom, saveRoom } from "@/lib/actions/trips";
import { ROOM_LABEL } from "@/lib/format";
import type { Room } from "@/db/schema";
import { travelerName, type WorkspaceData } from "./types";

type RoomType = Room["type"];

export function RoomModal({ open, onClose, data, room }: { open: boolean; onClose: () => void; data: WorkspaceData; room: Room | null }) {
  // Nouvelle chambre : agence de l'utilisateur (choix libre pour le super-admin) ; chambre existante : son agence.
  const defaultAgency = room?.agencyId ?? (data.me.isSuperadmin ? data.agencies[0]?.id : data.me.agencyId) ?? "";
  const [agencyId, setAgencyId] = useState(defaultAgency);
  const [type, setType] = useState<RoomType>(room?.type ?? "double");
  const [selected, setSelected] = useState<Set<string>>(
    new Set(room ? data.travelers.filter((t) => t.roomId === room.id).map((t) => t.id) : []),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Occupants possibles : voyageurs de l'agence sans chambre, ou déjà dans cette chambre.
  const candidates = useMemo(
    () => data.travelers.filter((t) => t.agencyId === agencyId && (!t.roomId || t.roomId === room?.id || !data.rooms.some((r) => r.id === t.roomId))),
    [data.travelers, data.rooms, agencyId, room],
  );
  const others = useMemo(
    () => data.travelers.filter((t) => t.agencyId === agencyId && t.roomId && t.roomId !== room?.id && data.rooms.some((r) => r.id === t.roomId)),
    [data.travelers, data.rooms, agencyId, room],
  );

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await saveRoom(data.trip.id, room?.id ?? null, { agencyId: agencyId || null, type, travelerIds: [...selected] });
      if (r?.error) setError(r.error);
      else onClose();
    });
  const remove = () =>
    start(async () => {
      if (!room || !confirm("Supprimer cette chambre ? Les occupants restent dans le dossier, sans chambre.")) return;
      const r = await deleteRoom(data.trip.id, room.id);
      if (r?.error) setError(r.error);
      else onClose();
    });

  const Row = ({ t, moved }: { t: (typeof data.travelers)[number]; moved?: boolean }) => (
    <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
      <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} className="accent-[var(--accent)]" />
      <span>{travelerName(t)}</span>
      {moved && <span className="ml-auto text-xs text-muted">déjà logé : sera déplacé</span>}
    </label>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={room ? "Modifier la chambre" : "Nouvelle chambre"}
      footer={
        <>
          {room && <Button variant="danger" onClick={remove} disabled={pending} className="mr-auto">Supprimer la chambre</Button>}
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} disabled={pending || selected.size === 0}>Enregistrer</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {data.me.isSuperadmin && !room && (
            <div>
              <label className="label">Agence</label>
              <select
                value={agencyId}
                onChange={(e) => {
                  setAgencyId(e.target.value);
                  setSelected(new Set());
                }}
                className="field"
              >
                {data.agencies.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label">Type de chambre</label>
            <select value={type} onChange={(e) => setType(e.target.value as RoomType)} className="field">
              {Object.entries(ROOM_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <p className="label">Occupants ({selected.size})</p>
          {candidates.length === 0 && others.length === 0 ? (
            <p className="text-sm text-muted">Aucun voyageur pour cette agence : ajoutez-en dans l'onglet « Voyageurs & APIS » ou importez une rooming list.</p>
          ) : (
            <div className="max-h-72 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1">
              {candidates.map((t) => (
                <Row key={t.id} t={t} />
              ))}
              {others.length > 0 && <p className="px-2 pt-2 text-xs font-medium text-muted">Déjà dans une autre chambre</p>}
              {others.map((t) => (
                <Row key={t.id} t={t} moved />
              ))}
            </div>
          )}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  );
}
