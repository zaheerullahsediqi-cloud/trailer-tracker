"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type SwapTrailerOption = { id: string; vin: string; unit_number: string | null; unit_hauling: string | null };

export async function availableSwapTrailers(): Promise<SwapTrailerOption[]> {
  const supabase = await createClient();
  const { data: admin } = await supabase.rpc("tracker_admin");
  if (!admin) throw new Error("Only an administrator can swap trailers.");
  const trailers: SwapTrailerOption[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("trailers")
      .select("id,vin,unit_number,unit_hauling,rentals!rentals_trailer_id_fkey(id,status)")
      .eq("status", "available").eq("inventory_category", "under_mc")
      .is("inventory_renter_name", null).order("id").range(offset, offset + 499);
    if (error) throw new Error("Could not load replacement trailers. Please try again.");
    for (const trailer of data || []) {
      if (!trailer.rentals.some(rental => rental.status === "active")) {
        trailers.push({ id: trailer.id, vin: trailer.vin, unit_number: trailer.unit_number, unit_hauling: trailer.unit_hauling });
      }
    }
    if (!data || data.length < 500) return trailers.sort((a, b) =>
      (a.unit_number || a.vin).localeCompare(b.unit_number || b.vin, "en", { numeric: true }));
  }
}

export async function swapRentalTrailer(input: {
  rentalId: string;
  currentTrailerId: string;
  replacementTrailerId: string;
  date: string;
  exchangeHauling: boolean;
  requestId: string;
}) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("swap_rental_trailer", {
    p_rental_id: input.rentalId,
    p_expected_trailer_id: input.currentTrailerId,
    p_replacement_trailer_id: input.replacementTrailerId,
    p_swap_date: input.date,
    p_exchange_hauling: input.exchangeHauling,
    p_request_id: input.requestId,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}
