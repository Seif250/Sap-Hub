/**
 * Verification & benchmark script for SapODataClient (prints non-PII summaries only).
 *
 * Usage:
 *   node scripts/sap_odata_client/example_usage.js
 *
 * Reads session cookie from SAP_COOKIE env var or server/runtime/active_cookie.txt.
 */

const fs = require("fs");
const path = require("path");
const { SapODataClient, TEACHING_CENTRES } = require("./api_client");

function loadCookie() {
  if (process.env.SAP_COOKIE) return process.env.SAP_COOKIE.trim();
  const runtimeCookie = path.resolve(__dirname, "../../server/runtime/active_cookie.txt");
  if (fs.existsSync(runtimeCookie)) {
    return fs.readFileSync(runtimeCookie, "utf8").trim();
  }
  throw new Error("No SAP cookie found. Set SAP_COOKIE env var or sign in via SAP-Hub first.");
}

async function main() {
  const client = new SapODataClient({ cookie: loadCookie() });

  // 1. All 6 Egypt Teaching Centres in parallel
  const t0 = Date.now();
  const allClasses = await client.getAllEgyptClasses("2026");
  console.log(`[OK] getAllEgyptClasses(2026): ${allClasses.length} classes across 6 centres in ${Date.now() - t0}ms`);

  // Show breakdown by centre
  const byCentre = {};
  for (const c of allClasses) {
    byCentre[c.centreShort || c.centreKey] = (byCentre[c.centreShort || c.centreKey] || 0) + 1;
  }
  console.log("     By centre:", byCentre);

  // 2. Fetch session dates/times for first Agouza Adult English (AGU-BCE) class
  const sampleClass = allClasses.find((c) => c.courseCode === "AGU-BCE") || allClasses[0];
  if (sampleClass) {
    const t1 = Date.now();
    const sessions = await client.getClassSchedule(sampleClass.eventId);
    console.log(
      `[OK] getClassSchedule(${sampleClass.eventId} / ${sampleClass.courseCode}): ${sessions.length} sessions in ${Date.now() - t1}ms`
    );
    if (sessions[0]) {
      console.log("     First session:", sessions[0]);
    }
  }

  // 3. Sessions/Periods catalog
  const t2 = Date.now();
  const periods = await client.getSessions();
  console.log(`[OK] getSessions(): ${periods.length} academic periods in ${Date.now() - t2}ms`);
}

main().catch((err) => {
  console.error("[FAIL]", err.message);
  process.exit(1);
});
