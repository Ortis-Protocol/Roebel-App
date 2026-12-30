import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { deleteAccount, enter, signupError } from "../lib/signup";
import { accountFromWords, newWords, normalizeWords, wordsProblem } from "../lib/words";
import { Section } from "../ui";

const NAME_LIMIT = 40;
const PRIVACY_URL = "https://www.roebel.app/datenschutz";

/** Three different positions, in order. */
function positions(): number[] {
  const all = Array.from({ length: 12 }, (_, i) => i);
  for (let i = all.length - 1; i > 0; i -= 1) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1);
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all.slice(0, 3).sort((a, b) => a - b);
}

const secretField = { autoComplete: "off", autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

export function SignUp() {
  const [step, setStep] = useState<"name" | "words" | "check">("name");
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [words] = useState(newWords);
  const [asked, setAsked] = useState(positions);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const list = words.split(" ");

  if (step === "name") {
    return (
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (name.trim() && agreed) setStep("words"); }}>
        <label htmlFor={nameId}>Dein Name</label>
        <input id={nameId} className="field" value={name} maxLength={NAME_LIMIT} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        <p className="muted">So sehen dich andere. Du kannst auch einen erfundenen Namen nehmen.</p>
        <label className="check-line">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>Ich weiß, dass mein Name und alles, was ich hier schreibe, öffentlich ist. Andere können es kopieren, auch bevor ich es lösche.</span>
        </label>
        <p className="muted"><a href={PRIVACY_URL} target="_blank" rel="noreferrer">Datenschutzerklärung</a></p>
        <div className="form-actions"><button className="button button-primary" disabled={!name.trim() || !agreed}>Weiter</button></div>
      </form>
    );
  }

  if (step === "words") {
    return (
      <>
        <h2>Deine 12 Wörter</h2>
        <p>Diese Wörter sind dein Konto. Schreibe sie in dieser Reihenfolge auf Papier. Wir zeigen sie nur jetzt, und niemand kann sie dir später geben, auch wir nicht.</p>
        <ol className="words" translate="no">{list.map((w, i) => <li key={i}>{w}</li>)}</ol>
        <p className="note">Wer diese Wörter hat, hat dein Konto. Gib sie nie weiter. Wir fragen dich nie danach, außer du meldest dich hier an.</p>
        <div className="form-actions"><button className="button button-primary" onClick={() => setStep("check")}>Ich habe sie aufgeschrieben</button></div>
      </>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!asked.every((i) => normalizeWords(answers[i] ?? "") === list[i])) {
      return setError("Das passt noch nicht. Sieh auf deinem Zettel nach.");
    }
    setBusy(true);
    setError(null);
    const result = await enter(await accountFromWords(words), { name: name.trim(), create: true });
    // On success the account page takes over and this form, with the words, is gone.
    if (!result.ok) {
      setBusy(false);
      setError(signupError(result.error));
    }
  };
  return (
    <form className="form" onSubmit={submit}>
      <h2>Kurze Probe</h2>
      <p>Trage drei deiner Wörter ein. So weißt du, dass dein Zettel stimmt.</p>
      {asked.map((i) => (
        <label key={i}>
          Wort {i + 1}
          <input className="field" value={answers[i] ?? ""} {...secretField} onChange={(e) => { setAnswers({ ...answers, [i]: e.target.value }); setError(null); }} />
        </label>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="button button-primary" disabled={busy}>{busy ? "Konto wird erstellt" : "Konto erstellen"}</button>
        <button type="button" className="button" disabled={busy} onClick={() => { setStep("words"); setAnswers({}); setAsked(positions()); setError(null); }}>Wörter noch einmal ansehen</button>
      </div>
    </form>
  );
}

function WordsForm({ action, working, danger, extra, onWords }: { action: string; working: string; danger?: boolean; extra?: ReactNode; onWords: (words: string) => Promise<string | null> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const words = field.current?.value ?? "";
    const problem = wordsProblem(words);
    if (problem || busy) return setError(problem);
    setBusy(true);
    setError(null);
    const failed = await onWords(words);
    setBusy(false);
    setError(failed);
  };
  return (
    <form className="form" onSubmit={submit}>
      <label htmlFor={id}>Deine 12 Wörter</label>
      {/* Uncontrolled: the words are read once and never kept in the page's state. */}
      <textarea id={id} ref={field} className="field words-field" {...secretField} onChange={() => error && setError(null)} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className={danger ? "button button-danger" : "button button-primary"} disabled={busy}>{busy ? working : action}</button>
        {extra}
      </div>
    </form>
  );
}

export function SignIn({ onCreate }: { onCreate: () => void }) {
  const [unknown, setUnknown] = useState(false);
  return (
    <>
      <p>Gib deine Wörter ein, mit Leerzeichen dazwischen. Sie bleiben in diesem Browser und werden nicht gespeichert.</p>
      <WordsForm
        action={unknown ? "Mit diesen Wörtern eintragen" : "Anmelden"}
        working="Wird geprüft"
        extra={unknown && <button type="button" className="button" onClick={onCreate}>Neues Konto erstellen</button>}
        onWords={async (words) => {
          const result = await enter(await accountFromWords(words), { create: unknown });
          if (result.ok) return null;
          if (result.error !== "unknown-account") return signupError(result.error);
          setUnknown(true);
          return "Dieser Knoten kennt das Konto zu diesen Wörtern noch nicht. Du kannst es hier eintragen.";
        }}
      />
    </>
  );
}

export function DeleteAccount({ member }: { member: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Section title="Konto löschen">
      <p className="muted">
        Der Knoten löscht deinen Namen, alle deine Beiträge und deinen Eintrag als Mitglied. Kopien auf fremden Servern
        können wir nicht löschen. Das lässt sich nicht rückgängig machen.
      </p>
      {open ? (
        <WordsForm
          danger
          action="Konto endgültig löschen"
          working="Wird gelöscht"
          extra={<button type="button" className="button" onClick={() => setOpen(false)}>Behalten</button>}
          onWords={async (words) => {
            const account = await accountFromWords(words);
            if (account.publicKey !== member) return "Diese Wörter gehören zu einem anderen Konto.";
            return deleteAccount(account);
          }}
        />
      ) : (
        <div className="form-actions" style={{ marginTop: 8 }}><button className="button" onClick={() => setOpen(true)}>Konto löschen</button></div>
      )}
    </Section>
  );
}
