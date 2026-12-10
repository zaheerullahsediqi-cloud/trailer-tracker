import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { rentalBillingDetails } from "./billing";
import type { RentalTrailerSwap } from "./rental-trailer-history";
import { safeText } from "./pdf-text";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => currency.format(cents / 100);
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

export function rentalStatementLedger(rental: any, payments: any[], invoices: any[], date: string) {
  const { charges, invoiceNumbers, balance } = rentalBillingDetails(rental, payments, invoices, date);
  const entries = [...charges].filter(([due]) => due <= date).map(([due, amount]) => ({
    date: due,
    description: invoiceNumbers.get(due) ? "Rent charge / " + invoiceNumbers.get(due) : "Rent charge",
    charge: amount,
    payment: 0,
  }));
  for (const payment of payments) {
    if (payment.rental_id !== rental.id || payment.payment_date > date) continue;
    entries.push({
      date: payment.payment_date,
      description: ["Payment", payment.method?.replace(/_/g, " "), payment.reference].filter(Boolean).join(" / "),
      charge: 0,
      payment: cents(payment.amount),
    });
  }
  // Charges appear first when a payment and charge share a date.
  entries.sort((a, b) => a.date.localeCompare(b.date) || Number(!!a.payment) - Number(!!b.payment));
  let totalCharges = 0;
  let totalPaid = 0;
  const rows = entries.map(entry => {
    totalCharges += entry.charge;
    totalPaid += entry.payment;
    return { ...entry, runningBalance: totalCharges - totalPaid };
  });
  return { rows, totalCharges, totalPaid, overdue: cents(balance.overdue), needsReview: balance.needsReview };
}

export async function generateRentalStatement(rental: any, payments: any[], invoices: any[], date: string, companyName: string, swaps: RentalTrailerSwap[] = []) {
  const ledger = rentalStatementLedger(rental, payments, invoices, date);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Rental Statement");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.08, 0.15, 0.27);
  const muted = rgb(0.31, 0.37, 0.45);
  const white = rgb(1, 1, 1);
  const pale = rgb(0.94, 0.96, 0.99);
  let page = pdf.addPage([612, 792]);
  let y = 682;
  function write(value: string, x: number, baseline: number, size = 10, font = regular, color = navy) {
    page.drawText(safeText(value).replace(/\s+/g, " "), { x, y: baseline, size, font, color });
  }
  function lines(value: string, width: number, size = 10) {
    const result: string[] = [];
    let line = "";
    for (const word of safeText(value).split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (regular.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) result.push(line);
      line = "";
      for (const char of word) {
        if (regular.widthOfTextAtSize(line + char, size) > width) {
          result.push(line);
          line = "";
        }
        line += char;
      }
    }
    if (line) result.push(line);
    return result;
  }
  function header() {
    page.drawRectangle({ x: 0, y: 710, width: 612, height: 82, color: navy });
    write(lines(companyName, 528, 12)[0] || "Trailer Tracker", 42, 758, 12, regular, white);
    write("Rental Statement", 42, 727, 23, bold, white);
    write("As of " + date, 471, 730, 10, regular, white);
    y = 682;
  }
  function nextPage() {
    page = pdf.addPage([612, 792]);
    header();
  }
  function paragraph(value: string) {
    for (const line of lines(value, 528)) {
      if (y < 62) nextPage();
      write(line, 42, y);
      y -= 15;
    }
  }
  const trailer = rental.trailers;
  header();
  paragraph("Renter: " + rental.renters.name);
  paragraph("Current trailer: " + [trailer.year, trailer.make, trailer.model].filter(Boolean).join(" "));
  paragraph("Unit: " + (trailer.unit_number || "Unassigned") + "   /   VIN: " + trailer.vin + "   /   Plate: " + (trailer.plate || "On file"));
  paragraph("Started: " + rental.start_date + "   /   Ended: " + (rental.end_date || (rental.status === "active" ? "Active" : "Date unavailable")));
  const period = rental.period === "custom" ? "every " + rental.period_days + " days" : rental.period;
  paragraph("Current agreed rate: " + money(cents(rental.rate)) + " " + period);
  if (swaps.length) {
    y -= 10;
    paragraph("Trailer swap history (rental and payments continue across these trailers)");
    for (const swap of swaps) {
      paragraph(swap.swap_date + " / Returned: " + (swap.from_snapshot.unit_number || "Unassigned #") + " / VIN " + swap.from_snapshot.vin);
      paragraph("Replacement: " + (swap.to_snapshot.unit_number || "Unassigned #") + " / VIN " + swap.to_snapshot.vin);
    }
  }
  if (y < 170) nextPage();
  y -= 16;
  const net = ledger.totalCharges - ledger.totalPaid;
  const summary = [
    ["Rent charged", ledger.totalCharges],
    ["Rent paid", ledger.totalPaid],
    [net < 0 ? "Credit balance" : "Balance due", Math.abs(net)],
    ["Overdue", ledger.overdue],
  ] as const;
  summary.forEach(([label, amount], index) => {
    const x = 42 + index * 134;
    page.drawRectangle({ x, y: y - 42, width: 126, height: 52, color: pale });
    write(label, x + 9, y - 7, 9, regular, muted);
    write(money(amount), x + 9, y - 30, 13, bold);
  });
  y -= 64;
  if (ledger.needsReview) paragraph("Billing review required: the end date is missing. Only recorded invoice charges are shown.");
  const deposit = cents(rental.security_deposit_amount);
  const down = cents(rental.down_payment_amount);
  const collected = cents(rental.down_payment_collected_amount);
  if (deposit || down || collected) {
    paragraph("Separate from rent");
    if (deposit) paragraph("Security deposit: " + money(deposit) + " / " + String(rental.security_deposit_status || "status unavailable").replace(/_/g, " "));
    if (down || collected) paragraph("Down payment: " + money(down) + " / Collected: " + money(collected));
    y -= 6;
  }
  function tableHeader() {
    if (y < 105) nextPage();
    write("Rent transaction history", 42, y, 13, bold);
    y -= 26;
    page.drawRectangle({ x: 42, y: y - 7, width: 528, height: 22, color: pale });
    [["Date", 50], ["Description", 126], ["Charge", 338], ["Payment", 417], ["Balance", 503]].forEach(([label, x]) =>
      write(String(label), Number(x), y, 9, bold));
    y -= 26;
  }
  function amount(value: number, right: number) {
    const text = money(value);
    write(text, right - regular.widthOfTextAtSize(text, 9), y, 9);
  }
  tableHeader();
  if (!ledger.rows.length) paragraph("No rent transactions through the statement date.");
  for (const row of ledger.rows) {
    const description = lines(row.description, 180, 9);
    if (y - description.length * 13 < 50) {
      nextPage();
      tableHeader();
    }
    write(row.date, 50, y, 9);
    if (row.charge) amount(row.charge, 382);
    if (row.payment) amount(row.payment, 469);
    amount(row.runningBalance, 562);
    for (const line of description) {
      if (y < 58) {
        nextPage();
        tableHeader();
      }
      write(line, 126, y, 9);
      y -= 13;
    }
    page.drawLine({ start: { x: 42, y: y + 5 }, end: { x: 570, y: y + 5 }, color: pale, thickness: 0.7 });
    y -= 9;
  }
  const pages = pdf.getPages();
  pages.forEach((item, index) => {
    page = item;
    write("Rental statement  /  " + trailer.vin, 42, 30, 9, regular, muted);
    write("Page " + (index + 1) + " of " + pages.length, 500, 30, 9, regular, muted);
  });
  return pdf.save();
}
