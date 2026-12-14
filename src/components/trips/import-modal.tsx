"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { FileUp, LoaderCircle, Sparkles, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Modal } from "@/components/ui/modal";
import { KIND_LABEL, ROOM_LABEL } from "@/lib/format";
import type { ImportPlan } from "@/lib/import/plan";
import type { ParsedPerson, ParseResult } from "@/lib/parsing/types";
import type { WorkspaceData } from "./types";

type Kind = "rooming" | "apis" | "excursion";

interface Analysis {
  result: ParseResult;
  preview: { plan: ImportPlan; unregistered: number; existingCount: number };
  file: { name: string; size: number };
}

const DEPARTURE_CITIES = ["PARIS", "NANTES", "LYON", "TOULOUSE", "BORDEAUX", "MARSEILLE", "NICE", "LILLE", "BREST", "RENNES"];
/** Limite de Vercel pour le corps d'une requête (4,5 Mo), avec une marge. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ACCEPT = ".pdf,.docx,.xlsx,.xlsm,.csv,.tsv,.txt,.png,.jpg,.jpeg,.webp";
const HELP: Record<Kind, string> = {
  rooming:
    "Chargez la rooming list de l'agence telle que vous la recevez (Word, Excel, CSV ou PDF). Les chambres de l'agence sont remplacées par celles du fichier.",
  apis: "Chargez la liste APIS / passagers de l'agence. Les voyageurs déjà présents sont reconnus par leur nom et leurs informations sont écrasées.",
  excursion: "Chargez la liste des inscrits à l'excursion. Les inscriptions de l'agence à cette excursion sont remplacées par celles du fichier.",
};

export function ImportModal({
  open,
  onClose,
  data,
  kind,
  excursionId,
}: {
  open: boolean;
  onClose: () => void;
  data: WorkspaceData;
  kind: Kind;
  excursionId?: string;
}) {
  const router = useRouter();
  const { me } = data;
  // Chaque agence importe en son nom ; seul le super-admin (sans agence) choisit.
  const defaultAgency = me.isSuperadmin ? data.agencies[0]?.id ?? "" : me.agencyId ?? "";
  const [agencyId, setAgencyId] = useState(defaultAgency);
  const [excId, setExcId] = useState(excursionId ?? data.excursions[0]?.id ?? "");
  const agency = data.agencies.find((a) => a.id === agencyId);
  const [departure, setDeparture] = useState(agency?.defaultDeparture ?? "");
  const [overrideDeparture, setOverrideDeparture] = useState(false);
  const [saleStatus, setSaleStatus] = useState("confirmed");
  const [removeMissing, setRemoveMissing] = useState(kind === "rooming");
  const [useAi, setUseAi] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<"" | "analyze" | "commit">("");
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [people, setPeople] = useState<ParsedPerson[]>([]);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<Record<string, number> | null>(null);

  const reset = () => {
    setAnalysis(null);
    setPeople([]);
    setExcluded(new Set());
    setDone(null);
    setError(null);
    setFile(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  async function analyze() {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`Fichier trop volumineux (${(file.size / 1024 / 1024).toFixed(1)} Mo, maximum 4 Mo) : enregistrez-le en PDF compressé ou scannez en noir et blanc.`);
      return;
    }
    setBusy("analyze");
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    form.set("agencyId", agencyId);
    if (kind === "excursion") form.set("excursionId", excId);
    if (kind !== "excursion" && departure) {
      form.set("defaultDeparture", departure);
      if (overrideDeparture) form.set("departureMode", "override");
    }
    if (kind === "rooming") form.set("defaultStatus", saleStatus);
    form.set("removeMissing", String(removeMissing));
    if (useAi) form.set("mode", "ai");
    try {
      const res = await fetch(`/api/trips/${data.trip.id}/import/analyze`, { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Lecture impossible");
      setAnalysis(json);
      setPeople(json.result.people);
      setExcluded(new Set());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function commit() {
    if (!analysis) return;
    setBusy("commit");
    setError(null);
    try {
      const res = await fetch(`/api/trips/${data.trip.id}/import/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          agencyId,
          excursionId: kind === "excursion" ? excId : null,
          removeMissing: kind === "excursion" ? false : removeMissing,
          excluded: [...excluded],
          people,
          file: { ...analysis.file, method: analysis.result.method },
          warnings: analysis.result.warnings,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Import impossible");
      setDone(json.stats);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const plan = analysis?.preview.plan;
  const counts = useMemo(() => {
    const c = { create: 0, update: 0, skip: 0 };
    plan?.rows.forEach((r, i) => {
      if (excluded.has(i)) c.skip++;
      else if (r.action === "create") c.create++;
      else if (r.action === "update") c.update++;
    });
    return c;
  }, [plan, excluded]);

  // Numérotation lisible des chambres (r1, g2, ai5… → 1, 2, 3)
  const roomNumbers = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of people) if (p.roomRef && !m.has(p.roomRef)) m.set(p.roomRef, m.size + 1);
    return m;
  }, [people]);

  const update = (i: number, patch: Partial<ParsedPerson>) => setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const toggle = (i: number) =>
    setExcluded((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });

  const title =
    kind === "excursion"
      ? `Importer des inscriptions — ${data.excursions.find((e) => e.id === excId)?.name ?? "excursion"}`
      : `Importer une ${KIND_LABEL[kind].toLowerCase() === "apis" ? "liste APIS" : "rooming list"}`;
  const agencyLabel = agency?.name ?? "";

  let footer: React.ReactNode;
  if (done) footer = <Button variant="primary" onClick={close}>Fermer</Button>;
  else if (analysis)
    footer = (
      <>
        <Button variant="ghost" onClick={() => setAnalysis(null)} disabled={!!busy}>
          Retour
        </Button>
        <Button variant="primary" onClick={commit} disabled={!!busy || counts.create + counts.update === 0}>
          {busy === "commit" && <LoaderCircle className="size-4 animate-spin" />}
          Importer et écraser
        </Button>
      </>
    );
  else
    footer = (
      <>
        <Button variant="ghost" onClick={close}>Annuler</Button>
        <Button variant="primary" onClick={analyze} disabled={!file || !!busy || (kind === "excursion" && !excId) || !agencyId}>
          {busy === "analyze" ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />}
          {busy === "analyze" ? "Lecture du fichier…" : "Lire le fichier"}
        </Button>
      </>
    );

  return (
    <Modal open={open} onClose={close} title={title} description={analysis ? `${analysis.file.name} · ${agencyLabel}` : HELP[kind]} size={analysis && !done ? "xl" : "md"} footer={footer}>
      {done ? (
        <div className="space-y-3">
          <Alert tone="success">Import terminé.</Alert>
          <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            {[
              ["created", "voyageur(s) ajouté(s)"],
              ["updated", "voyageur(s) mis à jour"],
              ["deleted", "voyageur(s) supprimé(s)"],
              ["rooms", "chambre(s)"],
              ["registered", "inscrit(s)"],
              ["unregistered", "désinscrit(s)"],
              ["skipped", "ignoré(s)"],
            ]
              .filter(([k]) => done[k])
              .map(([k, label]) => (
                <li key={k} className="rounded-lg border border-border px-3 py-2">
                  <span className="text-lg font-semibold tabular-nums">{done[k]}</span> <span className="text-muted">{label}</span>
                </li>
              ))}
          </ul>
        </div>
      ) : analysis ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="accent">{counts.create} nouveau(x)</Badge>
            <Badge tone="success">{counts.update} mis à jour</Badge>
            {removeMissing && plan!.deletions.length > 0 && <Badge tone="danger">{plan!.deletions.length} supprimé(s)</Badge>}
            {analysis.preview.unregistered > 0 && <Badge tone="danger">{analysis.preview.unregistered} désinscrit(s)</Badge>}
            {counts.skip > 0 && <Badge>{counts.skip} ignoré(s)</Badge>}
            <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted">
              {analysis.result.method === "ai" ? (
                <>
                  <Sparkles className="size-3.5" /> Lu par l'IA
                </>
              ) : analysis.result.method === "ocr" ? (
                "Lu par OCR (document scanné)"
              ) : (
                "Lu par le lecteur intégré"
              )}
              {analysis.result.meta.declaredTotal != null && ` · le document annonce ${analysis.result.meta.declaredTotal} personne(s)`}
            </span>
          </div>
          {analysis.result.warnings.length > 0 && (
            <Alert tone="warning">
              <ul className="list-disc space-y-0.5 pl-4">
                {analysis.result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </Alert>
          )}
          {people.length === 0 ? (
            <Alert tone="danger">Aucun voyageur n'a été trouvé dans ce fichier.{data.aiAvailable && " Essayez la lecture IA."}</Alert>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/70 text-left text-xs text-muted">
                  <tr>
                    <th className="w-8 px-2 py-2" />
                    <th className="px-2 py-2 font-medium">État</th>
                    <th className="px-2 py-2 font-medium">Civ.</th>
                    <th className="px-2 py-2 font-medium">Nom</th>
                    <th className="px-2 py-2 font-medium">Prénom</th>
                    {kind === "rooming" && (
                      <>
                        <th className="px-2 py-2 font-medium">Ch.</th>
                        <th className="px-2 py-2 font-medium">Type</th>
                        <th className="px-2 py-2 font-medium">Départ</th>
                      </>
                    )}
                    {kind === "apis" && (
                      <>
                        <th className="px-2 py-2 font-medium">Nom JF</th>
                        <th className="px-2 py-2 font-medium">Naissance</th>
                        <th className="px-2 py-2 font-medium">Lieu</th>
                        <th className="px-2 py-2 font-medium">Nat.</th>
                        <th className="px-2 py-2 font-medium">Pièce</th>
                        <th className="px-2 py-2 font-medium">N°</th>
                        <th className="px-2 py-2 font-medium">Émission</th>
                        <th className="px-2 py-2 font-medium">Expiration</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {people.map((p, i) => {
                    const row = plan!.rows[i];
                    const off = excluded.has(i);
                    return (
                      <tr key={i} className={cn(off && "opacity-40")}>
                        <td className="px-2 py-1">
                          <input type="checkbox" checked={!off} onChange={() => toggle(i)} aria-label="Inclure" className="accent-[var(--accent)]" />
                        </td>
                        <td className="px-2 py-1">
                          {off ? (
                            <Badge>Ignoré</Badge>
                          ) : row?.action === "update" ? (
                            <Badge tone="success" title={row.matchedBy === "partial" ? "Rapproché sur une partie du nom" : undefined}>
                              Mise à jour{row.matchedBy === "partial" || row.matchedBy === "birthdate" ? " ≈" : ""}
                            </Badge>
                          ) : (
                            <Badge tone="accent">Nouveau</Badge>
                          )}
                          {p.isTourLeader && <Badge className="ml-1">TL</Badge>}
                        </td>
                        <td className="px-1 py-1">
                          <select value={p.civility ?? ""} onChange={(e) => update(i, { civility: (e.target.value || null) as ParsedPerson["civility"] })} className="field h-8 w-[4.5rem] px-1.5 py-0">
                            <option value="" />
                            <option>Mr</option>
                            <option>Mme</option>
                            <option>Mlle</option>
                            <option>Enf</option>
                          </select>
                        </td>
                        <td className="px-1 py-1">
                          <Cell value={p.lastName} onChange={(v) => update(i, { lastName: v.toUpperCase() })} className="min-w-32 font-medium" />
                        </td>
                        <td className="px-1 py-1">
                          <Cell value={p.firstName} onChange={(v) => update(i, { firstName: v.toUpperCase() })} className="min-w-28" />
                        </td>
                        {kind === "rooming" && (
                          <>
                            <td className="px-1 py-1">
                              <input
                                type="number"
                                min={1}
                                value={p.roomRef ? roomNumbers.get(p.roomRef) ?? "" : ""}
                                onChange={(e) => update(i, { roomRef: e.target.value ? `u${e.target.value}` : null })}
                                className="field h-8 w-16 px-1.5 py-0 tabular-nums"
                              />
                            </td>
                            <td className="px-1 py-1">
                              <select value={p.roomType ?? ""} onChange={(e) => update(i, { roomType: (e.target.value || null) as ParsedPerson["roomType"] })} className="field h-8 w-28 px-1.5 py-0">
                                <option value="">—</option>
                                {Object.entries(ROOM_LABEL).map(([k, v]) => (
                                  <option key={k} value={k}>{v}</option>
                                ))}
                              </select>
                            </td>
                            <td className="px-1 py-1">
                              <Cell value={p.departureCity ?? ""} onChange={(v) => update(i, { departureCity: v.toUpperCase() || null })} className="w-28" />
                            </td>
                          </>
                        )}
                        {kind === "apis" && (
                          <>
                            <td className="px-1 py-1"><Cell value={p.maidenName ?? ""} onChange={(v) => update(i, { maidenName: v.toUpperCase() || null })} className="w-28" /></td>
                            <td className="px-1 py-1"><DateCell value={p.birthDate} onChange={(v) => update(i, { birthDate: v })} /></td>
                            <td className="px-1 py-1"><Cell value={p.birthPlace ?? ""} onChange={(v) => update(i, { birthPlace: v.toUpperCase() || null })} className="w-28" /></td>
                            <td className="px-1 py-1"><Cell value={p.nationality ?? ""} onChange={(v) => update(i, { nationality: v.toUpperCase() || null })} className="w-14" /></td>
                            <td className="px-1 py-1">
                              <select value={p.docType ?? ""} onChange={(e) => update(i, { docType: (e.target.value || null) as ParsedPerson["docType"] })} className="field h-8 w-14 px-1.5 py-0">
                                <option value="" />
                                <option value="P">P</option>
                                <option value="I">I</option>
                              </select>
                            </td>
                            <td className="px-1 py-1"><Cell value={p.docNumber ?? ""} onChange={(v) => update(i, { docNumber: v.toUpperCase().replace(/\s+/g, "") || null })} className="w-28 font-mono" /></td>
                            <td className="px-1 py-1"><DateCell value={p.docIssueDate} onChange={(v) => update(i, { docIssueDate: v })} /></td>
                            <td className="px-1 py-1"><DateCell value={p.docExpiryDate} onChange={(v) => update(i, { docExpiryDate: v })} /></td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {removeMissing && plan!.deletions.length > 0 && (
            <Alert tone="danger">
              <strong>Absents du fichier, ils seront supprimés du dossier :</strong> {plan!.deletions.map((d) => d.name).join(", ")}.
              <button className="ml-2 underline" onClick={() => setRemoveMissing(false)}>
                Ne pas supprimer
              </button>
            </Alert>
          )}
          <p className="text-xs text-muted">
            Vous pouvez corriger les valeurs avant d'importer. Les lignes décochées sont ignorées sans supprimer les voyageurs existants.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files[0];
              if (f) setFile(f);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition",
              dragging ? "border-accent bg-accent-soft" : "border-border hover:border-accent/50 hover:bg-surface-2/60",
            )}
          >
            <Upload className="size-6 text-muted" />
            {file ? (
              <span className="text-sm font-medium">{file.name} <span className="font-normal text-muted">({Math.round(file.size / 1024)} Ko)</span></span>
            ) : (
              <span className="text-sm">
                <span className="font-medium text-accent">Choisissez un fichier</span> ou déposez-le ici
              </span>
            )}
            <span className="text-xs text-muted">Word, Excel, CSV, PDF, scan ou photo · 4 Mo max.</span>
            <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            {me.isSuperadmin && (
              <div>
                <label className="label">Agence concernée</label>
                <select
                  value={agencyId}
                  onChange={(e) => {
                    setAgencyId(e.target.value);
                    setDeparture(data.agencies.find((a) => a.id === e.target.value)?.defaultDeparture ?? "");
                  }}
                  className="field"
                >
                  {data.agencies.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            )}
            {kind === "excursion" && (
              <div>
                <label className="label">Excursion</label>
                <select value={excId} onChange={(e) => setExcId(e.target.value)} className="field">
                  {data.excursions.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </div>
            )}
            {kind !== "excursion" && (
              <div>
                <label className="label" htmlFor="import-departure">Ville de départ</label>
                <input
                  id="import-departure"
                  list="departure-cities"
                  value={departure}
                  onChange={(e) => setDeparture(e.target.value.toUpperCase())}
                  placeholder="Choisir ou saisir…"
                  className="field uppercase"
                />
                <datalist id="departure-cities">
                  {DEPARTURE_CITIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                {departure && (
                  <label className="mt-1.5 flex items-center gap-2 text-xs text-muted">
                    <input type="checkbox" checked={overrideDeparture} onChange={(e) => setOverrideDeparture(e.target.checked)} className="accent-[var(--accent)]" />
                    Remplacer aussi les départs indiqués dans le fichier
                  </label>
                )}
              </div>
            )}
            {kind === "rooming" && (
              <div>
                <label className="label">État de la vente</label>
                <select value={saleStatus} onChange={(e) => setSaleStatus(e.target.value)} className="field">
                  <option value="confirmed">Confirmé</option>
                  <option value="request">Request</option>
                  <option value="option">Option</option>
                </select>
              </div>
            )}
          </div>
          {kind !== "excursion" && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
              <span>
                Supprimer du dossier les clients de l'agence absents de ce fichier
                <span className="block text-xs text-muted">
                  {kind === "rooming" ? "Recommandé : la rooming list reçue fait foi." : "Laissez décoché si le fichier ne contient qu'une partie des passagers."}
                </span>
              </span>
            </label>
          )}
          {data.aiAvailable && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
              <span>
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="size-3.5" /> Forcer la lecture par l'IA
                </span>
                <span className="block text-xs text-muted">
                  Sinon, les scans et photos sont lus par OCR (gratuit) ; l'IA n'intervient qu'en dernier recours.
                </span>
              </span>
            </label>
          )}
        </div>
      )}
      {error && <Alert tone="danger" className="mt-4">{error}</Alert>}
    </Modal>
  );
}

function Cell({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  return <input value={value} onChange={(e) => onChange(e.target.value)} className={cn("field h-8 px-2 py-0", className)} />;
}

function DateCell({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return <input type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className="field h-8 w-36 px-1.5 py-0" />;
}
