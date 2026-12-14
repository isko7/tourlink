import { NextResponse } from "next/server";
import { canActForAgency, loadTripFor } from "@/lib/auth/permissions";
import { apiHandler } from "@/lib/api";
import { previewImport } from "@/lib/import/apply";
import { resolveScope } from "@/lib/import/scope";
import { aiAvailable, parseFile } from "@/lib/parsing";
import { normCity, normSaleStatus } from "@/lib/parsing/normalize";
import type { ImportKindCode } from "@/lib/parsing/types";

export const maxDuration = 300;

const KINDS = new Set<ImportKindCode>(["rooming", "apis", "excursion"]);

/** Lit un fichier et renvoie un aperçu de l'import (rien n'est écrit en base). */
export const POST = apiHandler<{ params: Promise<{ id: string }> }>(async (req, ctx, actor) => {
  const { id } = await ctx.params;
  const trip = await loadTripFor(actor, id);
  const form = await req.formData();
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "") as ImportKindCode;
  if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
  if (!KINDS.has(kind)) return NextResponse.json({ error: "Type d'import inconnu." }, { status: 400 });
  const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 25);
  if (file.size > maxMb * 1024 * 1024) return NextResponse.json({ error: `Fichier trop volumineux (max ${maxMb} Mo).` }, { status: 413 });

  const { scope, createAgencyId } = await resolveScope(
    actor,
    trip,
    kind,
    (form.get("agencyId") as string) || null,
    (form.get("excursionId") as string) || null,
  );
  if (scope.agencyId && !canActForAgency(actor, scope.agencyId)) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });

  const mode = form.get("mode") === "ai" ? "ai" : "auto";
  const buf = Buffer.from(await file.arrayBuffer());
  const result = await parseFile(kind, buf, file.name, file.type || null, { mode });

  // Valeurs par défaut saisies dans la fenêtre d'import (ville de départ, statut de vente)
  const defaultDeparture = normCity((form.get("defaultDeparture") as string) || null);
  const defaultStatus = normSaleStatus((form.get("defaultStatus") as string) || null);
  for (const p of result.people) {
    if (kind !== "excursion" && !p.departureCity && defaultDeparture) p.departureCity = defaultDeparture;
    if (!p.saleStatus && defaultStatus) p.saleStatus = defaultStatus;
  }
  const removeMissing = form.get("removeMissing") === "true";
  const preview = await previewImport(scope, result.people, removeMissing);
  return NextResponse.json({
    result,
    preview,
    canCreate: Boolean(createAgencyId),
    aiAvailable: aiAvailable(),
    file: { name: file.name, size: file.size },
  });
});
