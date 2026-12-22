"use client";

import { useState } from "react";

export interface BuyVariant {
  name: string | null;
  priceCents: number;
}

function euro(cents: number): string {
  return `${(cents / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export function BuyBox({ listingId, variants, delivery, shippingCents }: {
  listingId: string;
  variants: BuyVariant[];
  delivery: "shipping" | "pickup" | "both";
  shippingCents: number;
}) {
  const [variant, setVariant] = useState(variants.length === 1 ? 0 : -1);
  const [mode, setMode] = useState<"shipping" | "pickup">(delivery === "pickup" ? "pickup" : "shipping");
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = variant >= 0 ? variants[variant] : null;
  const total = chosen ? chosen.priceCents * quantity + (mode === "shipping" ? shippingCents : 0) : null;

  async function buy() {
    if (!chosen) return setError("Bitte wähle eine Variante.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listing_id: listingId, variant: chosen.name, quantity, delivery: mode }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data?.url) throw new Error(json?.message ?? "Die Zahlung konnte nicht gestartet werden.");
      window.location.href = json.data.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fehler");
      setBusy(false);
    }
  }

  const chip = (active: boolean) =>
    `rounded-full border px-4 py-2 text-sm transition-colors ${active ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-500"}`;

  return (
    <div className="space-y-5">
      {variants.length > 1 && (
        <div>
          <p className="mb-2 text-sm font-medium">Variante</p>
          <div className="flex flex-wrap gap-2">
            {variants.map((v, i) => (
              <button key={v.name ?? i} type="button" className={chip(i === variant)} onClick={() => setVariant(i)}>
                {v.name} · {euro(v.priceCents)}
              </button>
            ))}
          </div>
        </div>
      )}

      {delivery === "both" && (
        <div>
          <p className="mb-2 text-sm font-medium">Lieferung</p>
          <div className="flex gap-2">
            <button type="button" className={chip(mode === "shipping")} onClick={() => setMode("shipping")}>
              Versand{shippingCents ? ` (${euro(shippingCents)})` : ""}
            </button>
            <button type="button" className={chip(mode === "pickup")} onClick={() => setMode("pickup")}>Abholung</button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <p className="text-sm font-medium">Menge</p>
        <div className="flex items-center rounded-full border border-stone-300 bg-white">
          <button type="button" aria-label="Weniger" className="px-3 py-1.5" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>−</button>
          <span className="w-6 text-center text-sm tabular-nums">{quantity}</span>
          <button type="button" aria-label="Mehr" className="px-3 py-1.5" onClick={() => setQuantity((q) => Math.min(5, q + 1))}>+</button>
        </div>
      </div>

      <button
        type="button"
        onClick={buy}
        disabled={busy}
        className="w-full rounded-full bg-[#00498B] px-6 py-3.5 text-base font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Einen Moment …" : total !== null ? `Jetzt kaufen · ${euro(total)}` : "Jetzt kaufen"}
      </button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
