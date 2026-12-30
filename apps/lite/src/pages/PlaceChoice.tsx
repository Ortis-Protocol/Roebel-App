import { useState } from "react";
import { getPlace, isAgs, PLACES, setPlace } from "../lib/place";
import { fetchTownData, TOWN_DATA_URL } from "../lib/townData";
import { Empty, Section, Tag } from "../ui";

export function PlaceChoicePage() {
  const current = getPlace();
  const [ags, setAgs] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!current) return <Empty title="Nur auf dem Röbeler Knoten">Du liest gerade einen anderen Knoten. Er zeigt alles, was er veröffentlicht. <a href="#/knoten">Knoten wechseln</a></Empty>;

  const open = async (e: React.FormEvent) => {
    e.preventDefault();
    const wanted = ags.trim();
    if (!isAgs(wanted)) return setError("Der Schlüssel hat acht Ziffern, zum Beispiel 13071124.");
    const known = PLACES.find((p) => p.ags === wanted);
    if (known) return setPlace(known);
    setBusy(true);
    setError(null);
    try {
      setPlace({ ags: wanted, name: (await fetchTownData(wanted)).name });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <article className="detail">
      <h1>Welche Gemeinde möchtest du sehen?</h1>
      <div>
        {PLACES.map((p) => (
          <button key={p.ags} className="row row-button" onClick={() => setPlace(p)} aria-current={p.ags === current.ags || undefined}>
            <span className="row-body"><span className="row-title">{p.name}</span></span>
            {p.ags === current.ags && <Tag>Ausgewählt</Tag>}
          </button>
        ))}
      </div>
      <p className="note">Einträge erscheinen hier, sobald sie für die Gemeinde auf dem Knoten veröffentlicht sind. Außerhalb von Röbel ist das bisher kaum der Fall.</p>
      {TOWN_DATA_URL && <Section title="Andere Gemeinde in Deutschland">
        <form className="form" onSubmit={open}>
          <label htmlFor="ags">Amtlicher Gemeindeschlüssel</label>
          <input id="ags" className="field" inputMode="numeric" autoComplete="off" value={ags} onChange={(e) => { setAgs(e.target.value); setError(null); }} aria-invalid={!!error} aria-describedby={error ? "ags-error" : "ags-hint"} />
          {error ? <p id="ags-error" className="error" role="alert">{error}</p> : <p id="ags-hint" className="muted">Hier gibt es nur Zahlen über die Gemeinde. Schreiben geht in den Orten oben.</p>}
          <div className="form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Wird geprüft" : "Anzeigen"}</button></div>
        </form>
      </Section>}
    </article>
  );
}
