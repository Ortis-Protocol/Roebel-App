import { Fragment, useState, useSyncExternalStore } from "react";
import { manifest } from "../lib/data";
import { dateFromUnix, shortKey } from "../lib/format";
import { DEFAULT_NODE_URL, getNodeUrl, setNodeUrl } from "../lib/node";
import { nodeStats, verificationStore } from "../lib/record";
import { useData } from "../lib/useData";
import { Async, Section } from "../ui";

const KIND_LABELS: Record<number, string> = {
  0: "Profile", 1: "Beiträge und Antworten", 5: "Löschungen", 6: "Geteilte Beiträge", 7: "Reaktionen", 11: "Forenthemen", 1111: "Forenantworten",
  30018: "Kleinanzeigen", 30023: "Artikel und Nachrichten", 30402: "Angebote", 31923: "Termine und Kino", 32100: "Vorschläge", 32101: "Speisekarten", 32102: "Hinweise der Stadt",
};

const CONTRACT_LABELS: Record<string, string> = {
  citizenNft: "Bürgerkarte", attesterNft: "Bestätiger", governor: "Abstimmungen", timelock: "Wartefrist",
  maci: "Geheime Wahl", safe: "Gemeinschaftskonto", gatekeeper: "Wahlzugang",
};

type Manifest = { name?: string; chain?: { chainId?: number }; contracts?: Record<string, string>; services?: { chat?: { nostr?: { relay?: string } } } };

export function NodePage() {
  const node = useData("manifest", manifest);
  const stats = useData("stats", nodeStats);
  const checks = useSyncExternalStore(verificationStore.subscribe, verificationStore.get);
  const [url, setUrl] = useState(getNodeUrl());
  const [error, setError] = useState<string | null>(null);

  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") throw new Error();
      setNodeUrl(parsed.origin + parsed.pathname);
    } catch {
      setError("Gib eine vollständige Adresse ein, zum Beispiel https://index.roebel.app");
    }
  };

  return (
    <article className="detail">
      <h1>Knoten</h1>
      <p>
        Diese Seite hat kein eigenes Konto und keinen eigenen Server. Sie liest das öffentliche Register direkt von einem
        Knoten und prüft jede Unterschrift hier im Browser. Was nicht stimmt, wird nicht angezeigt.
      </p>

      <dl className="facts">
        <dt>Geprüft</dt><dd>{checks.verified} Einträge mit gültiger Unterschrift</dd>
        <dt>Verworfen</dt><dd>{checks.rejected === 0 ? "Keine" : `${checks.rejected} Einträge mit ungültiger Unterschrift`}</dd>
      </dl>

      <Section title="Verbunden mit">
        <Async state={node} rows={2}>
          {(raw) => {
            const m = raw as Manifest;
            const relay = m.services?.chat?.nostr?.relay;
            return (
              <>
              <dl className="facts">
                <dt>Ort</dt><dd>{m.name ?? "Unbenannt"}</dd>
                <dt>Register</dt><dd className="mono">{getNodeUrl()}</dd>
                {relay && (<><dt>Relay</dt><dd className="mono">{relay}</dd></>)}
                {m.chain?.chainId && (<><dt>Blockchain</dt><dd>{m.chain.chainId === 100 ? "Gnosis" : `Kette ${m.chain.chainId}`}</dd></>)}
              </dl>
              {Object.keys(m.contracts ?? {}).length > 0 && (
                <details className="more">
                  <summary>Verträge auf der Blockchain</summary>
                  <dl className="facts">
                    {Object.entries(m.contracts ?? {}).map(([name, address]) => (
                      <Fragment key={name}>
                        <dt>{CONTRACT_LABELS[name] ?? name}</dt>
                        <dd className="mono">{m.chain?.chainId === 100
                          ? <a href={`https://gnosisscan.io/address/${address}`} target="_blank" rel="noopener noreferrer">{shortKey(address)}</a> : shortKey(address)}</dd>
                      </Fragment>
                    ))}
                  </dl>
                </details>
              )}
              </>
            );
          }}
        </Async>
      </Section>

      <Section title="Anderen Knoten lesen">
        <form className="form" onSubmit={connect}>
          <label htmlFor="node-url">Adresse des Registers</label>
          <input id="node-url" className="field mono" type="url" value={url} onChange={(e) => { setUrl(e.target.value); setError(null); }} aria-describedby={error ? "node-error" : undefined} aria-invalid={!!error} />
          {error && <p id="node-error" className="error">{error}</p>}
          <div className="form-actions">
            <button className="button button-primary" type="submit">Verbinden</button>
            {getNodeUrl() !== DEFAULT_NODE_URL && <button className="button" type="button" onClick={() => setNodeUrl(null)}>Zurück zu {new URL(DEFAULT_NODE_URL).host}</button>}
          </div>
        </form>
      </Section>

      <Section title="Was der Knoten veröffentlicht">
        <Async state={stats} rows={4}>
          {(rows) => (
            <table className="table">
              <thead><tr><th>Art</th><th>Einträge</th><th>Zuletzt</th></tr></thead>
              <tbody>
                {[...rows].sort((a, b) => b.count - a.count).map((r) => (
                  <tr key={r.kind}><td>{KIND_LABELS[r.kind] ?? `Art ${r.kind}`}</td><td>{r.count}</td><td>{dateFromUnix(r.newest)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Async>
      </Section>
    </article>
  );
}
