import Link from "next/link";
import type { RentalTrailerSwap } from "@/lib/rental-trailer-history";

export default function TrailerSwapHistory({ swaps }: { swaps: RentalTrailerSwap[] }) {
  if (!swaps.length) return null;
  return <section className="card p-5 space-y-4" aria-label="Trailer swap history">
    <h2 className="section-title">Trailer swap history</h2>
    {swaps.map(swap => <div key={swap.id} className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-1 text-sm">
      <Link href={`/rentals/${swap.rental_id}`} className="text-accent dark:text-blue-300 font-medium">{swap.swap_date} · View rental</Link>
      <p>Returned <Link className="underline" href={`/trailers/${swap.from_trailer_id}`}>{swap.from_snapshot.unit_number || "Unassigned #"} · {swap.from_snapshot.vin}</Link></p>
      <p>Replacement <Link className="underline" href={`/trailers/${swap.to_trailer_id}`}>{swap.to_snapshot.unit_number || "Unassigned #"} · {swap.to_snapshot.vin}</Link></p>
      {swap.exchange_hauling && <p className="text-muted">Hauling unit {swap.to_snapshot.unit_hauling || "unassigned"} moved to the returned trailer; hauling unit {swap.from_snapshot.unit_hauling || "unassigned"} moved to the replacement.</p>}
    </div>)}
  </section>;
}
