begin;

create table public.rental_trailer_swaps (
  id uuid primary key,
  rental_id uuid not null references public.rentals(id) on delete restrict,
  from_trailer_id uuid not null references public.trailers(id) on delete restrict,
  to_trailer_id uuid not null references public.trailers(id) on delete restrict,
  swap_date date not null,
  exchange_hauling boolean not null,
  from_snapshot jsonb not null,
  to_snapshot jsonb not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  check (from_trailer_id <> to_trailer_id),
  unique (rental_id, swap_date)
);
create index rental_swaps_from on public.rental_trailer_swaps(from_trailer_id);
create index rental_swaps_to on public.rental_trailer_swaps(to_trailer_id);
alter table public.rental_trailer_swaps enable row level security;
grant select, insert on public.rental_trailer_swaps to authenticated;
create policy rental_swap_read on public.rental_trailer_swaps for select to authenticated
  using (auth.uid() is not null);
create policy rental_swap_insert on public.rental_trailer_swaps for insert to authenticated
  with check (public.tracker_admin() and created_by = auth.uid()
    and id::text = current_setting('trailer_tracker.swap_id', true));

create function public.guard_swap_history() returns trigger
language plpgsql set search_path=public as $$
begin
  raise exception 'Trailer swap history is preserved.';
end $$;
create trigger preserve_swap_history before update or delete on public.rental_trailer_swaps
  for each row execute function public.guard_swap_history();
revoke all on function public.guard_swap_history() from public;

create or replace function public.guard_inventory_rental() returns trigger
language plpgsql set search_path=public as $$
declare t trailers; assigned_name text;
begin
  if TG_OP='UPDATE' then
    if old.status='completed' and new.status='active' then
      if current_setting('trailer_tracker.undo_rental_id',true) is distinct from old.id::text
         or not coalesce(public.tracker_admin(),false) then
        raise exception 'Completed rental history is preserved. Use Undo completion for a mistake, or create a new agreement for returning service.';
      end if;
    end if;
    if new.renter_id is distinct from old.renter_id then
      raise exception 'The renter is preserved. Create a new agreement instead.';
    end if;
    if new.trailer_id is distinct from old.trailer_id then
      if old.status <> 'active' or new.status <> 'active'
        or not coalesce(public.tracker_admin(),false)
        or (to_jsonb(new)-'trailer_id') is distinct from (to_jsonb(old)-'trailer_id')
        or not exists (
          select 1 from rental_trailer_swaps s
          where s.id::text = current_setting('trailer_tracker.swap_id',true)
            and s.rental_id=old.id and s.from_trailer_id=old.trailer_id
            and s.to_trailer_id=new.trailer_id and s.created_by=auth.uid()
        ) then
        raise exception 'Use Swap trailer to preserve rental payments and history.';
      end if;
    end if;
  end if;
  if new.status='active' then
    select * into t from trailers where id=new.trailer_id for update;
    if t.inventory_category='pending_insurance' then
      raise exception 'Clear pending insurance before creating a rental.';
    end if;
    if t.inventory_renter_name is not null then
      select name into assigned_name from renters where id=new.renter_id;
      if assigned_name is distinct from t.inventory_renter_name then
        raise exception 'Choose the assigned renter (%) to complete inventory setup.',t.inventory_renter_name;
      end if;
    end if;
  end if;
  return new;
end $$;

-- The same agreement keeps its billing dates, balances, payments and documents.
-- Both trailer locks, the rental update and the history insert commit together.
create function public.swap_rental_trailer(
  p_rental_id uuid, p_expected_trailer_id uuid, p_replacement_trailer_id uuid,
  p_swap_date date, p_exchange_hauling boolean, p_request_id uuid
) returns uuid language plpgsql set search_path=public as $$
declare r rentals; old_trailer trailers; replacement trailers;
  existing rental_trailer_swaps; prior_context text;
