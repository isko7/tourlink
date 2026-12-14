import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

function client() {
  // DATABASE_URL (Neon integration default) or POSTGRES_URL (Vercel Postgres naming)
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set (on Vercel, connect a Neon database in the Storage tab, then redeploy)");
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    // Compatible with external poolers (PgBouncer, Supabase, Neon) in transaction mode.
    prepare: false,
  });
}

// Reuse the pool across hot reloads in development.
const pg = globalForDb.pg ?? client();
if (process.env.NODE_ENV !== "production") globalForDb.pg = pg;

export const db = drizzle(pg, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export { schema };
