"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { saveTraveler, type TravelerInput } from "@/lib/actions/trips";
import type { Traveler } from "@/db/schema";
import type { WorkspaceData } from "./types";

function blank(agencyId: string | null, departure: string | null): TravelerInput {
  return {
    agencyId,
    civility: null,
    lastName: "",
    firstName: "",
    maidenName: null,
    gender: null,
    birthDate: null,
    birthPlace: null,
    nationality: "FR",
    docType: "P",
    docNumber: null,
    docIssueDate: null,
    docExpiryDate: null,
    docIssuePlace: null,
    departureCity: departure,
    saleStatus: "confirmed",
    isTourLeader: false,
    notes: null,
  };
}

export function TravelerModal({
  open,
  onClose,
  data,
  traveler,
}: {
  open: boolean;
  onClose: () => void;
  data: WorkspaceData;
  traveler: Traveler | null;
}) {
  // Saisie manuelle : la fiche est rattachée à l'agence de l'utilisateur (choix libre pour le super-admin).
  const myAgency = data.agencies.find((a) => a.id === data.me.agencyId) ?? (data.me.isSuperadmin ? data.agencies[0] : undefined);
  const agencyName = data.agencies.find((a) => a.id === (traveler?.agencyId ?? myAgency?.id))?.name ?? "Votre agence";
  const [v, setV] = useState<TravelerInput>(() =>
    traveler
      ? {
          agencyId: traveler.agencyId,
          civility: (traveler.civility as TravelerInput["civility"]) ?? null,
          lastName: traveler.lastName,
          firstName: traveler.firstName,
          maidenName: traveler.maidenName,
          gender: (traveler.gender as TravelerInput["gender"]) ?? null,
          birthDate: traveler.birthDate,
          birthPlace: traveler.birthPlace,
          nationality: traveler.nationality,
          docType: (traveler.docType as TravelerInput["docType"]) ?? null,
          docNumber: traveler.docNumber,
          docIssueDate: traveler.docIssueDate,
          docExpiryDate: traveler.docExpiryDate,
          docIssuePlace: traveler.docIssuePlace,
          departureCity: traveler.departureCity,
          saleStatus: traveler.saleStatus,
          isTourLeader: traveler.isTourLeader,
          notes: traveler.notes,
        }
      : blank(myAgency?.id ?? null, myAgency?.defaultDeparture ?? null),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof TravelerInput>(k: K, val: TravelerInput[K]) => setV((o) => ({ ...o, [k]: val }));
  const txt = (k: keyof TravelerInput) => ({
    value: (v[k] as string | null) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, (e.target.value || null) as never),
  });

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await saveTraveler(data.trip.id, traveler?.id ?? null, { ...v, lastName: v.lastName ?? "", firstName: v.firstName ?? "" });
      if (r?.error) setError(r.error);
      else onClose();
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={traveler ? "Modifier le voyageur" : "Ajouter un voyageur"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <section className="grid gap-3 sm:grid-cols-6">
          <div className="sm:col-span-3">
            <label className="label">Agence</label>
            {data.me.isSuperadmin ? (
              <select value={v.agencyId ?? ""} onChange={(e) => set("agencyId", e.target.value)} className="field">
                {data.agencies.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            ) : (
              <p className="field bg-surface-2 text-muted">{agencyName}</p>
            )}
          </div>
          <div className="sm:col-span-3">
            <label className="label">État de la vente</label>
            <select value={v.saleStatus} onChange={(e) => set("saleStatus", e.target.value as TravelerInput["saleStatus"])} className="field">
              <option value="confirmed">Confirmé</option>
              <option value="request">Request</option>
              <option value="option">Option</option>
            </select>
          </div>
          <div className="sm:col-span-1">
            <label className="label">Civilité</label>
            <select value={v.civility ?? ""} onChange={(e) => set("civility", (e.target.value || null) as TravelerInput["civility"])} className="field">
              <option value="" />
              <option>Mr</option>
              <option>Mme</option>
              <option>Mlle</option>
              <option>Enf</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Nom</label>
            <input {...txt("lastName")} className="field uppercase" />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Prénom</label>
            <input {...txt("firstName")} className="field uppercase" />
          </div>
          <div className="sm:col-span-1">
            <label className="label">Genre</label>
            <select value={v.gender ?? ""} onChange={(e) => set("gender", (e.target.value || null) as TravelerInput["gender"])} className="field">
              <option value="">—</option>
              <option value="H">H</option>
              <option value="F">F</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Nom de jeune fille</label>
            <input {...txt("maidenName")} className="field uppercase" />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Ville de départ</label>
            <input {...txt("departureCity")} className="field uppercase" />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={v.isTourLeader} onChange={(e) => set("isTourLeader", e.target.checked)} className="accent-[var(--accent)]" />
            Tour leader / accompagnateur
          </label>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Identité (APIS)</h3>
          <div className="grid gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <label className="label">Date de naissance</label>
              <input type="date" {...txt("birthDate")} className="field" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Lieu de naissance</label>
              <input {...txt("birthPlace")} className="field uppercase" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Nationalité (code pays)</label>
              <input {...txt("nationality")} placeholder="FR" className="field uppercase" />
            </div>
            <div className="sm:col-span-1">
              <label className="label">Pièce</label>
              <select value={v.docType ?? ""} onChange={(e) => set("docType", (e.target.value || null) as TravelerInput["docType"])} className="field">
                <option value="">—</option>
                <option value="P">Passeport</option>
                <option value="I">CNI</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label">Numéro</label>
              <input {...txt("docNumber")} className="field font-mono uppercase" />
            </div>
            <div className="sm:col-span-3">
              <label className="label">Lieu d'émission</label>
              <input {...txt("docIssuePlace")} className="field uppercase" />
            </div>
            <div className="sm:col-span-3">
              <label className="label">Date d'émission</label>
              <input type="date" {...txt("docIssueDate")} className="field" />
            </div>
            <div className="sm:col-span-3">
              <label className="label">Date d'expiration</label>
              <input type="date" {...txt("docExpiryDate")} className="field" />
            </div>
          </div>
        </section>
        <div>
          <label className="label">Notes</label>
          <textarea value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value || null)} rows={2} className="field" />
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Modal>
  );
}