begin
  if auth.uid() is null or not coalesce(public.tracker_admin(),false) then
    raise exception 'Only an administrator can swap trailers.';
  end if;
  if p_request_id is null or p_swap_date is null or p_exchange_hauling is null
      or p_expected_trailer_id is null or p_replacement_trailer_id is null then
    raise exception 'Choose both trailers and a swap date.';
  end if;
  if p_expected_trailer_id = p_replacement_trailer_id then
    raise exception 'Choose a different replacement trailer.';
  end if;
  -- Stable lock ordering prevents two swaps from taking opposite trailer locks.
  perform id from trailers where id in (p_expected_trailer_id,p_replacement_trailer_id)
    order by id for update;
  select * into r from rentals where id=p_rental_id for update;
  if not found then raise exception 'Rental not found.'; end if;
  select * into existing from rental_trailer_swaps where id=p_request_id;
  if found then
    if existing.rental_id=p_rental_id and existing.from_trailer_id=p_expected_trailer_id
       and existing.to_trailer_id=p_replacement_trailer_id and existing.swap_date=p_swap_date
       and existing.exchange_hauling=p_exchange_hauling and existing.created_by=auth.uid() then
      return existing.id;
    end if;
    raise exception 'This request was already used. Refresh the rental.';
  end if;
  if r.status <> 'active' then raise exception 'Only an active rental can swap trailers.'; end if;
  if r.trailer_id <> p_expected_trailer_id then
    raise exception 'The rental trailer changed. Refresh before swapping.';
  end if;
  if p_swap_date < r.start_date or p_swap_date > (now() at time zone 'America/Chicago')::date then
    raise exception 'Choose a swap date between the rental start and today.';
  end if;
  if exists(select 1 from rental_trailer_swaps where rental_id=r.id and swap_date>=p_swap_date) then
    raise exception 'Choose a date after the last swap. Only one swap per day is supported.';
  end if;
  select * into old_trailer from trailers where id=p_expected_trailer_id;
  if not found then raise exception 'Current trailer not found.'; end if;
  select * into replacement from trailers where id=p_replacement_trailer_id;
  if not found then raise exception 'Replacement trailer not found.'; end if;
  if replacement.status <> 'available' or replacement.inventory_category='pending_insurance'
      or replacement.inventory_renter_name is not null then
    raise exception 'The replacement must be available, insured, and free of renter assignments.';
  end if;
  if exists(select 1 from rentals where trailer_id=replacement.id and id<>r.id
      and (status='active' or end_date is null or end_date>p_swap_date or start_date>p_swap_date))
    or exists(select 1 from rental_trailer_swaps where rental_id<>r.id
      and (from_trailer_id=replacement.id or to_trailer_id=replacement.id) and swap_date>=p_swap_date) then
    raise exception 'The replacement has another rental or later history. Review the swap date.';
  end if;
  prior_context := coalesce(current_setting('trailer_tracker.swap_id',true),'');
  perform set_config('trailer_tracker.swap_id',p_request_id::text,true);
  insert into rental_trailer_swaps (
    id,rental_id,from_trailer_id,to_trailer_id,swap_date,exchange_hauling,
    from_snapshot,to_snapshot,created_by
  ) values (
    p_request_id,r.id,old_trailer.id,replacement.id,p_swap_date,p_exchange_hauling,
    jsonb_build_object('vin',old_trailer.vin,'unit_number',old_trailer.unit_number,
      'plate',old_trailer.plate,'unit_hauling',old_trailer.unit_hauling),
    jsonb_build_object('vin',replacement.vin,'unit_number',replacement.unit_number,
      'plate',replacement.plate,'unit_hauling',replacement.unit_hauling),auth.uid()
  );
  update rentals set trailer_id=replacement.id where id=r.id;
  if p_exchange_hauling then
    update trailers set unit_hauling=replacement.unit_hauling where id=old_trailer.id;
    update trailers set unit_hauling=old_trailer.unit_hauling where id=replacement.id;
  end if;
  perform set_config('trailer_tracker.swap_id',prior_context,true);
  return p_request_id;
end $$;
revoke all on function public.swap_rental_trailer(uuid,uuid,uuid,date,boolean,uuid) from public;
grant execute on function public.swap_rental_trailer(uuid,uuid,uuid,date,boolean,uuid) to authenticated;
revoke all on function public.guard_inventory_rental() from public;

-- A concurrently prepared invoice must refresh its trailer snapshot after a swap.
create function public.guard_swapped_invoice() returns trigger
language plpgsql set search_path=public as $$
declare current_trailer uuid;
begin
  select trailer_id into current_trailer from rentals where id=new.rental_id for update;
  if exists(select 1 from rental_trailer_swaps where rental_id=new.rental_id)
      and new.snapshot->>'trailer_id' is distinct from current_trailer::text then
    raise exception 'The rental trailer changed. Refresh before issuing this invoice.';
  end if;
  return new;
end $$;
create trigger swapped_invoice_guard before insert on public.invoices
  for each row execute function public.guard_swapped_invoice();
revoke all on function public.guard_swapped_invoice() from public;
commit;
