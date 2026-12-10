import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { rentalBalance } from "../lib/billing";

test("rental swaps preserve billing and snapshots, exchange hauling units, and reject unsafe or repeated changes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role authenticated; create role service_role; create role anon; create schema auth; create schema storage;
      create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
      create function auth.role() returns text language sql as $$ select coalesce(current_setting('request.jwt.claim.role',true),'authenticated') $$;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table storage.buckets(id text primary key,name text,public boolean);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text);
      alter table storage.objects enable row level security;
      insert into auth.users values('00000000-0000-0000-0000-000000000001','{}');`);
    const migrationFiles = ["schema.sql",
      ...fs.readdirSync("supabase").filter(name => /^migration_/.test(name)).sort(),
      ...fs.readdirSync("supabase/migrations").filter(name => name.endsWith(".sql")).sort().map(name => "migrations/" + name)];
    for (const name of migrationFiles) {
      await db.exec(fs.readFileSync("supabase/" + name, "utf8").replace('create extension if not exists "pgcrypto";', ""));
    }
    const oldId = "10000000-0000-0000-0000-000000000001";
    const newId = "10000000-0000-0000-0000-000000000002";
    const thirdId = "10000000-0000-0000-0000-000000000003";
    const rentalId = "30000000-0000-0000-0000-000000000001";
    const renterId = "20000000-0000-0000-0000-000000000001";
    const requestId = "40000000-0000-0000-0000-000000000001";
    await db.exec(`insert into trailers(id,vin,make,model,unit_number,unit_hauling) values
      ('${oldId}','OLD-VIN','Test','Flatbed','TL-01',null),
      ('${newId}','NEW-VIN','Test','Flatbed','TL-02','08'),
      ('${thirdId}','THIRD-VIN','Test','Flatbed','TL-03','110');
      insert into renters(id,name) values('${renterId}','Sample Renter');
      insert into rentals(id,trailer_id,renter_id,start_date,next_due_date,rate,contract_url)
      values('${rentalId}','${oldId}','${renterId}','2026-01-01','2026-02-01',1200,'original-contract.pdf');
      insert into payments(rental_id,amount,payment_date) values('${rentalId}',800,'2026-02-03');
      insert into invoices(rental_id,amount,period_start,period_end,invoice_number,snapshot)
      values('${rentalId}',1200,'2026-02-01','2026-03-01','TEST-SWAP','{"trailers":{"vin":"OLD-VIN"}}');
      grant usage on schema auth to authenticated;
      set role authenticated;
      select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);`);
    async function rental() { return (await db.query<any>("select to_jsonb(r) as value from rentals r where id=$1", [rentalId])).rows[0].value; }
    async function accounting() {
      return (await db.query<any>("select (select jsonb_agg(to_jsonb(p)) from payments p) as payments, (select jsonb_agg(to_jsonb(i)) from invoices i) as invoices")).rows[0];
    }
    const original = await rental();
    const originalAccounting = await accounting();
    const beforeBalance = rentalBalance(original, originalAccounting.payments, originalAccounting.invoices, "2026-03-01");
    const args = [rentalId, oldId, newId, "2026-02-10", true, requestId];
    const call = "select swap_rental_trailer($1,$2,$3,$4,$5,$6)";
    await assert.rejects(db.query("update rentals set trailer_id=$1 where id=$2", [newId, rentalId]), /Use Swap trailer/);
    await db.query(call, args);
    const changed = await rental();
    assert.deepEqual(changed, { ...original, trailer_id: newId });
    assert.deepEqual(await accounting(), originalAccounting);
    assert.deepEqual(rentalBalance(changed, originalAccounting.payments, originalAccounting.invoices, "2026-03-01"), beforeBalance);
    assert.equal((await db.query<any>("select unit_hauling from trailers where id=$1", [oldId])).rows[0].unit_hauling, "08");
    assert.equal((await db.query<any>("select unit_hauling from trailers where id=$1", [newId])).rows[0].unit_hauling, null);
    await db.query(call, args); // Network retry is a successful no-op.
    await assert.rejects(db.query("insert into invoices(rental_id,amount,period_start,period_end,snapshot) values($1,1200,'2026-03-01','2026-04-01',$2)", [rentalId, JSON.stringify({ trailer_id: oldId })]), /Refresh before issuing/);
    assert.equal((await db.query<any>("select count(*)::int as count from rental_trailer_swaps")).rows[0].count, 1);
    await assert.rejects(db.query("delete from rental_trailer_swaps"), /permission denied|history is preserved/);
    await assert.rejects(db.query(call, [rentalId, oldId, thirdId, "2026-03-01", false, crypto.randomUUID()]), /changed/);
    await assert.rejects(db.query(call, [rentalId, newId, thirdId, "2026-02-10", false, crypto.randomUUID()]), /after the last swap/);
    await assert.rejects(db.query(call, [rentalId, newId, thirdId, "2099-01-01", false, crypto.randomUUID()]), /between the rental start and today/);
    await db.query("update trailers set inventory_category='pending_insurance' where id=$1", [thirdId]);
    await assert.rejects(db.query(call, [rentalId, newId, thirdId, "2026-03-01", false, crypto.randomUUID()]), /available, insured/);
    await db.query("update trailers set inventory_category='under_mc' where id=$1", [thirdId]);
    await db.query("insert into rentals(trailer_id,renter_id,start_date,next_due_date,rate) values($1,$2,'2026-01-01','2026-02-01',100)", [thirdId, renterId]);
    await assert.rejects(db.query(call, [rentalId, newId, thirdId, "2026-03-01", false, crypto.randomUUID()]), /another rental/);
    assert.deepEqual(await rental(), changed);
    const access = (await db.query<any>("select prosecdef from pg_proc where oid='public.swap_rental_trailer(uuid,uuid,uuid,date,boolean,uuid)'::regprocedure")).rows[0];
    assert.equal(access.prosecdef, false);
    await db.query("update rentals set status='completed' where id=$1", [rentalId]);
    await assert.rejects(db.query(call, [rentalId, newId, oldId, "2026-03-01", false, crypto.randomUUID()]), /Only an active rental/);
    await db.exec("reset role; insert into auth.users values('00000000-0000-0000-0000-000000000002','{}'); set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);");
    await assert.rejects(db.query(call, args), /Only an administrator/);
  } finally {
    await db.close();
  }
});

