export type TrailerSnapshot = {
  vin: string;
  unit_number: string | null;
  plate: string | null;
  unit_hauling: string | null;
};

export type RentalTrailerSwap = {
  id: string;
  rental_id: string;
  from_trailer_id: string;
  to_trailer_id: string;
  swap_date: string;
  exchange_hauling: boolean;
  from_snapshot: TrailerSnapshot;
  to_snapshot: TrailerSnapshot;
};

export async function loadRentalSwaps(supabase: any, rentalId?: string): Promise<RentalTrailerSwap[]> {
  const rows: RentalTrailerSwap[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = supabase.from("rental_trailer_swaps").select("id,rental_id,from_trailer_id,to_trailer_id,swap_date,exchange_hauling,from_snapshot,to_snapshot");
    if (rentalId) query = query.eq("rental_id", rentalId);
    const { data, error } = await query.order("swap_date").order("id").range(offset, offset + 499);
    if (error) throw new Error("Could not load trailer swap history. Please try again.");
    rows.push(...(data || []));
    if (!data || data.length < 500) return rows;
  }
}
