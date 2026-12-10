import { NextResponse } from "next/server";
import { loadRentalSwaps } from "@/lib/rental-trailer-history";
import { todayISO } from "@/lib/billing";
import { generateRentalStatement } from "@/lib/rental-statement";
import { getCompanySettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/server";

export async function GET(_: Request, { params }: { params: Promise<{ rentalId: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in to download a rental statement.", { status: 401, headers });

  const { rentalId } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rentalId)) {
    return new NextResponse("Rental not found.", { status: 404, headers });
  }

  try {
    const { data: rental, error } = await supabase
      .from("rentals")
      .select("id, start_date, end_date, status, rate, period, period_days, security_deposit_amount, security_deposit_status, down_payment_amount, down_payment_collected_amount, renters(name), trailers(vin, plate, unit_number, year, make, model)")
      .eq("id", rentalId)
      .maybeSingle();
    if (error) throw error;
    if (!rental) return new NextResponse("Rental not found.", { status: 404, headers });
    if (!rental.renters || !rental.trailers) throw new Error("Rental details unavailable");

    async function transactions(table: "invoices" | "payments", fields: string) {
      const rows: any[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from(table).select(fields)
          .eq("rental_id", rentalId).order("id").range(offset, offset + 499);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 500) return rows;
      }
    }
    const [payments, invoices, { companyName }, swaps] = await Promise.all([
      transactions("payments", "rental_id, amount, payment_date, method"),
      transactions("invoices", "rental_id, amount, period_start, created_at, invoice_number"),
      getCompanySettings(supabase),
      loadRentalSwaps(supabase, rentalId),
    ]);
    const date = todayISO();
    const bytes = await generateRentalStatement(rental, payments, invoices, date, companyName, swaps);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        ...headers,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="rental-statement-${rentalId}-${date}.pdf"`,
      },
    });
  } catch {
    return new NextResponse("Unable to generate this rental statement. Please try again or review the rental billing details.", {
      status: 500, headers,
    });
  }
}
