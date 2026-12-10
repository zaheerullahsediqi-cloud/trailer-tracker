"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { availableSwapTrailers, swapRentalTrailer, type SwapTrailerOption } from "../swap-actions";

export default function SwapTrailer({ rentalId, current, minDate, today }: {
  rentalId: string;
  current: SwapTrailerOption;
  minDate: string;
  today: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<SwapTrailerOption[]>([]);
  const [replacementId, setReplacementId] = useState("");
  const [date, setDate] = useState(today);
  const [exchange, setExchange] = useState(true);
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selected = options.find(option => option.id === replacementId);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  async function start() {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      setOptions((await availableSwapTrailers()).filter(option => option.id !== current.id));
      setReplacementId("");
      setDate(today);
      setExchange(true);
      setRequestId(crypto.randomUUID());
      setOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load trailers.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-2">
    <button type="button" className="btn-secondary" disabled={busy} onClick={start}>
      <ArrowLeftRight size={16} aria-hidden="true" />{busy && !open ? "Loading trailers…" : "Swap trailer"}
    </button>
    {message && <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{message}</p>}
    {error && !open && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
    {open && <dialog ref={dialog} className="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 text-primary dark:text-white p-0 backdrop:bg-black/50" aria-label="Swap trailer" onCancel={event => {
      if (busy) event.preventDefault();
      else setOpen(false);
    }}>
      <form className="p-5 sm:p-7 space-y-5" onSubmit={async event => {
        event.preventDefault();
        const selectedDate = String(new FormData(event.currentTarget).get("swap_date"));
        setBusy(true);
        setError("");
        try {
          await swapRentalTrailer({ rentalId, currentTrailerId: current.id, replacementTrailerId: replacementId, date: selectedDate, exchangeHauling: exchange, requestId });
          setOpen(false);
          setMessage("Trailer swapped. Rental and payment schedule preserved.");
          router.refresh();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not swap trailers.");
        } finally {
          setBusy(false);
        }
      }}>
        <h2 className="page-title">Swap trailer</h2>
        <p className="text-sm text-muted">This rental continues with the replacement trailer. Its rate, due dates, balance and payments carry forward.</p>
        <div><p className="label">Trailer being returned</p><p className="font-medium">{current.unit_number || "Unassigned trailer #"} · {current.vin}</p></div>
        <div>
          <label className="label" htmlFor="swap-replacement">Replacement trailer</label>
          <select id="swap-replacement" className="input" value={replacementId} onChange={event => setReplacementId(event.target.value)} required disabled={busy}>
            <option value="">Choose an available trailer</option>
            {options.map(option => <option key={option.id} value={option.id}>{option.unit_number || "Unassigned #"} · {option.vin}{option.unit_hauling ? ` · Hauling unit ${option.unit_hauling}` : ""}</option>)}
          </select>
          {!options.length && <p className="text-sm text-muted mt-2">No eligible replacement trailers. Check availability, insurance and renter assignments.</p>}
        </div>
        <div><label className="label" htmlFor="swap-date">Swap date</label><input id="swap-date" name="swap_date" type="date" className="input" value={date} min={minDate} max={today} required disabled={busy} onInput={event => setDate(event.currentTarget.value)} onChange={event => setDate(event.target.value)} /><p className="text-xs text-muted mt-1">Choose the actual handover date. One swap per rental per day.</p></div>
        <label className="flex gap-3 items-start text-sm"><input type="checkbox" className="mt-1" checked={exchange} disabled={busy} onChange={event => setExchange(event.target.checked)} /><span>Exchange the two trailers’ hauling-unit assignments</span></label>
        {selected && <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-sm space-y-2">
          <p>The renter receives {selected.unit_number || selected.vin} on {date}.</p>
          {exchange && <><p>Returned trailer {current.unit_number || current.vin} → hauling unit {selected.unit_hauling || "unassigned"}.</p><p>Replacement trailer {selected.unit_number || selected.vin} → hauling unit {current.unit_hauling || "unassigned"}.</p></>}
          <p>A dated trailer swap record will be saved in rental history.</p>
        </div>}
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy || !selected}>{busy ? "Saving swap…" : "Confirm trailer swap"}</button><button type="button" className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
      </form>
    </dialog>}
  </div>;
}
