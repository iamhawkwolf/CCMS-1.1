// Retention clean-up (T28.3): removes records past the period each consultancy set (or the built-in default), and says how many.
import { db } from "@/lib/db";
import { runRetention } from "@/lib/privacy/service";

export async function runRetentionJob(now: Date): Promise<Record<string, number>> {
  return runRetention(db, now);
}
