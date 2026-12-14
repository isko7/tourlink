"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, BedDouble, CalendarDays, Hash, IdCard, Moon, Mountain, UserRound, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { dateRange, nights, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import { FillBar } from "./fill-bar";
import { exportUrl, ExportMenu } from "./export-menu";
import { RoomingTab } from "./rooming-tab";
import { TravelersTab } from "./travelers-tab";
import { ExcursionsTab } from "./excursions-tab";
import { AgenciesTab } from "./agencies-tab";
import { HistoryTab } from "./history-tab";
import { SettingsTab } from "./settings-tab";
import type { Tab, WorkspaceData } from "./types";

export function TripWorkspace({ data, initialTab }: { data: WorkspaceData; initialTab: Tab }) {
  const { trip, me, totals } = data;
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "travelers", label: "Voyageurs & APIS", count: data.travelers.length },
    { key: "rooming", label: "Rooming list", count: data.rooms.length },
    { key: "excursions", label: "Excursions", count: data.excursions.length },
    ...(me.manages ? [{ key: "agencies" as Tab, label: "Agences", count: data.agencies.length }] : []),
    { key: "history", label: "Historique" },
    ...(me.manages ? [{ key: "settings" as Tab, label: "Paramètres" }] : []),
  ];
  const [tab, setTab] = useState<Tab>(tabs.some((t) => t.key === initialTab) ? initialTab : "travelers");
  const select = (t: Tab) => {
    setTab(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url);
  };

  const mine = me.agencyId ? totals.byAgency[me.agencyId]?.pax ?? 0 : 0;
  // APIS completeness only covers travelers whose identity the user can see.
  const visible = data.travelers.filter((t) => !t.isTourLeader && !t.masked);
  const apisDone = visible.filter((t) => t.birthDate && t.docNumber && t.docExpiryDate && t.nationality).length;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg">
          <ArrowLeft className="size-4" /> Dossiers
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{trip.name}</h1>
              <Badge tone={STATUS_TONE[trip.status]}>{STATUS_LABEL[trip.status]}</Badge>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <InfoPill icon={<CalendarDays className="size-4 text-accent" />}>
                <span className="tabular-nums">{dateRange(trip.startDate, trip.endDate)}</span>
              </InfoPill>
              <InfoPill icon={<Moon className="size-4 text-accent" />}>{nights(trip.startDate, trip.endDate)} nuits</InfoPill>
              {trip.reference && (
                <InfoPill icon={<Hash className="size-4 text-accent" />}>
                  <span className="font-mono">{trip.reference}</span>
                </InfoPill>
              )}
              {data.createdBy && (
                <InfoPill
                  icon={
                    <span
                      className="size-2.5 rounded-full ring-1 ring-black/10"
                      style={{ background: `#${data.agencies.find((a) => a.isCreator)?.color ?? "A8D08D"}` }}
                    />
                  }
                >
                  <span className="font-normal text-muted">Créé par</span> {data.createdBy}
                </InfoPill>
              )}
            </div>
          </div>
          <ExportMenu
            variant="primary"
            label={me.manages ? "Exports fusionnés" : "Exporter"}
            items={[
              { label: "APIS", hint: "Excel", href: exportUrl(trip.id, "apis", "xlsx") },
              { label: "APIS", hint: "CSV", href: exportUrl(trip.id, "apis", "csv") },
              { label: "APIS", hint: "PDF", href: exportUrl(trip.id, "apis", "pdf") },
              { label: "Rooming list", hint: "Word", href: exportUrl(trip.id, "rooming", "docx") },
              { label: "Rooming list", hint: "PDF", href: exportUrl(trip.id, "rooming", "pdf") },
              { label: "Rooming list", hint: "Excel", href: exportUrl(trip.id, "rooming", "xlsx") },
              ...(data.excursions.length
                ? [
                    { label: "Toutes les excursions", hint: "PDF", href: exportUrl(trip.id, "excursion", "pdf", "all") },
                    { label: "Toutes les excursions", hint: "Excel", href: exportUrl(trip.id, "excursion", "xlsx", "all") },
                    ...data.excursions.flatMap((e) => [
                      { label: e.name, hint: "PDF", href: exportUrl(trip.id, "excursion", "pdf", e.id) },
                      { label: e.name, hint: "Excel", href: exportUrl(trip.id, "excursion", "xlsx", e.id) },
                    ]),
                  ]
                : []),
            ]}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={<Users className="size-4" />} label="Clients du voyage">
          <FillBar value={totals.pax} max={trip.maxPax} />
          <p className="mt-1 text-xs text-muted">
            {me.manages ? (totals.tl ? `+ ${totals.tl} tour leader` : "Aucun tour leader") : `dont ${mine} de votre agence`}
          </p>
        </Kpi>
        <Kpi icon={<BedDouble className="size-4" />} label="Chambres">
          <p className="text-xl font-semibold tabular-nums">{data.rooms.length}</p>
          <p className="text-xs text-muted">{data.travelers.filter((t) => !t.roomId).length} voyageur(s) sans chambre</p>
        </Kpi>
        <Kpi icon={<IdCard className="size-4" />} label="APIS complets">
          <p className="text-xl font-semibold tabular-nums">
            {apisDone}
            <span className="text-sm font-normal text-muted"> / {visible.length}</span>
          </p>
          <p className="text-xs text-muted">naissance, nationalité, pièce et expiration</p>
        </Kpi>
        <Kpi icon={<Mountain className="size-4" />} label="Excursions">
          <p className="text-xl font-semibold tabular-nums">{data.excursions.length}</p>
          <p className="text-xs text-muted">
            {data.excursions.reduce((n, e) => n + e.travelerIds.length, 0)} inscription(s)
          </p>
        </Kpi>
      </div>

      <div className="border-b border-border">
        <nav className="-mb-px flex gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => select(t.key)}
              className={cn(
                "flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition",
                tab === t.key ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              {t.label}
              {t.count !== undefined && <span className="rounded-full bg-surface-2 px-1.5 text-xs tabular-nums text-muted">{t.count}</span>}
            </button>
          ))}
        </nav>
      </div>

      {tab === "rooming" && <RoomingTab data={data} />}
      {tab === "travelers" && <TravelersTab data={data} />}
      {tab === "excursions" && <ExcursionsTab data={data} />}
      {tab === "agencies" && me.manages && <AgenciesTab data={data} />}
      {tab === "history" && <HistoryTab data={data} />}
      {tab === "settings" && me.manages && <SettingsTab data={data} />}
      {!me.manages && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <UserRound className="size-3.5" /> Vous voyez tous les voyageurs du dossier, mais l'identité des clients des autres agences est masquée et vous ne modifiez que les vôtres.
        </p>
      )}
    </div>
  );
}

function InfoPill({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-fg shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      {icon}
      <span>{children}</span>
    </span>
  );
}

function Kpi({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <Card className="px-4 py-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
        {icon} {label}
      </div>
      {children}
    </Card>
  );
}
