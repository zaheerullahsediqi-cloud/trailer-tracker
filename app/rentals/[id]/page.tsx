import SwapTrailer from "./swap-trailer";
import TrailerSwapHistory from "../trailer-swap-history";
import { loadRentalSwaps } from "@/lib/rental-trailer-history";
import { addDays } from "@/lib/date";
import BillingReviewNotice from "@/app/billing-review-notice";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Download } from "lucide-react";
import ContractUpload from "./contract-upload";
import LicenseUpload from "@/app/renters/[id]/license-upload";
import TrailerDocuments from "@/app/trailers/trailer-documents";
import InvoiceActions from "./invoice-actions";
import RentalControls from "./rental-controls";
import RentalTermsEdit from "./rental-terms-edit";
import SecurityDepositEdit from "./security-deposit-edit";
import DownPaymentEdit from "./down-payment-edit";
import PaymentsLog from "./payments-log";
import ConditionPhotos from "./condition-photos";

export default async function RentalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: rental } = await supabase
    .from("rentals")
    .select("*, trailers(*), renters(*)")
    .eq("id", (await params).id)
    .single();

  if (!rental) notFound();
  const [{ data: admin }, swaps] = await Promise.all([
    supabase.rpc("tracker_admin"),
    loadRentalSwaps(supabase, rental.id),
  ]);
  const canUndo = rental.status === "completed" && admin;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
  const minSwapDate = swaps.length ? addDays(swaps[swaps.length - 1].swap_date, 1) : rental.start_date;

  let contractUrl: string | null = null;
  if (rental.contract_url) {
    const { data } = await supabase.storage
      .from("contracts")
      .createSignedUrl(rental.contract_url, 60 * 60);
    contractUrl = data?.signedUrl ?? null;
  }

  let licenseUrl: string | null = null;
  if (rental.renters.license_document_url) {
    const { data } = await supabase.storage
      .from("documents")
      .createSignedUrl(rental.renters.license_document_url, 60 * 60);
    licenseUrl = data?.signedUrl ?? null;
  }

  let registrationUrl: string | null = null;
  if (rental.trailers.registration_url) {
    const { data } = await supabase.storage
      .from("documents")
      .createSignedUrl(rental.trailers.registration_url, 60 * 60);
    registrationUrl = data?.signedUrl ?? null;
  }

  let insuranceUrl: string | null = null;
  if (rental.trailers.insurance_url) {
    const { data } = await supabase.storage
      .from("documents")
      .createSignedUrl(rental.trailers.insurance_url, 60 * 60);
    insuranceUrl = data?.signedUrl ?? null;
  }

  const { data: invoices } = await supabase
    .from("invoices")
    .select("*")
    .eq("rental_id", rental.id)
    .order("created_at", { ascending: false });

  const { data: payments } = await supabase
    .from("payments")
    .select("*")
    .eq("rental_id", rental.id)
    .order("payment_date", { ascending: false });

  const { data: photoRows } = await supabase
    .from("condition_photos")
    .select("*")
    .eq("rental_id", rental.id)
    .order("created_at", { ascending: true });

  const photosWithUrls = await Promise.all(
    (photoRows ?? []).map(async (p: any) => {
      const { data } = await supabase.storage
        .from("condition-photos")
        .createSignedUrl(p.photo_path, 60 * 60);
      return { id: p.id, url: data?.signedUrl ?? null, photo_path: p.photo_path, caption: p.caption, stage: p.stage };
    })
  );
  const pickupPhotos = photosWithUrls.filter((p) => p.stage === "pickup");
  const returnPhotos = photosWithUrls.filter((p) => p.stage === "return");

  const defaultLeaseMonths =
    rental.period === "annual" ? 12 : rental.period === "semiannual" ? 6 : rental.period === "weekly" ? 1 : 6;

  return (
    <div className="space-y-8">
      <BillingReviewNotice count={rental.status !== "active" && !rental.end_date ? 1 : 0} />
      {rental.completion_note && <p className="text-sm text-muted">{rental.completion_note}</p>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className={rental.status === "active" ? "badge-success" : "badge-neutral"}>
            {rental.status}
          </span>
          <h1 className="page-title plate mt-2">{rental.trailers.vin}</h1>
          <p className="text-secondary text-sm mt-0.5">
            {rental.trailers.year} {rental.trailers.make} {rental.trailers.model}
          </p>
          <Link href={`/trailers/${rental.trailers.id}`} className="text-xs text-accent font-medium inline-block mt-1">
            View trailer →
          </Link>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <a href={`/api/rental-statement/${rental.id}`} download className="btn-secondary">
            <Download size={16} aria-hidden="true" /> Download Rental Statement
          </a>
          {admin && rental.status === "active" && <SwapTrailer rentalId={rental.id} current={rental.trailers} minDate={minSwapDate} today={today} />}
          <RentalControls rentalId={rental.id} status={rental.status} canUndo={!!canUndo} />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card p-5">
          <p className="eyebrow mb-2">Renter</p>
          <p className="font-semibold text-primary">{rental.renters.name}</p>
          <p className="text-sm text-muted mt-1">{rental.renters.phone}</p>
          <p className="text-sm text-muted">{rental.renters.email}</p>
          <p className="text-sm text-muted">{rental.renters.address}</p>
        </div>
        <RentalTermsEdit rental={rental} />
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <SecurityDepositEdit rental={rental} />
        <DownPaymentEdit rental={rental} />
      </div>

      <TrailerSwapHistory swaps={swaps} />
      {swaps.length > 0 && <p className="text-sm text-muted">Payments, contracts and condition photos belong to this continuing agreement and can cover earlier trailers. The swap history records each handover.</p>}
      <PaymentsLog rentalId={rental.id} payments={payments ?? []} />

      <ConditionPhotos rentalId={rental.id} pickupPhotos={pickupPhotos} returnPhotos={returnPhotos} />

      <form
        method="GET"
        action={`/api/lease-agreement/${rental.id}`}
        target="_blank"
        className="card p-5 space-y-4"
      >
        <div>
          <p className="eyebrow">Lease Agreement</p>
          <p className="text-xs text-muted mt-1">
            Fills in your template with this rental's details and opens a print/download-ready PDF for the
            renter to sign.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label">Lease start date</label>
            <input name="lease_start_date" type="date" defaultValue={rental.start_date} className="input" />
          </div>
          <div>
            <label className="label">Lease term (months)</label>
            <input name="lease_months" type="number" defaultValue={defaultLeaseMonths} min={1} className="input" />
          </div>
          <div>
            <label className="label">Early termination notice (days)</label>
            <input name="notice_days" type="number" defaultValue={30} min={0} className="input" />
          </div>
          <div>
            <label className="label">Inspection location</label>
            <input name="inspection_location" className="input" placeholder="e.g. TA Travel Center" />
          </div>
          <div>
            <label className="label">Renter's driver's license #</label>
            <input
              name="drivers_license"
              defaultValue={rental.renters.drivers_license ?? ""}
              className="input"
              placeholder="Add on the Customers page to save it for next time"
            />
          </div>
          <div>
            <label className="label">Renter's date of birth</label>
            <input name="dob" type="date" defaultValue={rental.renters.date_of_birth ?? ""} className="input" />
          </div>
          <div>
            <label className="label">Governing law — state</label>
            <input name="gov_state" defaultValue="Texas" className="input" />
          </div>
          <div>
            <label className="label">Governing law — county</label>
            <input name="gov_county" defaultValue="Bexar County" className="input" />
          </div>
        </div>
        <button type="submit" className="btn-primary">
          Generate &amp; preview PDF
        </button>
      </form>

      <div className="card p-5 space-y-5">
        <p className="eyebrow">Documents</p>

        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-2">Signed Contract</p>
          <ContractUpload
            rentalId={rental.id}
            existingUrl={contractUrl}
            existingFilename={rental.contract_filename}
          />
        </div>

        <div className="pt-4 border-t border-border dark:border-slate-800">
          <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-2">
            Renter's Driver's License
          </p>
          <LicenseUpload
            renterId={rental.renters.id}
            existingUrl={licenseUrl}
            existingFilename={rental.renters.license_document_filename}
            existingPath={rental.renters.license_document_url}
          />
        </div>

        <div className="pt-4 border-t border-border dark:border-slate-800">
          <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-2">
            Trailer Registration &amp; Insurance
          </p>
          <TrailerDocuments
            trailerId={rental.trailers.id}
            registration={{
              url: registrationUrl,
              filename: rental.trailers.registration_filename,
              path: rental.trailers.registration_url,
            }}
            insurance={{
              url: insuranceUrl,
              filename: rental.trailers.insurance_filename,
              path: rental.trailers.insurance_url,
            }}
          />
        </div>
      </div>

      <div className="card p-5">
        <p className="eyebrow mb-3">Invoicing</p>
        <InvoiceActions rentalId={rental.id} nextDueDate={rental.next_due_date} />
        <div className="mt-4 space-y-1.5">
          {(invoices ?? []).map((inv: any) => (
            <p key={inv.id} className="text-sm text-muted">
              {inv.period_start} → {inv.period_end} — <span className="font-medium text-primary">${Number(inv.amount).toFixed(2)}</span> — sent to{" "}
              {inv.sent_to} — {inv.sent_at ? new Date(inv.sent_at).toLocaleDateString() : (inv.delivery_status || "Pending")}
            </p>
          ))}
          {(!invoices || invoices.length === 0) && (
            <p className="text-sm text-muted">No invoices sent yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
