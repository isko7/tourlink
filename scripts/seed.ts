/**
 * Initial setup: creates the super admin account.
 *   npm run db:seed            → super admin only (SEED_SUPERADMIN_EMAIL / SEED_SUPERADMIN_PASSWORD)
 *   npm run db:seed -- --demo  → + demo agencies and users
 */
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";

const DEMO_AGENCIES = [
  // Fictional agencies, for local testing only.
  { name: "Agence Alpha", shortName: "ALPHA", isMaster: true, color: "9CC2E5", defaultDeparture: null },
  { name: "Agence Bravo", shortName: "BRAVO", isMaster: true, color: "A8D08D", defaultDeparture: null },
  { name: "Agence Charlie", shortName: "CHARLIE", isMaster: false, color: "F4B083", defaultDeparture: null },
  { name: "Agence Delta", shortName: "DELTA", isMaster: false, color: "F6C3FF", defaultDeparture: null },
];

async function main() {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set (on Vercel, connect a Neon database in the Storage tab, then redeploy)");
  const client = postgres(url, { max: 1 });
  const db = drizzle(client, { schema });

  const email = (process.env.SEED_SUPERADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.SEED_SUPERADMIN_PASSWORD ?? "";
  if (!email || password.length < 10) throw new Error("Set SEED_SUPERADMIN_EMAIL and SEED_SUPERADMIN_PASSWORD (at least 10 characters).");

  const existing = await db.query.users.findFirst({ where: eq(sql`lower(${schema.users.email})`, email) });
  if (existing) console.log(`Super admin already exists: ${email}`);
  else {
    await db.insert(schema.users).values({ email, name: "Super administrateur", role: "superadmin", passwordHash: await bcrypt.hash(password, 12) });
    console.log(`Super admin created: ${email}`);
  }

  if (process.argv.includes("--demo")) {
    const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "Demo-TourLink-2026";
    const hash = await bcrypt.hash(demoPassword, 12);
    for (const a of DEMO_AGENCIES) {
      let agency = await db.query.agencies.findFirst({ where: eq(schema.agencies.shortName, a.shortName) });
      if (!agency) [agency] = await db.insert(schema.agencies).values(a).returning();
      const slug = a.shortName.toLowerCase();
      for (const [role, prefix] of [["admin", "admin"], ["user", "agent"]] as const) {
        const userEmail = `${prefix}@${slug}.demo`;
        const found = await db.query.users.findFirst({ where: eq(schema.users.email, userEmail) });
        if (!found) {
          await db.insert(schema.users).values({
            email: userEmail,
            name: `${role === "admin" ? "Admin" : "Agent"} ${a.shortName}`,
            role,
            agencyId: agency.id,
            passwordHash: hash,
          });
        }
      }
    }
    console.log(`Demo agencies ready (accounts admin@<agency>.demo / agent@<agency>.demo, password: ${demoPassword}).`);
  }
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
