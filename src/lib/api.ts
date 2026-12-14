import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ForbiddenError, NotFoundError } from "@/lib/auth/permissions";
import { getActor, type Actor } from "@/lib/auth/session";
import { UnsupportedFileError } from "@/lib/parsing/extract";

/** Enveloppe commune des routes d'API : session obligatoire, erreurs métier en JSON. */
export function apiHandler<C>(fn: (req: Request, ctx: C, actor: Actor) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });
    try {
      return await fn(req, ctx, actor);
    } catch (e) {
      if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 });
      if (e instanceof NotFoundError) return NextResponse.json({ error: e.message }, { status: 404 });
      if (e instanceof UnsupportedFileError) return NextResponse.json({ error: e.message }, { status: 422 });
      if (e instanceof ZodError) return NextResponse.json({ error: "Données invalides", issues: e.issues }, { status: 400 });
      console.error(e);
      return NextResponse.json({ error: (e as Error).message || "Erreur interne" }, { status: 500 });
    }
  };
}
