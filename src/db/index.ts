import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

function client() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL n'est pas défini");
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    // Compatible avec les poolers externes (PgBouncer, Supabase, Neon) en mode transaction.
    prepare: false,
  });
}

// Réutilise le pool entre les rechargements à chaud en développement.
const pg = globalForDb.pg ?? client();
if (process.env.NODE_ENV !== "production") globalForDb.pg = pg;

export const db = drizzle(pg, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export { schema };
