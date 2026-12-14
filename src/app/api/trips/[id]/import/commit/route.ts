import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canActForAgency, loadTripFor } from "@/lib/auth/permissions";
import { apiHandler } from "@/lib/api";
import { commitImport } from "@/lib/import/apply";
import { resolveScope } from "@/lib/import/scope";
import { matchKey } from "@/lib/parsing/normalize";

const nstr = z.string().max(120).nullable();
const ndate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const PersonSchema = z.object({
  civility: z.enum(["Mr", "Mme", "Mlle", "Enf"]).nullable(),
  lastName: z.string().max(80),
  firstName: z.string().max(80),
  maidenName: nstr,
  gender: z.enum(["H", "F"]).nullable(),
  birthDate: ndate,
  birthPlace: nstr,
  nationality: nstr,
  docType: z.enum(["P", "I"]).nullable(),
  docNumber: nstr,
  docIssueDate: ndate,
  docExpiryDate: ndate,
  docIssuePlace: nstr,
  departureCity: nstr,
  saleStatus: z.enum(["confirmed", "request", "option"]).nullable(),
  isTourLeader: z.boolean(),
  roomRef: nstr,
  roomType: z.enum(["single", "double", "twin", "triple", "quad", "other"]).nullable(),
});
const BodySchema = z.object({
  kind: z.enum(["rooming", "apis", "excursion"]),
  agencyId: z.string().nullable(),
  excursionId: z.string().uuid().nullable(),
  removeMissing: z.boolean(),
  excluded: z.array(z.number().int().nonnegative()).max(5000),
  people: z.array(PersonSchema).max(5000),
  file: z.object({ name: z.string().max(255), size: z.number().int().nonnegative(), method: z.enum(["parser", "ai", "manual"]) }),
  warnings: z.array(z.string().max(500)).max(200),
});

/** Écrit l'import validé dans l'aperçu : les données existantes de l'agence sont écrasées. */
export const POST = apiHandler<{ params: Promise<{ id: string }> }>(async (req, ctx, actor) => {
  const { id } = await ctx.params;
  const trip = await loadTripFor(actor, id);
  const body = BodySchema.parse(await req.json());
  const { scope, createAgencyId, logAgencyId } = await resolveScope(actor, trip, body.kind, body.agencyId, body.excursionId);
  if (scope.agencyId && !canActForAgency(actor, scope.agencyId)) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const people = body.people;
  const excluded = new Set(body.excluded);
  // Lignes vides : ignorées comme si elles avaient été décochées.
  people.forEach((p, i) => {
    if (!p.lastName && !p.firstName && !p.isTourLeader) excluded.add(i);
  });
  if (people.every((_, i) => excluded.has(i))) return NextResponse.json({ error: "Aucune personne à importer." }, { status: 400 });
  const keys = people.map((p, i) => (excluded.has(i) ? "" : matchKey(p.lastName, p.firstName)));
  if (body.kind === "rooming" && keys.some((k, i) => k && keys.indexOf(k) !== i)) {
    return NextResponse.json({ error: "Une même personne apparaît deux fois : corrigez l'aperçu avant d'importer." }, { status: 400 });
  }
  const stats = await commitImport({
    scope,
    people,
    excluded: [...excluded],
    removeMissing: body.removeMissing,
    defaults: {},
    createAgencyId,
    logAgencyId,
    userId: actor.id,
    file: body.file,
    warnings: body.warnings,
  });
  revalidatePath(`/trips/${id}`);
  return NextResponse.json({ stats });
});
