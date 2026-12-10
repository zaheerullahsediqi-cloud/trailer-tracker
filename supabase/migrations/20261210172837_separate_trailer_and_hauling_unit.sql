ALTER TABLE public.trailers ADD COLUMN IF NOT EXISTS unit_hauling text;
COMMENT ON COLUMN public.trailers.unit_hauling IS 'Truck or hauling unit number, independent of the trailer number in unit_number.';
