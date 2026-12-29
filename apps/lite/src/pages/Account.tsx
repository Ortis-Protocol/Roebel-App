import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import qrcode from "qrcode-generator";
import { profiles } from "../lib/data";
import { dateFromUnix } from "../lib/format";
import { connectionStore, disconnect, endedReason, grantStatusStore, HANDSHAKE_RELAY, refreshStatus, startPairing, type Pairing } from "../lib/session";
import { useData } from "../lib/useData";
import { Avatar, Section } from "../ui";

function QrCode({ value }: { value: string }) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) path += `M${c + 2},${r + 2}h1v1h-1z`;
  // Always dark on white with a quiet zone: scanners need the contrast, whatever the theme.
  return (
    <svg className="qr" viewBox={`0 0 ${n + 4} ${n + 4}`} role="img" aria-label="QR-Code zum Verbinden mit der Ortis App" shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

const PROBLEMS: Record<string, string> = {
  declined: "Du hast die Anfrage in der Ortis App abgelehnt. Es wurde nichts verbunden.",
  timeout: "Die Anfrage ist abgelaufen. Starte sie neu und bestätige innerhalb von fünf Minuten.",
  refused: "Die Ortis App hat die Anfrage nicht angenommen. Aktualisiere die Ortis App und versuche es erneut.",
  "bad-answer": "Die Antwort passte nicht zur Anfrage. Es wurde nichts verbunden. Versuche es erneut.",
  "relay-error": "Die Verbindung zur Ortis App kam nicht zustande. Prüfe dein Netz und versuche es erneut.",
};

function Connect() {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [seen, setSeen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const active = useRef<Pairing | null>(null);

  useEffect(() => () => active.current?.cancel(), []);

  const start = () => {
    active.current?.cancel();
    setSeen(false);
    setProblem(null);
    setCopied(false);
    const next = startPairing(() => setSeen(true));
    active.current = next;
    setPairing(next);
    void next.done.then((outcome) => {
      if (active.current !== next) return;
      if (outcome.status === "granted" || outcome.status === "cancelled") return;
      active.current = null;
      setPairing(null);
      setProblem(PROBLEMS[outcome.status] ?? PROBLEMS["bad-answer"]);
    });
  };

  const cancel = () => {
    active.current?.cancel();
    active.current = null;
    setPairing(null);
  };

  if (!pairing) {
    return (
      <>
        <p>
          Lesen geht hier ohne Konto. Zum Schreiben erlaubst du Ortis Lite in der Ortis App, in deinem Namen Beiträge,
          Antworten und Reaktionen zu veröffentlichen. Dein eigener Schlüssel bleibt in der Ortis App.
        </p>
        <dl className="facts">
          <dt>Darf</dt><dd>Beiträge und Antworten schreiben, auf Beiträge reagieren</dd>
          <dt>Darf nicht</dt><dd>Dein Profil ändern, abstimmen, Geld bewegen, Nachrichten lesen</dd>
          <dt>Gilt</dt><dd>90 Tage, in der Ortis App jederzeit beendbar</dd>
        </dl>
        {problem && <p className="error" role="alert">{problem}</p>}
        <div className="form-actions">
          <button className="button button-primary" onClick={start}>{problem ? "Erneut verbinden" : "Mit Ortis App verbinden"}</button>
        </div>
      </>
    );
  }

  return (
    <>
      <ol className="steps">
        <li>Öffne in der Ortis App <strong>Einstellungen</strong> und dort <strong>Verbundene Apps</strong>.</li>
        <li>Scanne diesen Code oder füge den Link ein.</li>
        <li>Prüfe die Angaben und erlaube die Verbindung.</li>
      </ol>
      <QrCode value={pairing.uri} />
      <p className="status" role="status" aria-live="polite">
        <span className="pulse" aria-hidden="true" />
        {seen ? "Die Ortis App hat geantwortet. Bestätige dort die Verbindung." : "Warte auf die Ortis App"}
      </p>
      <div className="form-actions">
        <a className="button" href={pairing.uri}>In der Ortis App öffnen</a>
        <button className="button" onClick={() => void navigator.clipboard.writeText(pairing.uri).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? "Link kopiert" : "Link kopieren"}
        </button>
        <button className="button" onClick={cancel}>Abbrechen</button>
      </div>
      <p className="note">
        Die Anfrage läuft einmalig über {new URL(HANDSHAKE_RELAY).host}. Das Relay sieht nur verschlüsselte Nachrichten.
        Beiträge gehen danach direkt an das Relay deiner Stadt.
      </p>
    </>
  );
}

export function AccountPage() {
  const conn = useSyncExternalStore(connectionStore.subscribe, connectionStore.get);
  const people = useData("profiles", profiles);
  const status = useSyncExternalStore(grantStatusStore.subscribe, grantStatusStore.get);
  const [confirming, setConfirming] = useState(false);
  const appKey = conn?.appKey;

  // While this page is open, follow the permission: it becomes usable, or it ends.
  useEffect(() => {
    if (!appKey) return;
    void refreshStatus(true);
    const timer = setInterval(() => void refreshStatus(), 31_000);
    return () => clearInterval(timer);
  }, [appKey]);

  if (!conn) {
    const ended = endedReason();
    return (
      <article className="detail">
        <h1>Schreiben mit Ortis Lite</h1>
        {ended && (
          <p className="note" role="status">
            {ended === "removed"
              ? "Du hast Ortis Lite in der Ortis App entfernt. Der Knoten löscht, was Ortis Lite in deinem Namen geschrieben hat."
              : "Du hast die Erlaubnis in der Ortis App beendet. Deine bisherigen Beiträge bleiben stehen."}
          </p>
        )}
        <Connect />
      </article>
    );
  }

  const me = people.data?.people.get(conn.member);
  return (
    <article className="detail">
      <h1>Verbunden</h1>
      <div className="place-head">
        <Avatar src={me?.picture} name={me?.name ?? null} />
        <div>
          <p className="row-title">{me?.name ?? "Mitglied"}</p>
          <p className="muted">Ortis Lite schreibt in diesem Namen</p>
        </div>
      </div>
      <dl className="facts">
        <dt>Darf</dt><dd>Beiträge und Antworten schreiben, auf Beiträge reagieren</dd>
        <dt>Gilt bis</dt><dd>{dateFromUnix(conn.until)}</dd>
      </dl>
      {status === "pending" && <p className="note" role="status">Der Knoten übernimmt deine Erlaubnis gerade. Das dauert bis zu sechs Minuten, danach kannst du schreiben.</p>}
      {status === "unknown" && <p className="note" role="status">Der Knoten kennt diese Erlaubnis nicht. Trenne die Verbindung und verbinde Ortis Lite neu.</p>}
      <p><a href="#/feed">Zu den Beiträgen</a></p>
      <Section title="Verbindung trennen">
        <p className="muted">
          Trennen löscht den Schlüssel auf diesem Gerät. Die Erlaubnis selbst beendest du in der Ortis App unter
          Verbundene Apps. Dort kannst du auch alles entfernen, was Ortis Lite in deinem Namen geschrieben hat.
        </p>
        <div className="form-actions" style={{ marginTop: 8 }}>
          {confirming ? (
            <>
              <button className="button button-danger" onClick={() => { disconnect(); setConfirming(false); }}>Schlüssel löschen</button>
              <button className="button" onClick={() => setConfirming(false)}>Behalten</button>
            </>
          ) : (
            <button className="button" onClick={() => setConfirming(true)}>Auf diesem Gerät trennen</button>
          )}
        </div>
      </Section>
    </article>
  );
}
