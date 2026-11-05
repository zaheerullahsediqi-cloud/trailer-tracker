import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { rentalBalance } from "../lib/billing";
import { generateRentalStatement, rentalStatementLedger } from "../lib/rental-statement";

const rental = {
  id: "sample", start_date: "2026-01-01", end_date: "2026-03-05",
  status: "completed", rate: 1200, period: "monthly", period_days: 30,
  security_deposit_amount: 400, security_deposit_status: "held",
  renters: { name: "Sample Customer" },
  trailers: { year: 2019, make: "Transcraft", model: "Flatbed", vin: "1TTF532A0K3097693", plate: "SAMPLE", unit_number: "08" },
};
const date = "2026-04-01";
const invoices = [
  { rental_id: rental.id, period_start: "2026-02-01", created_at: "2026-02-01", amount: 1000, invoice_number: "INV-001" },
  { rental_id: rental.id, period_start: "2026-02-01", created_at: "2026-02-02", amount: 1000, invoice_number: "INV-002" },
];
const payments = [
  { rental_id: rental.id, payment_date: "2026-02-07", amount: 800, method: "bank_transfer" },
  { rental_id: "other", payment_date: "2026-02-07", amount: 999 },
  { rental_id: rental.id, payment_date: "2026-04-02", amount: 999 },
];

test("statement reconciles completed rental charges, invoice snapshots and unlinked payments", () => {
  const statement = rentalStatementLedger(rental, payments, invoices, date);
  assert.deepEqual(statement.rows.map(row => row.runningBalance), [100000, 20000, 140000]);
  assert.match(statement.rows[0].description, /INV-002/);
  assert.equal(statement.totalPaid, 80000);
  assert.equal(statement.overdue / 100, rentalBalance(rental, payments, invoices, date).overdue);
});

test("statement excludes upcoming rent and paginates long histories", async () => {
  const active = { ...rental, end_date: null, status: "active" };
  const beforeDue = rentalStatementLedger(active, [], [], "2026-01-29");
  assert.equal(beforeDue.totalCharges, 0);
  const bytes = await generateRentalStatement(active, [], [], "2031-04-01", "Sample Freight");
  assert.ok((await PDFDocument.load(bytes)).getPageCount() > 1);
});
