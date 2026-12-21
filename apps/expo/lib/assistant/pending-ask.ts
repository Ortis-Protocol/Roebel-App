/**
 * A question handed to the Suche assistant from elsewhere (the search dialog's "Frag Ortis").
 * The Suche tab is kept alive, so route params would not reach it reliably; this tiny store does.
 */
let pending: string | null = null;
const listeners = new Set<() => void>();

export function askAssistant(text: string): void {
  pending = text.trim() || null;
  listeners.forEach((l) => l());
}

/** Takes the pending question (once). */
export function takePendingAsk(): string | null {
  const t = pending;
  pending = null;
  return t;
}

export function peekPendingAsk(): string | null {
  return pending;
}

export function subscribePendingAsk(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
