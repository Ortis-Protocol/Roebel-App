# Ortis Lite

A client for a town's public record. Reading needs nothing. For writing, a person creates an
account here or approves this app once in the Ortis app. It is a folder of static files: no
API key, no backend of its own. It reads signed events from an Ortis Protocol node index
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

`pnpm test` runs the tests (no network needed) and `pnpm build` type-checks and builds.
GitHub runs both on every pull request that touches `apps/lite`. `test/rules.test.ts`
enforces what it can of the rules below.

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
| `VITE_HANDSHAKE_RELAY` | `wss://relay.primal.net` | Public relay for the one-time approval exchange. |
| `VITE_TOWN_DATA_URL` | not set | Optional source of figures about a municipality, see "Places". |
| `VITE_APP_URL` | `https://ortis-lite.vercel.app` | The address shown to the member on the approval screen. |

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
  the node's sign-up endpoint, the town's relay for writing, a public Gnosis RPC, and links out. No Supabase, no
  thirdweb, no `roebel.app/api`.
- **No secrets.** Nothing in the build may need a key.
- **Verify, then render.** All reads go through `client` in
  [`src/lib/record.ts`](src/lib/record.ts), which drops events with a bad id or signature.
  Do not call `fetch` on `/events` directly.
- **No third-party requests on load.** System fonts, no analytics, no CDN. The one
  exception is the approval exchange described under "Writing".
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

## Writing

A member can let this app post for them without handing over their own key. This is the
app side of [OSP-16, delegated app keys](https://github.com/Ortis-Protocol/osps/blob/main/osps/osp-0016-delegated-app-keys.md).

1. "Konto" generates a key for this browser and shows a `nostrconnect://` link as a QR code.
2. The member opens it in the Ortis app (Einstellungen, Verbundene Apps) and approves.
3. The Ortis app signs a grant for our key: kinds 1 and 7, 90 days. It publishes the grant
   to the town's relay and sends us a copy.
4. Posts, replies and reactions are then signed with our key, carry an `onbehalf` tag naming
   the member, and go straight to the town's relay.

| File | Role |
|---|---|
| [`src/lib/grant.ts`](src/lib/grant.ts) | the request, with no network code, so it can be tested against the Ortis app's signer |
| [`src/lib/session.ts`](src/lib/session.ts) | the key, the stored grant, publishing |
| [`src/lib/relay.ts`](src/lib/relay.ts) | WebSocket publish and subscribe |
| [`src/pages/Account.tsx`](src/pages/Account.tsx) | the connect and disconnect screens |

Things to know before changing it:

- **The approval exchange uses a public relay** (`VITE_HANDSHAKE_RELAY`, default
  `wss://relay.primal.net`). The town's relay refuses our key until a grant exists, so the
  first contact cannot happen there. That relay sees sealed messages and the two public
  keys, once. It is the only third-party connection this app makes, and only on "Verbinden".
- **The app key is in `localStorage`.** Any script on this origin could use it until the
  grant ends. Keep the grant narrow and short, and never add third-party script.
- **A node must run the OSP-16 relay and index code** to accept these events. Röbel's node
  does since 2026-12-28. It reads new grants every five minutes and the relay reloads its
  list every minute, so the first post can be refused for up to six minutes after approval.
- **Delegated events are checked here too** ([`src/lib/delegation.ts`](src/lib/delegation.ts)):
  an event with an `onbehalf` tag is shown as the member's only with a matching grant.
- **Own changes are shown from this tab** ([`src/lib/outbox.ts`](src/lib/outbox.ts)) for up to
  15 minutes, until the index has caught up. The index reads the relay every two minutes.
- **The app lets go of its key when the member ends the permission**
  ([`src/lib/grantStatus.ts`](src/lib/grantStatus.ts)). It checks on start, when the tab
  becomes visible, and after a refused post.
- **Deleting** works for what this installation wrote. Anything older, or written with
  another app, is deleted in the Ortis app.

## Keys and third parties

The app needs no key, and no company's service to work. Out of the box it talks to the node
(index, media, sign-up) and the node's relay. The rest is optional:

| Contact | When | Without it |
|---|---|---|
| Public Gnosis RPC | a proposal is shown | the status published by the node is shown |
| Handshake relay | "Mit Ortis App verbinden" | create an account here instead |
| Figures source | only if `VITE_TOWN_DATA_URL` is set | no "Zahlen" tab |
| Image hosts | an entry names an image outside the node | the image is missing, the entry is there |

## Places

The name under the page title opens the choice of town. One node can serve several: an entry
says which one with a `de.ags` label
([OSP-18](https://github.com/Ortis-Protocol/osps/blob/main/osps/osp-0018-posts-and-places.md)),
and an entry without a label belongs to the node's home place. The filter sits in the client
([`src/lib/place.ts`](src/lib/place.ts), [`src/lib/record.ts`](src/lib/record.ts)), so pages do
not deal with it. Posts written for another town get its label.

The list of towns is in `place.ts` until the manifest has a field for it. So far the node
publishes almost nothing for towns other than Röbel, so their pages are mostly empty.

**Trying out a data source such as Stadtstack.** Name an address when starting the app:

```bash
VITE_TOWN_DATA_URL=https://example.org/town-data pnpm dev
```

It gets `?ags=<8 digits>` and answers with `TownData` from
[`src/lib/townData.ts`](src/lib/townData.ts); every part except `ags`, `name` and `provider` may
be `null`. The "Stadt" tab then has a "Zahlen" page
([`src/pages/Figures.tsx`](src/pages/Figures.tsx)), and any German municipality can be opened by
its key. The address must work without a secret: everything in this app is readable by anyone. If
the source needs a key, put a small server in front of it.

## Accounts

A person can create an account in the browser, with no email, no wallet provider and no other
app. This is the client side of OSP-4, sections 3.1 and 3.2.

1. The browser makes 12 words (BIP-39). The account address and the posting key both come from
   them, the same way as in the Ortis app, so the same words give the same account there.
2. The person writes the words down and confirms some of them.
3. The member's own key registers with the node and signs a 90-day grant for this browser's key,
   the same grant the Ortis app would give. Then the words and the member's key are dropped.
4. The node lists the new member, usually within three minutes. Until then
   the grant and the profile wait in the browser and are sent as soon as the relay takes them.

| File | Role |
|---|---|
| [`src/lib/words.ts`](src/lib/words.ts) | words, account address, signatures; tested against the Ortis app's vectors |
| [`src/lib/signup.ts`](src/lib/signup.ts) | register, sign in, delete, error texts |
| [`src/pages/SignUp.tsx`](src/pages/SignUp.tsx) | the screens, loaded only when opened |

- **The buttons appear only when the node takes sign-ups**, that is when its manifest has
  `services.signup.url`. Otherwise the page offers the Ortis app only.
- **The words are never stored or sent.** After signing out, or when the 90 days end, the person
  needs them again. Nobody can reset them.
- **Deleting the account** needs the words too. It asks the relay to delete everything the key
  wrote and the node to forget the account.
- **Not covered:** an Ortis account whose 12 words were added later as a recovery key has a
  different address. Entering those words here says the account is unknown.
- **In the Ortis app's feed**, posts of such an account show up only after the person has signed
  in to the Ortis app once.

## Still not possible

- **Images.** `/media` is read-only; uploads need a member-gated endpoint on the node.
- **Events, articles, listings.** OSP-16 excludes replaceable kinds for now.
- **Organisation content.** Whether an organisation grants app keys is undecided in OSP-16.
- **On-chain actions** (voting, attesting, proposals). They need session keys on the
  member's account, a MACI key for voting, and gas that does not run through Ortis servers.
