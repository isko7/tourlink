import { NextResponse } from "next/server";
import { db } from "@/db";
import { purgeExpiredData } from "@/lib/retention";

export const maxDuration = 300;

/**
 * Daily retention job, called by Vercel Cron (see vercel.json). Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`; any other caller is rejected.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await purgeExpiredData(db);
  console.log("retention purge", result);
  return NextResponse.json(result);
}
