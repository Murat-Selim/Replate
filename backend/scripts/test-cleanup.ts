import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import express from "express";
import { Pool } from "pg";

// Set before the server modules load .env, so the test can never reach the real database.
Object.assign(process.env, { DATABASE_URL: "postgres://test@127.0.0.1/cleanup-test", DATABASE_SSL: "", CRON_SECRET: "" });
const queries: string[] = [];
let databaseDown = false;
Pool.prototype.query = (async (sql: string) => {
  queries.push(sql);
  if (databaseDown) throw new Error("private database detail");
  return { rows: [], rowCount: 2 };
}) as never;

const { default: cronRouter } = await import("../server/routes/cron.js");
const server = express().use("/api/cron", cronRouter).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const { path } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")).crons[0];
const call = (authorization?: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { headers: authorization ? { authorization } : {} });

try {
  assert.equal((await call("Bearer ")).status, 401, "closed while CRON_SECRET is not set");
  process.env.CRON_SECRET = "offline-cron-secret";
  assert.equal((await call()).status, 401);
  assert.equal((await call("Bearer wrong")).status, 401);
  assert.equal(queries.length, 0, "unauthorized calls never reach the database");

  const cleaned = await call("Bearer offline-cron-secret");
  assert.equal(cleaned.status, 200);
  assert.deepEqual(await cleaned.json(), { success: true, deleted: 2 });
  assert.deepEqual(queries, ["DELETE FROM receipt_analysis_staging WHERE expires_at < NOW()"], "only expired analyses are deleted");

  databaseDown = true;
  const failed = await call("Bearer offline-cron-secret");
  assert.equal(failed.status, 500);
  assert(!(await failed.text()).includes("private database detail"));
  console.log("Cleanup checks passed.");
} finally {
  server.closeAllConnections();
  server.close();
}
