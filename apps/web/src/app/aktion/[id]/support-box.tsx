"use client";

import { useState } from "react";

const PRESETS = [1000, 2500, 5000];
const euro = (cents: number) => `${(cents / 100).toLocaleString("de-DE", { maximumFractionDigits: 2 })} €`;

function parseEuro(text: string): number | null {
  const t = text.trim().replace(/\s|€/g, "").replace(/\./g, "").replace(",", ".");
  if (!t) return null;
  const n = Math.round(Number(t) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function SupportBox({ campaignId, orgName }: { campaignId: string; orgName: string }) {
  const [preset, setPreset] = useState<number | null>(2500);
  const [custom, setCustom] = useState("");
  const [name, setName] = useState("");
  const [showName, setShowName] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = preset ?? parseEuro(custom);

  const submit = async () => {
    if (!amount) { setError("Bitte wähle einen Betrag."); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/org-campaigns/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaign_id: campaignId, amount_cents: amount, display_name: name, show_name: showName, message }),
      });
      const body = await res.json();
      if (body?.ok && body.data?.url) { window.location.href = body.data.url; return; }
      setError(body?.message ?? "Das hat nicht geklappt. Bitte versuche es erneut.");
    } catch {
      setError("Keine Verbindung. Bitte versuche es erneut.");
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-semibold">Unterstützen</h2>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button key={p} type="button" onClick={() => { setPreset(p); setCustom(""); }}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${preset === p ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-900"}`}>
            {euro(p)}
          </button>
        ))}
        <input inputMode="decimal" placeholder="Anderer Betrag" value={custom} aria-label="Anderer Betrag in Euro"
          onChange={(e) => { setCustom(e.target.value); setPreset(null); }}
          className="w-36 rounded-full border border-stone-300 px-4 py-2 text-sm" />
      </div>
      <input placeholder="Dein Name (optional)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
      <label className="flex items-center gap-2 text-sm text-stone-700">
        <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
        Name öffentlich bei der Aktion zeigen
      </label>
      <textarea placeholder="Nachricht (optional)" value={message} maxLength={200} onChange={(e) => setMessage(e.target.value)}
        className="min-h-20 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <button type="button" onClick={() => void submit()} disabled={busy}
        className="w-full rounded-full bg-[#00498B] py-3 font-semibold text-white disabled:opacity-60">
        {busy ? "Einen Moment …" : amount ? `${euro(amount)} unterstützen` : "Unterstützen"}
      </button>
      <p className="text-xs text-stone-500">
        Das Geld geht direkt an {orgName}. Bezahlt wird sicher über Stripe.{showName ? "" : ` Deinen Namen sieht dann nur ${orgName}.`}
      </p>
    </div>
  );
}
