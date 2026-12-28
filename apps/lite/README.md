# Ortis Lite

A read-only client for a town's public record. It is a folder of static files: no account,
no API key, no backend of its own. It reads signed events from an Ortis Protocol node index
and checks every signature in the browser before showing anything.

It exists for two reasons:

1. **A contributor can work on it with nothing but a clone.** No Supabase project, no
   thirdweb client id, no env file.
2. **It tests the protocol.** Whatever this client cannot show is data that is not yet on
   the open record. That list is the roadmap for what the node should publish next.

## Run it

```bash
cd apps/lite
pnpm install --ignore-workspace   # own lockfile, a few seconds; the monorepo install is not needed
pnpm dev                          # http://localhost:5180
```

`pnpm build` writes `dist/`. Host that folder anywhere (any static host, or IPFS): paths are
relative and routing uses the URL hash, so no server rewrites are needed.

The app is deliberately **outside the pnpm workspace** (`!apps/lite` in
`pnpm-workspace.yaml`). Adding Vite to the workspace re-resolved the Expo app's dependency
tree in the shared lockfile, which is not worth the risk for a client that shares no code
with the other apps.

| Variable | Default | Purpose |
|---|---|---|
| `VITE_NODE_INDEX_URL` | `https://index.roebel.app` | The node index to read. Can also be changed in the app under "Knoten". |
| `VITE_GNOSIS_RPC_URL` | public Gnosis RPCs | Used only to read a proposal's live state. |

## What it reads

| Tab | Record | Kind |
|---|---|---|
| Beiträge | public posts, replies, reaction counts | 1, 7 |
| Termine | town events, cinema programme | 31923 |
| Orte | organisations and businesses, with their events, menu, offers, articles | 0 |
| Markt | marketplace listings, business deals | 30018, 30402 |
| Stadt | news and articles, civic notices, proposals, forum and Bürgerrat topics, restaurant menus | 30023, 32102, 32100, 11, 32101 |
| Suche | full-text search over the index | all |
| Knoten | the node's manifest, contract addresses, what it publishes, verification count | manifest, stats |

Proposals show their state read **from the Governor contract on Gnosis**, not from the
snapshot the node published. The two can differ; the chain wins.

## Rules for this app

These keep it a real protocol client. Please do not relax them in a pull request.

- **No private backend.** Only the node index (`/events`, `/manifest`, `/stats`, `/media`),
  a public Gnosis RPC, and links out. No Supabase, no thirdweb, no `roebel.app/api`.
- **No secrets.** Nothing in the build may need a key.
- **Verify, then render.** All reads go through `client` in
  [`src/lib/record.ts`](src/lib/record.ts), which drops events with a bad id or signature.
  Do not call `fetch` on `/events` directly.
- **No third-party requests on load.** System fonts, no analytics, no CDN.
- **Record content is untrusted.** It is rendered as React text
  ([`src/markdown.tsx`](src/markdown.tsx)), never as HTML.
- UI text is German, code and comments are English. Flat surfaces, stone greys, 4px radius,
  no shadows, at most one accent-coloured button per screen.

## Layout

```
src/lib/record.ts    verified client, paging, node URL
src/lib/verify.ts    NIP-01 id + BIP-340 signature check
src/lib/data.ts      one loader per dataset, shared between pages
src/lib/chain.ts     eth_call over public RPC (proposal state)
src/lib/router.ts    hash routing
src/pages/           one file per tab, list and detail views
src/ui.tsx           rows, states, controls
```

Dataset mapping comes from
[`@ortis-protocol/record-client`](https://github.com/Ortis-Protocol/protocol/tree/main/packages/record-client).
If a mapping is wrong, fix it there.

## Known gaps in the open record

Found while building this client. Each is a node or publisher task, not a client task.

- Feed images are still Supabase storage URLs inside the post text, not `/media/<sha256>`.
- Organisation profiles carry no coordinates, so there is no map.
- Marketplace listings are signed by one market key with the seller in a `p` tag, so a
  listing cannot be joined to an organisation.
- Proposal status snapshots go stale (one proposal says "pending" while the chain says
  "succeeded").
- Not published at all: forum replies (kind 1111 is declared but empty), civic notices
  (none yet), group membership, Kasse, chats, place-scoped venues.

## From reading to writing

Not built. What a write client needs, in the order it becomes possible:

1. **A key.** A citizen's Nostr key is derived from a wallet signature or, for passkey and
   12-word accounts, stored encrypted on the Ortis server. A client on another domain can use
   neither a passkey bound to `id.ortis.app` nor that server. The realistic first step is a
   delegated key approved in the Ortis app (the OSP-16 draft), scoped to posting.
2. **Permission to write.** The relay accepts events only from keys on its allow-list, and a
   key gets there through a private registry behind an Ortis server function. A sovereign
   client needs a way to register a wallet-to-key binding without that server.
3. **Posts, replies, reactions** (kinds 1, 7) then work directly against the relay.
4. **Images.** `/media` is read-only. Uploads need a citizen-gated upload endpoint
   (Blossom-style, authorised by a signed event).
5. **Organisation content.** Events, menus and listings are signed by keys the node holds.
   The OrgRegistry contract already lets an organisation's Safe authorise its own Nostr keys;
   the index would have to accept org content signed by those keys.
6. **On-chain actions** (voting, attesting, proposals). They need the account key, a MACI
   key for voting, and gas. Gas sponsoring and the bundler currently run through Ortis
   server routes.
