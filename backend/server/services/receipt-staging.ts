import { getDatabasePool } from "../db.js";

/** Removes unconfirmed receipt analyses past their 24-hour lifetime. Returns how many were deleted. */
export async function deleteExpiredReceiptAnalyses(): Promise<number> {
  const result = await getDatabasePool().query("DELETE FROM receipt_analysis_staging WHERE expires_at < NOW()");
  return result.rowCount ?? 0;
}
