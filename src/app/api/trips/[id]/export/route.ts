import { NextResponse } from "next/server";
import { loadTripFor, visibleAgencyFilter } from "@/lib/auth/permissions";
import { apiHandler } from "@/lib/api";
import { roomingDocx } from "@/lib/export/docx";
import { loadExportData } from "@/lib/export/load";
import { buildApis, buildExcursion, buildRooming } from "@/lib/export/model";
import { apisPdf, excursionsPdf, roomingPdf } from "@/lib/export/pdf";
import { apisCsv, apisXlsx, excursionsXlsx, roomingXlsx } from "@/lib/export/xlsx";

export const maxDuration = 120;

const MIME: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  csv: "text/csv; charset=utf-8",
};

function slug(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase()
    .slice(0, 50);
}

/** Merged exports: rooming list, APIS, excursions (one or all). */
export const GET = apiHandler<{ params: Promise<{ id: string }> }>(async (req, ctx, actor) => {
  const { id } = await ctx.params;
  const trip = await loadTripFor(actor, id);
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const format = url.searchParams.get("format") ?? "xlsx";
  const excursionId = url.searchParams.get("excursionId") ?? "all";
  // Rooming lists and excursions hold no identity details: everyone exports the whole trip.
  // APIS holds identity details: agencies that do not manage the trip only export their own clients.
  const data = await loadExportData(id, type === "apis" ? visibleAgencyFilter(actor, trip) : null);
  const day = new Date().toISOString().slice(0, 10).split("-").reverse().join(".");
  const base = slug(data.trip.name);

  let body: Buffer;
  let name: string;
  if (type === "rooming" && ["docx", "pdf", "xlsx"].includes(format)) {
    const m = buildRooming(data.trip, data.agencies, data.rooms, data.travelers);
    body = format === "docx" ? await roomingDocx(m) : format === "pdf" ? await roomingPdf(m) : await roomingXlsx(m);
    name = `ROOMING_LIST_${base}_${day}.${format}`;
  } else if (type === "apis" && ["xlsx", "csv", "pdf"].includes(format)) {
    const rows = buildApis(data.agencies, data.travelers);
    body = format === "csv" ? apisCsv(rows) : format === "pdf" ? await apisPdf(rows, `APIS ${data.trip.name}`) : await apisXlsx(rows);
    name = `APIS_${base}_${day}.${format}`;
  } else if (type === "excursion" && ["xlsx", "pdf"].includes(format)) {
    const list = excursionId === "all" ? data.excursions : data.excursions.filter((e) => e.id === excursionId);
    if (!list.length) return NextResponse.json({ error: "Excursion introuvable." }, { status: 404 });
    const models = list.map((e) => buildExcursion(e, data.agencies, data.travelers));
    body = format === "pdf" ? await excursionsPdf(models) : await excursionsXlsx(models);
    name = list.length === 1 ? `EXCURSION_${slug(list[0].name)}_${day}.${format}` : `EXCURSIONS_${base}_${day}.${format}`;
  } else {
    return NextResponse.json({ error: "Export inconnu." }, { status: 400 });
  }
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": MIME[format],
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
});
