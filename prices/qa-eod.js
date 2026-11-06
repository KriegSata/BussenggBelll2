/*
 * QA harness for the EOD / spoiled food flow on branch update-spoiled-food.
 * Runs against a disposable PostgreSQL database, never the supplied one.
 *
 *   $env:DATABASE_URL = "postgresql://postgres:PASSWORD@localhost:5432/postgres"
 *   $env:PGSSL = "disable"
 *   node qa-eod.js
 *
 * Safe to delete. Not part of the test suite.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tong-qa-"));
process.env.TONG_DATA_DIR = testDataDir;

let server, db, cleanupDatabase;
let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) { passed++; console.log(`  PASS  ${name}`); }
  else { failures.push({ name, detail }); console.log(`  FAIL  ${name}${detail ? ` -> ${detail}` : ""}`); }
}

let baseUrl;
async function request(pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { "content-type": "application/json", "x-user-id": "owner-1", ...(options.headers || {}) }
  });
  return { response, status: response.status, body: await response.json().catch(() => null) };
}

const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const eod = (role, service, payload) => request("/api/eod", {
  method: "POST",
  headers: { "x-user-id": role === "WAITER" ? "waiter-1" : role === "KITCHEN" ? "kitchen-1" : "accountant-1" },
  body: JSON.stringify({ date: today, service, payload })
});

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required, pointing at a PostgreSQL server with CREATE DATABASE permission.");
  cleanupDatabase = await require("./tests/helpers/postgres").createTestDatabase();
  ({ server } = require("./src/server"));
  ({ db } = require("./src/db"));
  await require("./src/db").ready;
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  console.log(`\nEOD spoiled food QA · ${today}\n`);

  console.log("Role gating");
  check("manager cannot read staff EOD", (await request(`/api/eod?date=${today}&service=ALL`, { headers: { "x-user-id": "manager-1" } })).status === 403);
  check("owner cannot read staff EOD", (await request(`/api/eod?date=${today}&service=ALL`, { headers: { "x-user-id": "owner-1" } })).status === 403);
  check("waiter can read own EOD", (await request(`/api/eod?date=${today}&service=DINNER`, { headers: { "x-user-id": "waiter-1" } })).status === 200);
  check("waiter cannot read the manager inbox", (await request("/api/eod/submissions", { headers: { "x-user-id": "waiter-1" } })).status === 403);
  check("bad date is refused", (await request(`/api/eod?date=2026-13-40&service=DINNER`, { headers: { "x-user-id": "waiter-1" } })).status === 400);
  check("bad service is refused", (await request(`/api/eod?date=${today}&service=BRUNCH`, { headers: { "x-user-id": "waiter-1" } })).status === 400);

  console.log("\nWaiter spoiled food rules");
  const missingReason = await eod("WAITER", "DINNER", { clockIn: "15:00", clockOut: "23:00", spoiledFood: "2 kg shrimp", wasteNotes: "" });
  check("spoiled food without waste details is refused", missingReason.status === 400, `status ${missingReason.status}`);
  check("refusal explains where to put the reason", /waste/i.test(missingReason.body?.error || ""), missingReason.body?.error);

  const noClock = await eod("WAITER", "DINNER", { clockIn: "", clockOut: "23:00", spoiledFood: "", wasteNotes: "" });
  check("missing attendance time is refused", noClock.status === 400, `status ${noClock.status}`);

  const whitespace = await eod("WAITER", "CATERING", { clockIn: "09:00", clockOut: "17:00", spoiledFood: "   ", wasteNotes: "", handoverNotes: "" });
  check("whitespace-only spoiled food is treated as empty", whitespace.status === 201, `status ${whitespace.status} ${whitespace.body?.error || ""}`);
  check("whitespace-only spoiled food stores an empty string", whitespace.body?.report?.payload?.spoiledFood === "", JSON.stringify(whitespace.body?.report?.payload?.spoiledFood));

  const legacy = await eod("WAITER", "ALL", { clockIn: "09:00", clockOut: "17:00", spoiledKilos: 5, wasteNotes: "Dropped tray" });
  check("a payload using the old spoiledKilos field is accepted", legacy.status === 201, `status ${legacy.status} ${legacy.body?.error || ""}`);
  check("the old spoiledKilos value is not stored", legacy.status === 201 && legacy.body?.report?.payload?.spoiledKilos === undefined, JSON.stringify(legacy.body?.report?.payload));

  const submitted = await eod("WAITER", "DINNER", { clockIn: "15:00", clockOut: "23:00", guestCount: 40, spoiledFood: "2 kg shrimp, 1 kg fish", freezerFoodTaken: "Humba 4kg", refillDishes: "Sinigang 3kg", wasteNotes: "Power outage overnight", handoverNotes: "Buffet reset" });
  check("a complete waiter EOD is accepted", submitted.status === 201, `status ${submitted.status} ${submitted.body?.error || ""}`);
  check("spoiled food text is stored verbatim", submitted.body?.report?.payload?.spoiledFood === "2 kg shrimp, 1 kg fish", submitted.body?.report?.payload?.spoiledFood);
  check("fields outside the role list are dropped", submitted.body?.report?.payload?.guestCount === undefined);
  check("attendance times are stored", submitted.body?.report?.payload?.clockIn === "15:00" && submitted.body?.report?.payload?.clockOut === "23:00");
  check("a new submission is SUBMITTED", submitted.body?.report?.status === "SUBMITTED", submitted.body?.report?.status);
  check("reference follows the EOD-date-station-service pattern", /^EOD-\d{8}-waiter-1-DINNER$/.test(submitted.body?.report?.reference || ""), submitted.body?.report?.reference);

  const duplicate = await eod("WAITER", "DINNER", { clockIn: "15:00", clockOut: "23:00", spoiledFood: "3 kg", wasteNotes: "Second entry" });
  check("a second EOD for the same date and service is refused", duplicate.status === 409, `status ${duplicate.status}`);

  const noWaste = await eod("WAITER", "LUNCH", { clockIn: "09:00", clockOut: "15:00", spoiledFood: "x".repeat(50) });
  check("omitting waste details entirely still blocks spoiled food", noWaste.status === 400, `status ${noWaste.status}`);

  const huge = await eod("WAITER", "LUNCH", { clockIn: "09:00", clockOut: "15:00", spoiledFood: "x".repeat(2001), wasteNotes: "big" });
  check("spoiled food over 2000 characters is refused", huge.status === 400, `status ${huge.status}`);

  const yearZero = await request("/api/eod", { method: "POST", headers: { "x-user-id": "kitchen-1" }, body: JSON.stringify({ date: "0000-01-01", service: "LUNCH", payload: { spoiledFood: "", wasteNotes: "" } }) });
  const yearZeroRead = await request("/api/eod?date=0000-01-01&service=LUNCH", { headers: { "x-user-id": "kitchen-1" } });
  check("year 0000 submit and read agree", yearZero.status === yearZeroRead.status, `submit ${yearZero.status}, read ${yearZeroRead.status}`);

  console.log("\nKitchen spoiled food rules");
  const kitchenReheat = await eod("KITCHEN", "LUNCH", { spoiledFood: "1 kg rice", wasteNotes: "", reheatedFood: "Humba 2kg", reheatFor: "" });
  check("reheated food without a destination is refused", kitchenReheat.status === 400, `status ${kitchenReheat.status}`);
  const kitchenSpoiled = await eod("KITCHEN", "CATERING", { spoiledFood: "1 kg rice", wasteNotes: "" });
  check("kitchen spoiled food without waste details is refused", kitchenSpoiled.status === 400, `status ${kitchenSpoiled.status}`);
  const kitchenOk = await eod("KITCHEN", "LUNCH", { spoiledFood: "", freezerFoodTaken: "", cookedDishes: "Sinigang 8kg", reheatedFood: "Humba 2kg", reheatFor: "DINNER", wasteNotes: "", handoverNotes: "" });
  check("a complete kitchen EOD is accepted", kitchenOk.status === 201, `status ${kitchenOk.status} ${kitchenOk.body?.error || ""}`);
  check("kitchen summary carries raw and cooked kilos", kitchenOk.body?.report?.payload?.cookedDishes === "Sinigang 8kg");

  console.log("\nManager review cycle");
  const reportId = submitted.body?.report?.id;
  const waiterReport = ws => request(ws, { headers: { "x-user-id": "waiter-1" } });
  if (!reportId) {
    check("review cycle ran", false, "no waiter report was created");
  } else {
    const inbox = await request("/api/eod/submissions", { headers: { "x-user-id": "manager-1" } });
    check("the manager inbox lists the submission", (inbox.body?.reports || []).some((row) => row.id === reportId));
    const filtered = await request("/api/eod/submissions?status=SUBMITTED", { headers: { "x-user-id": "manager-1" } });
    check("the status filter returns only matching reports", (filtered.body?.reports || []).length > 0 && (filtered.body?.reports || []).every((row) => row.status === "SUBMITTED"));
    check("the inbox carries the submitted payload", (inbox.body?.reports || []).find((row) => row.id === reportId)?.payload?.spoiledFood === "2 kg shrimp, 1 kg fish");

    const emptyNote = await request(`/api/eod/submissions/${reportId}/correction`, { method: "POST", headers: { "x-user-id": "manager-1" }, body: JSON.stringify({ note: "" }) });
    check("a correction without a note is refused", emptyNote.status === 400, `status ${emptyNote.status}`);
    const unknownReport = await request("/api/eod/submissions/999999/review", { method: "POST", headers: { "x-user-id": "manager-1" }, body: JSON.stringify({ note: "" }) });
    check("reviewing a missing report is a 404", unknownReport.status === 404, `status ${unknownReport.status}`);

    const correction = await request(`/api/eod/submissions/${reportId}/correction`, { method: "POST", headers: { "x-user-id": "manager-1" }, body: JSON.stringify({ note: "Confirm the spoiled quantity." }) });
    check("a correction request is accepted", correction.status === 200, `status ${correction.status}`);
    const reopening = await waiterReport(`/api/eod?date=${today}&service=DINNER`);
    check("the form receives the correction note", reopening.body?.submission?.reviewer_note === "Confirm the spoiled quantity.", reopening.body?.submission?.reviewer_note);
    check("the report is CORRECTION_REQUESTED", reopening.body?.submission?.status === "CORRECTION_REQUESTED", reopening.body?.submission?.status);

    const resubmitted = await eod("WAITER", "DINNER", { clockIn: "15:00", clockOut: "23:00", spoiledFood: "2.5 kg shrimp", wasteNotes: "Power outage overnight", handoverNotes: "Buffet reset" });
    check("the waiter can resubmit after a correction", resubmitted.status === 200, `status ${resubmitted.status} ${resubmitted.body?.error || ""}`);
    check("the resubmission is RESUBMITTED", resubmitted.body?.report?.status === "RESUBMITTED", resubmitted.body?.report?.status);
    check("the resubmission keeps the original reference", resubmitted.body?.report?.reference === submitted.body?.report?.reference);
    check("corrected spoiled food replaces the stored text", resubmitted.body?.report?.payload?.spoiledFood === "2.5 kg shrimp");
    check("the correction note is cleared after resubmission", resubmitted.body?.report?.reviewer_note === null, String(resubmitted.body?.report?.reviewer_note));

    const reviewed = await request(`/api/eod/submissions/${reportId}/review`, { method: "POST", headers: { "x-user-id": "owner-1" }, body: JSON.stringify({ note: "Checked." }) });
    check("a review is accepted", reviewed.status === 200, `status ${reviewed.status}`);
    check("the report becomes REVIEWED", reviewed.body?.report?.status === "REVIEWED", reviewed.body?.report?.status);
    const doubleReview = await request(`/api/eod/submissions/${reportId}/review`, { method: "POST", headers: { "x-user-id": "owner-1" }, body: JSON.stringify({ note: "Again" }) });
    check("a reviewed EOD cannot be reviewed twice", doubleReview.status === 409, `status ${doubleReview.status}`);
    const afterReview = await eod("WAITER", "DINNER", { clockIn: "15:00", clockOut: "23:00", spoiledFood: "9 kg", wasteNotes: "Late entry" });
    check("a reviewed EOD cannot be resubmitted", afterReview.status === 409, `status ${afterReview.status}`);
    const summary = await waiterReport(`/api/eod?date=${today}&service=DINNER`);
    check("the saved payload is readable from the summary", summary.body?.submission?.payload?.spoiledFood === "2.5 kg shrimp", summary.body?.submission?.payload?.spoiledFood);
    check("the summary reports the reviewing user name", summary.body?.submission?.reviewer_name === "Tong Owner", summary.body?.submission?.reviewer_name);
    check("submitted reports cannot be re-reviewed after a correction request", (await request(`/api/eod/submissions/${reportId}/correction`, { method: "POST", headers: { "x-user-id": "manager-1" }, body: JSON.stringify({ note: "One more" }) })).status === 409);
  }

  console.log("\nAccountant path is unaffected");
  const accountant = await eod("ACCOUNTANT", "ALL", { paymentMethods: "CASH", activePaymentMethod: "CASH", cashCount: 1250, variance: 0 });
  check("an accountant EOD is accepted", accountant.status === 201, `status ${accountant.status} ${accountant.body?.error || ""}`);
  check("the accountant payload never carries spoiled food", accountant.body?.report?.payload?.spoiledFood === undefined);
  const missingCash = await eod("ACCOUNTANT", "DINNER", { paymentMethods: "CASH,BANK", activePaymentMethod: "CASH", cashCount: "", bankTotal: 100, variance: 0 });
  check("a missing payment total is refused", missingCash.status === 400, `status ${missingCash.status}`);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  for (const failure of failures) console.log(`  FAILED: ${failure.name}${failure.detail ? ` -> ${failure.detail}` : ""}`);
  if (failures.length) process.exitCode = 1;
}

main()
  .catch((error) => { console.error(`QA harness error: ${error.message}`); process.exitCode = 1; })
  .finally(async () => {
    try { if (server) await new Promise((resolve) => server.close(resolve)); } catch {}
    try { if (db) await db.close(); } catch {}
    try { if (cleanupDatabase) await cleanupDatabase(); } catch {}
    try { if (path.resolve(testDataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)) fs.rmSync(testDataDir, { recursive: true, force: true }); } catch {}
  });
