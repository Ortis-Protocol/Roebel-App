/**
 * Reads straight from Gnosis over a public RPC: no SDK, no API key. Used to
 * show a proposal's live state next to the snapshot the node published.
 */
const RPCS = [
  import.meta.env.VITE_GNOSIS_RPC_URL,
  "https://rpc.gnosischain.com",
  "https://gnosis-rpc.publicnode.com",
].filter((u): u is string => !!u);

const STATE_SELECTOR = "0x3e4f49e6"; // state(uint256)

async function ethCall(to: string, data: string): Promise<string> {
  let lastError: unknown = new Error("no rpc");
  for (const rpc of RPCS) {
    try {
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
        signal: AbortSignal.timeout(8000),
      });
      const body = (await res.json()) as { result?: string; error?: { message: string } };
      if (body.result && body.result !== "0x") return body.result;
      lastError = new Error(body.error?.message ?? "empty result");
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** OpenZeppelin Governor `ProposalState`, 0..7. */
export async function proposalState(governor: string, onchainId: string): Promise<number> {
  const arg = BigInt(onchainId).toString(16).padStart(64, "0");
  return Number(BigInt(await ethCall(governor, STATE_SELECTOR + arg)));
}

export const PROPOSAL_STATES = [
  "Ausstehend",
  "Abstimmung läuft",
  "Abgebrochen",
  "Abgelehnt",
  "Angenommen",
  "In Warteschlange",
  "Abgelaufen",
  "Umgesetzt",
];
