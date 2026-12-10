"use client";
import { availabilityLabel, categoryLabels, inventoryCategory, displaySoldDate } from "@/lib/inventory";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { updateTrailer, deleteTrailer, clearPendingInsurance } from "../actions";
import TrailerPhotoUpload from "../trailer-photo-upload";
import TrailerDocuments from "../trailer-documents";
import {
  Truck,
  FileText,
  CreditCard,
  FolderOpen,
  Image as ImageIcon,
  ArrowRight,
  Flag,
  AlertCircle,
} from "lucide-react";

const statusLabel: Record<string, string> = {
  available: "Available",
  maintenance: "Maintenance",
  out_of_service: "Out of Service",
  sold: "Sold",
};
const statusBadge: Record<string, string> = {
  available: "badge-success",
  maintenance: "badge-warning",
  out_of_service: "badge-danger",
  sold: "badge-neutral",
};

const tabs = [
  { key: "overview", label: "Overview", icon: Truck },
  { key: "rentals", label: "Rentals", icon: FileText },
  { key: "payments", label: "Payments", icon: CreditCard },
  { key: "documents", label: "Documents", icon: FolderOpen },
  { key: "photos", label: "Photos", icon: ImageIcon },
];

export default function TrailerDetailTabs({
  trailer,
  photoUrl,
  registrationUrl,
  insuranceUrl,
  rentals,
  payments,
  photos,
  hasSwaps = false,
}: {
  trailer: any;
  photoUrl: string | null;
  registrationUrl: string | null;
  insuranceUrl: string | null;
  rentals: any[];
  payments: any[];
  photos: any[];
  hasSwaps?: boolean;
}) {
  const [tab, setTab] = useState("overview");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const activeRental = rentals.find((r) => r.status === "active" && !r.historyOnly);
  const totalCollected = payments.reduce((sum, p) => sum + Number(p.amount), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <span className={activeRental ? "badge-accent" : statusBadge[trailer.status] || "badge-neutral"}>
            {availabilityLabel({...trailer, rental: activeRental})}
          </span>
          <h1 className="page-title mt-2">{trailer.unit_number || trailer.vin}</h1>
          <p className="plate mt-0.5">{trailer.vin}</p>
          <p className="text-sm text-muted">{categoryLabels[inventoryCategory({...trailer,rental:activeRental})]}</p>
          {trailer.inventory_category === "pending_insurance" && <button className="btn-secondary text-sm mt-2" disabled={saving} onClick={async()=>{setSaving(true);setError(null);try{await clearPendingInsurance(trailer.id);router.refresh()}catch(e){setError(e instanceof Error?e.message:"Could not clear insurance.")}finally{setSaving(false)}}}>Insurance cleared — move to Under Our MC</button>}
          {error && <p role="alert" className="text-danger">{error}</p>}
        </div>
        <Link href="/trailers" className="btn-secondary text-sm">
          ← All trailers
        </Link>
      </div>

      <div className="card overflow-hidden">
        <TrailerPhotoUpload trailerId={trailer.id} photoUrl={photoUrl} photoPath={trailer.photo_url} />
      </div>

      <div className="flex gap-1 border-b border-border dark:border-slate-800 overflow-x-auto">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                tab === t.key
                  ? "border-accent text-accent"
                  : "border-transparent text-muted hover:text-primary dark:hover:text-white"
              }`}
            >
              <Icon size={15} />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" &&
        (editing ? (
          <form
            action={async (formData) => {
              setSaving(true);
              setError(null);
              try { await updateTrailer(trailer.id, formData); setEditing(false); router.refresh(); }
              catch (e) { setError(e instanceof Error ? e.message : "Could not save trailer."); }
              finally { setSaving(false); }
            }}
            className="card p-5 grid sm:grid-cols-2 gap-3"
          >
            <div>
              <label className="label">Trailer #</label>
              <input name="unit_number" defaultValue={trailer.unit_number ?? ""} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="edit-unit-hauling">Unit hauling</label>
              <input id="edit-unit-hauling" name="unit_hauling" defaultValue={trailer.unit_hauling ?? ""} className="input" placeholder="Truck / hauling unit number" />
            </div>
            <div>
              <label className="label">VIN</label>
              <input name="vin" defaultValue={trailer.vin} required className="input plate" />
            </div>
            <div>
              <label className="label">Plate</label>
              <input name="plate" defaultValue={trailer.plate ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Title #</label>
              <input name="title_number" defaultValue={trailer.title_number ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Plate type</label>
              <input name="plate_type" defaultValue={trailer.plate_type ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Trailer type</label>
              <select name="trailer_type" defaultValue={trailer.trailer_type ?? ""} className="input">
                <option value="">Not set</option>
                <option value="Dry Van">Dry Van</option>
                <option value="Reefer">Reefer</option>
                <option value="Flatbed">Flatbed</option>
                <option value="Step Deck">Step Deck</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="label">Last service date</label>
              <input name="last_service_date" type="date" defaultValue={trailer.last_service_date ?? ""} className="input" />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="inventory-assignment">Renter assignment awaiting setup</label>
              <input id="inventory-assignment" name="inventory_renter_name" defaultValue={trailer.inventory_renter_name ?? ""} className="input" disabled={!!activeRental} />
              <p className="text-xs text-muted">An assignment creates no billing. Clear it when the trailer is returned, or create a rental with actual terms. Active agreements are managed on the rental page.</p>
            </div>
            <div>
              <label className="label" htmlFor="inventory-category">Inventory category</label>
              <select id="inventory-category" name="inventory_category" className="input" defaultValue={trailer.inventory_category || "under_mc"}>
                <option value="under_mc">Under Our MC</option>
                <option value="pending_insurance">Pending Insurance</option>
              </select>
              <p className="text-xs text-muted">Rented Out follows rental assignments. Mark availability as Sold to retain a sale.</p>
            </div>
            <div>
              <label className="label">Status</label>
              <select name="status" defaultValue={trailer.status ?? "available"} className="input">
                <option value="available">Available</option>
                <option value="maintenance">Maintenance</option>
                <option value="out_of_service">Out of service</option>
                <option value="sold">Sold (retain records)</option>
              </select>
            </div>
            <div>
              <label className="label">Make</label>
              <input name="make" defaultValue={trailer.make} required className="input" />
            </div>
            <div>
              <label className="label">Model</label>
              <input name="model" defaultValue={trailer.model} required className="input" />
            </div>
            <div>
              <label className="label">Year</label>
              <input name="year" type="number" defaultValue={trailer.year ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Length (ft)</label>
              <input name="length_ft" type="number" step="0.1" defaultValue={trailer.length_ft ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Capacity (lbs)</label>
              <input name="capacity_lbs" type="number" defaultValue={trailer.capacity_lbs ?? ""} className="input" />
            </div>
            <div className="sm:col-span-2 border-t border-border dark:border-slate-800 pt-3 mt-1">
              <p className="eyebrow mb-2">If sold</p>
            </div>
            <div>
              <label className="label">Sold date</label>
              <input name="sold_date" type="date" defaultValue={trailer.sold_date ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Sold price ($)</label>
              <input name="sold_price" type="number" step="0.01" defaultValue={trailer.sold_price ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Buyer name</label>
              <input name="buyer_name" defaultValue={trailer.buyer_name ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Note</label>
              <input name="sold_note" defaultValue={trailer.sold_note ?? ""} className="input" placeholder="Optional note about the sale" />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <button className="btn-primary" disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="card p-5">
              <div className="flex items-center justify-between mb-3">
                <p className="eyebrow">Specifications</p>
                <button className="btn-secondary text-xs" onClick={() => setEditing(true)}>
                  Edit
                </button>
              </div>
              <div className="space-y-1.5 text-sm">
                <p><span className="text-muted">Make/Model:</span> {trailer.year} {trailer.make} {trailer.model}</p>
                <p><span className="text-muted">Plate:</span> {trailer.plate || "—"}</p>
                <p><span className="text-muted">Title #:</span> {trailer.title_number || "—"}</p>
                <p><span className="text-muted">Plate type:</span> {trailer.plate_type || "—"}</p>
                <p><span className="text-muted">Trailer type:</span> {trailer.trailer_type || "—"}</p>
                <p><span className="text-muted">Last service:</span> {trailer.last_service_date || "—"}</p>
                {(trailer.length_ft || trailer.capacity_lbs) && (
                  <p><span className="text-muted">Specs:</span> {trailer.length_ft ? `${trailer.length_ft}' length` : ""}{trailer.length_ft && trailer.capacity_lbs ? " · " : ""}{trailer.capacity_lbs ? `${Number(trailer.capacity_lbs).toLocaleString()} lbs` : ""}</p>
                )}
                {trailer.status === "sold" && (
                  <div className="pt-2 mt-2 border-t border-border dark:border-slate-800">
                    <p className="eyebrow mb-1">Sold record</p>
                    {trailer.sold_date && <p><span className="text-muted">Sold:</span> {displaySoldDate(trailer.sold_date)}</p>}
                    {trailer.buyer_name && <p><span className="text-muted">Buyer:</span> {trailer.buyer_name}</p>}
                    {trailer.sold_price && <p><span className="text-muted">Price:</span> ${Number(trailer.sold_price).toLocaleString()}</p>}
                    {trailer.sold_note && <p className="text-muted italic mt-1">{trailer.sold_note}</p>}
                  </div>
                )}
              </div>
            </div>
            <div className="card p-5">
              <p className="eyebrow mb-3">Current status</p>
              {activeRental ? (
                <div className="space-y-1.5 text-sm">
                  <p><span className="text-muted">Renter:</span> {activeRental.renters?.name}</p>
                  <p><span className="text-muted">Since:</span> {activeRental.start_date}</p>
                  <p><span className="text-muted">Rate:</span> ${Number(activeRental.rate).toFixed(2)}</p>
                  <Link href={`/rentals/${activeRental.id}`} className="text-accent text-xs font-medium flex items-center gap-1 pt-1">
                    View rental <ArrowRight size={12} />
                  </Link>
                </div>
              ) : (
                <div className="space-y-2"><p className="text-sm text-muted">{availabilityLabel(trailer)}</p>
                  {trailer.inventory_renter_name && <><p>Assigned renter: {trailer.inventory_renter_name}</p><p className="text-sm text-muted">Enter the real start date and agreed rate to complete rental setup. No billing has been created.</p><Link href="/rentals" className="text-accent">Set up rental →</Link></>}
                </div>
              )}
            </div>
            <div className="sm:col-span-2">
              <button
                className="btn-danger text-xs"
                onClick={async () => {
                  if (confirm("Delete this trailer? This cannot be undone.")) {
                    try {
                      await deleteTrailer(trailer.id);
                      router.push("/trailers");
                    } catch (e: any) {
                      alert(e.message);
                    }
                  }
                }}
              >
                Delete trailer
              </button>
            </div>
          </div>
        ))}

      {hasSwaps && <p className="text-sm text-muted">Linked rental agreements can cover multiple trailers. Their payment totals, contracts and photos cover the whole agreement. See the swap history for trailer handover dates.</p>}
      {tab === "rentals" && (
        <div className="card divide-y divide-border dark:divide-slate-800 overflow-hidden">
          {rentals.map((r: any) => (
            <Link
              key={r.id}
              href={`/rentals/${r.id}`}
              className="flex items-start gap-4 px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                  r.status === "active" ? "bg-success/10 text-success" : "bg-slate-200 dark:bg-slate-700 text-muted"
                }`}
              >
                {r.status === "active" ? <Flag size={14} /> : <AlertCircle size={14} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-primary dark:text-white">{r.renters?.name}</p>
                  <span className={r.status === "active" ? "badge-success" : "badge-neutral"}>{r.historyOnly ? "Continued on another trailer" : r.status}</span>
                </div>
                <p className="text-xs text-muted mt-0.5">
                  {r.start_date} → {r.end_date || (r.status === "active" ? "ongoing" : "not recorded")}
                </p>
                {r.completion_note && <p className="text-xs text-muted mt-1 italic">{r.completion_note}</p>}
              </div>
              <p className="text-sm font-medium text-primary dark:text-white shrink-0">${Number(r.rate).toFixed(2)}</p>
            </Link>
          ))}
          {rentals.length === 0 && <p className="text-sm text-muted px-5 py-6">No rental history yet.</p>}
        </div>
      )}

      {tab === "payments" && (
        <div className="card p-5">
          <p className="text-2xl font-bold text-primary dark:text-white mb-4">${totalCollected.toFixed(2)} collected across linked agreements</p>
          <div className="space-y-1.5">
            {payments.map((p: any) => (
              <div key={p.id} className="flex items-center justify-between text-sm border-b border-border dark:border-slate-800 last:border-0 py-2">
                <span>{p.rentals?.renters?.name ?? "—"}</span>
                <span className="text-muted">{p.method} — {p.payment_date}</span>
                <span className="font-medium text-success">${Number(p.amount).toFixed(2)}</span>
              </div>
            ))}
            {payments.length === 0 && <p className="text-sm text-muted">No payments recorded yet.</p>}
          </div>
        </div>
      )}

      {tab === "documents" && (
        <div className="space-y-4">
          <div className="card p-5">
            <p className="eyebrow mb-3">Trailer documents</p>
            <TrailerDocuments
              trailerId={trailer.id}
              registration={{ url: registrationUrl, filename: trailer.registration_filename, path: trailer.registration_url }}
              insurance={{ url: insuranceUrl, filename: trailer.insurance_filename, path: trailer.insurance_url }}
            />
          </div>
          <div className="card p-5">
            <p className="eyebrow mb-3">Signed contracts by rental</p>
            <div className="space-y-1.5">
              {rentals.filter((r) => r.contractUrl).map((r: any) => (
                <a key={r.id} href={r.contractUrl} target="_blank" className="flex items-center justify-between text-sm hover:text-accent py-1">
                  <span>{r.renters?.name} — {r.start_date}</span>
                  <span className="text-accent">{r.contract_filename || "View"}</span>
                </a>
              ))}
              {rentals.filter((r) => r.contractUrl).length === 0 && (
                <p className="text-sm text-muted">No contracts uploaded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "photos" && (
        <div className="card p-5">
          {photos.length > 0 ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {photos.map((p: any) =>
                p.url ? (
                  <a key={p.id} href={p.url} target="_blank" className="relative">
                    <img
                      src={p.url}
                      alt={p.stage}
                      className="w-full aspect-square object-cover rounded-lg border border-border dark:border-slate-700"
                    />
                    <span className="absolute bottom-1 left-1 badge-neutral text-[10px]">{p.stage}</span>
                  </a>
                ) : null
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">
              No condition photos yet — these are uploaded from each rental's page during pickup and return.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
