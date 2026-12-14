import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { KIND_LABEL } from "@/lib/format";
import type { WorkspaceData } from "./types";

const STAT_LABEL: Record<string, string> = {
  created: "ajouté(s)",
  updated: "mis à jour",
  deleted: "supprimé(s)",
  rooms: "chambre(s)",
  registered: "inscrit(s)",
  unregistered: "désinscrit(s)",
  skipped: "ignoré(s)",
};

export function HistoryTab({ data }: { data: WorkspaceData }) {
  return (
    <Card>
      <CardHeader title="Historique des imports" description="Les 100 derniers fichiers chargés dans ce dossier." />
      {data.imports.length === 0 ? (
        <Empty title="Aucun import pour l'instant" />
      ) : (
        <ul className="divide-y divide-border">
          {data.imports.map((i) => (
            <li key={i.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <span className="w-36 shrink-0 text-xs tabular-nums text-muted">
                {new Date(i.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">{KIND_LABEL[i.kind]}</Badge>
                  <span className="font-medium">{i.fileName}</span>
                  {i.method === "ai" && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <Sparkles className="size-3" /> IA
                    </span>
                  )}
                  {i.method === "ocr" && <span className="text-xs text-muted">OCR</span>}
                </div>
                <div className="mt-0.5 text-xs text-muted">
                  {i.agencyName}
                  {i.userName && ` · ${i.userName}`}
                  {i.excursionName && ` · ${i.excursionName}`}
                  {" · "}
                  {Object.entries(i.stats)
                    .filter(([, n]) => n)
                    .map(([k, n]) => `${n} ${STAT_LABEL[k] ?? k}`)
                    .join(", ") || "aucun changement"}
                </div>
                {i.warnings.length > 0 && <div className="mt-1 text-xs text-warning">{i.warnings.join(" · ")}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
