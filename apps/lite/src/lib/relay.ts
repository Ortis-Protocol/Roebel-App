import type { NostrEvent } from "@ortis-protocol/nostr";

export type RelayAnswer = { ok: boolean; message: string };

/** Send one event and wait for the relay's verdict (NIP-01 `OK`). */
export function publishEvent(url: string, event: NostrEvent, timeoutMs = 8000): Promise<RelayAnswer> {
  return new Promise((resolve) => {
    let done = false;
    let ws: WebSocket;
    const finish = (answer: RelayAnswer) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // already closed
      }
      resolve(answer);
    };
    const timer = setTimeout(() => finish({ ok: false, message: "timeout" }), timeoutMs);
    try {
      ws = new WebSocket(url);
    } catch {
      return finish({ ok: false, message: "unreachable" });
    }
    ws.onopen = () => ws.send(JSON.stringify(["EVENT", event]));
    ws.onerror = () => finish({ ok: false, message: "unreachable" });
    ws.onclose = () => finish({ ok: false, message: "closed" });
    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(String(msg.data)) as unknown[];
        if (data[0] === "OK" && data[1] === event.id) finish({ ok: data[2] === true, message: String(data[3] ?? "") });
      } catch {
        // not for us
      }
    };
  });
}

/** Keep a subscription open, reconnecting if the relay drops it. Returns the function that ends it. */
export function subscribe(url: string, filter: Record<string, unknown>, onEvent: (event: NostrEvent) => void): () => void {
  let ws: WebSocket | null = null;
  let ended = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const id = "lite-" + Math.random().toString(36).slice(2, 10);
  const open = () => {
    if (ended) return;
    try {
      ws = new WebSocket(url);
    } catch {
      retry = setTimeout(open, 2000);
      return;
    }
    ws.onopen = () => ws?.send(JSON.stringify(["REQ", id, filter]));
    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(String(msg.data)) as unknown[];
        if (data[0] === "EVENT" && data[1] === id) onEvent(data[2] as NostrEvent);
      } catch {
        // ignore anything that is not an event for this subscription
      }
    };
    ws.onclose = () => {
      if (!ended) retry = setTimeout(open, 2000);
    };
  };
  open();
  return () => {
    ended = true;
    clearTimeout(retry);
    try {
      ws?.close();
    } catch {
      // already closed
    }
  };
}
