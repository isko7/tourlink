/** Manual run of the GDPR retention job: `npm run db:purge`. */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { purgeExpiredData, retentionMonths } from "../src/lib/retention";

async function main() {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = postgres(url, { max: 1 });
  const result = await purgeExpiredData(drizzle(client, { schema }));
  console.log(`Retention: ${retentionMonths()} month(s) after the return date.`, result);
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
