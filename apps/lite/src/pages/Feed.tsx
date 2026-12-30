import { useEffect, useId, useState, useSyncExternalStore } from "react";
import type { RecordPost } from "@ortis-protocol/record-client";
import { feed, profiles, thread } from "../lib/data";
import { charsLeft, POST_LIMIT, REPLY_LIMIT } from "../lib/limits";
import { outbox } from "../lib/outbox";
import { getPlace, isServed, placeTags } from "../lib/place";
import { client } from "../lib/record";
import { APP_NAME, connectionStore, publishAs, publishError, refreshStatus } from "../lib/session";
import { appNameOf, signerOf } from "../lib/delegation";
import { ago } from "../lib/format";
import { href } from "../lib/router";
import { useData } from "../lib/useData";
import { Text } from "../markdown";
import { Async, Avatar, Back, Empty, Img, Section, Tag } from "../ui";

function useAuthor() {
  const conn = useSyncExternalStore(connectionStore.subscribe, connectionStore.get);
  const people = useData("profiles", profiles);
  const me = conn ? people.data?.people.get(conn.member) : undefined;
  return { conn, name: me?.name ?? conn?.own?.name ?? null, avatar: me?.picture ?? null };
}

function Composer({ parent, placeholder, action }: { parent?: string; placeholder: string; action: string }) {
  const { conn, name, avatar } = useAuthor();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counterId = useId();
  const limit = parent ? REPLY_LIMIT : POST_LIMIT;
  const left = charsLeft(text, limit);

  const place = getPlace();
  if (!parent && !isServed(place)) {
    return <div className="hint"><span>In {place!.name} kann man hier noch nicht schreiben.</span><a href="#/gemeinde">Gemeinde wechseln</a></div>;
  }
  if (!conn) {
    return (
      <div className="hint">
        <span>{parent ? "Zum Antworten brauchst du ein Konto." : "Zum Schreiben brauchst du ein Konto."}</span>
        <a href="#/konto">Zum Konto</a>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!content || left < 0 || busy) return;
    setBusy(true);
    setError(null);
    const result = await publishAs(1, content, parent ? [["e", parent, "", "root"]] : placeTags(place));
    setBusy(false);
    if (!result.ok || !result.event) {
      // A refusal may mean the member ended the permission: find out now.
      void refreshStatus(true);
      return setError(publishError(result.message));
    }
    outbox.addPost({
      id: result.event.id, event_id: result.event.id, author_pubkey: conn.member, author_name: name, author_avatar: avatar,
      is_org: false, is_agent: false, content, media_urls: [], created_at: new Date(result.event.created_at * 1000).toISOString(),
      likes_count: 0, comments_count: 0, parent_event_id: parent ?? null, quoted_event_id: null,
      place: place?.ags ?? null,
    });
    setText("");
  };

  return (
    <form className="composer" onSubmit={submit}>
      <textarea value={text} onChange={(e) => { setText(e.target.value); setError(null); }} placeholder={placeholder} aria-label={placeholder} aria-describedby={counterId} aria-invalid={left < 0} disabled={busy} />
      {error && <p className="error" role="alert">{error}</p>}
      {/* No maxLength on the field: it would silently cut pasted text. */}
      <p id={counterId} className={left < 0 ? "counter error" : "counter muted"} hidden={!text.trim()}>
        {left < 0 ? `${-left} Zeichen zu viel, höchstens ${limit}` : `${limit - left} von ${limit} Zeichen`}
      </p>
      <div className="composer-foot">
        <span className="muted">Als {name ?? "Mitglied"}, öffentlich</span>
        <button className="button button-primary" type="submit" disabled={busy || !text.trim() || left < 0}>{busy ? "Wird gesendet" : action}</button>
      </div>
    </form>
  );
}

/** Ask the relay to delete something this app key wrote. */
const publishDeletion = (id: string, kind: number) => publishAs(5, "", [["e", id], ["k", String(kind)]]);

/** `like` is the id of our own reaction, "other" when the member liked it elsewhere, null when not liked. */
function LikeButton({ id }: { id: string }) {
  const conn = useSyncExternalStore(connectionStore.subscribe, connectionStore.get);
  const [like, setLike] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const member = conn?.member;
  const appKey = conn?.appKey;

  useEffect(() => {
    if (!member) return;
    let live = true;
    client.events({ kinds: [7], e: [id], limit: 200 }).then(
      (list) => {
        if (!live) return;
        const mine = list.find((ev) => ev.pubkey === member && ev.content !== "-");
        const next = mine ? (signerOf(mine.id) === appKey ? mine.id : "other") : null;
        // Someone who tapped while this was loading knows better than the index does.
        setLike((known) => (known === undefined ? next : known));
      },
      () => live && setLike((known) => (known === undefined ? null : known)),
    );
    return () => {
      live = false;
    };
  }, [id, member, appKey]);

  if (!conn) return null;
  const toggle = async () => {
    setBusy(true);
    setError(null);
    const result = like ? await publishDeletion(like, 7) : await publishAs(7, "+", [["e", id]]);
    setBusy(false);
    if (!result.ok || !result.event) return setError(publishError(result.message));
    setLike(like ? null : result.event.id);
  };
  return (
    <>
      <div className="form-actions">
        <button className="button" onClick={toggle} aria-pressed={!!like} disabled={busy || like === undefined || like === "other"}>
          {busy ? "Wird gesendet" : like ? "Gefällt dir" : "Gefällt mir"}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

/** Only for what this installation wrote: no other key can delete it from here. */
function DeleteButton({ id }: { id: string }) {
  const [step, setStep] = useState<"idle" | "confirm" | "busy">("idle");
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setStep("busy");
    setError(null);
    const result = await publishDeletion(id, 1);
    if (result.ok) return outbox.markDeleted(id);
    setStep("idle");
    setError(publishError(result.message));
  };
  return (
    <div className="post-actions">
      {step === "idle" ? (
        <button className="button" onClick={() => setStep("confirm")}>Löschen</button>
      ) : (
        <>
          <button className="button button-danger" onClick={remove} disabled={step === "busy"}>{step === "busy" ? "Wird gelöscht" : "Endgültig löschen"}</button>
          <button className="button" onClick={() => setStep("idle")} disabled={step === "busy"}>Behalten</button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** The index's posts plus our newest ones, minus what we just deleted. */
function useMerged(posts: RecordPost[], parent: string | null): RecordPost[] {
  const box = useSyncExternalStore(outbox.subscribe, outbox.get);
  const gone = new Set(box.deleted.map((d) => d.id));
  const known = new Set(posts.map((p) => p.event_id));
  const fresh = box.posts.filter((p) => p.parent_event_id === parent && (parent !== null || p.place === (getPlace()?.ags ?? null)) && !known.has(p.event_id));
  return [...fresh, ...posts].filter((p) => !gone.has(p.event_id));
}

function PostCard({ post, linked }: { post: RecordPost; linked?: boolean }) {
  const name = post.author_name ?? "Unbekannt";
  const conn = useSyncExternalStore(connectionStore.subscribe, connectionStore.get);
  const box = useSyncExternalStore(outbox.subscribe, outbox.get);
  const fresh = box.posts.some((p) => p.event_id === post.event_id);
  const app = appNameOf(post.event_id) ?? (fresh ? APP_NAME : null);
  const own = !!conn && (fresh || signerOf(post.event_id) === conn.appKey);
  const body = (
    <>
      <header className="post-head">
        <Avatar src={post.author_avatar} name={name} square={post.is_org} />
        <span className="post-author">
          <span className="row-title">{name}</span>
          <span className="row-meta">{ago(post.created_at)}{app && ` · über ${app}`}</span>
        </span>
        {post.is_agent && <Tag>KI-Agent</Tag>}
        {post.is_org && !post.is_agent && <Tag>Organisation</Tag>}
      </header>
      {post.content && <Text text={post.content} />}
      {post.media_urls.length > 0 && (
        <div className={"media media-" + Math.min(post.media_urls.length, 2)}>
          {post.media_urls.slice(0, 4).map((url) => <Img key={url} src={url} />)}
        </div>
      )}
      <footer className="post-foot">
        <span>{post.likes_count} Gefällt mir</span>
        <span>{post.comments_count} {post.comments_count === 1 ? "Antwort" : "Antworten"}</span>
      </footer>
      {own && <DeleteButton id={post.event_id} />}
    </>
  );
  // A card that contains links cannot itself be a link, so the whole-card link is an overlay.
  return (
    <article className="post">
      {linked && <a className="post-link" href={href("beitrag", post.event_id)} aria-label={`Beitrag von ${name} öffnen`} />}
      {body}
    </article>
  );
}

function FeedList({ posts }: { posts: RecordPost[] }) {
  const all = useMerged(posts, null);
  if (all.length === 0) return <Empty title="Noch keine Beiträge">Sobald jemand öffentlich für {getPlace()?.name ?? "diese Stadt"} schreibt, steht es hier.</Empty>;
  const served = new Set(posts.map((p) => p.event_id));
  // A post the index does not have yet has no page to open.
  return <div className="stack">{all.map((p) => <PostCard key={p.event_id} post={p} linked={served.has(p.event_id)} />)}</div>;
}

export function FeedPage() {
  const state = useData("feed", feed);
  return (
    <>
      <Composer placeholder="Was gibt es Neues in der Stadt?" action="Veröffentlichen" />
      <Async state={state}>{(posts) => <FeedList posts={posts} />}</Async>
    </>
  );
}

function ReplyList({ replies, parent }: { replies: RecordPost[]; parent: string }) {
  const all = useMerged(replies, parent).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (all.length === 0) return <p className="muted">Noch keine Antworten.</p>;
  return <div className="stack">{all.map((r) => <PostCard key={r.event_id} post={r} />)}</div>;
}

export function PostPage({ id }: { id: string }) {
  const posts = useData("feed", feed);
  const replies = useData(`thread:${id}`, () => thread(id));
  const deleted = useSyncExternalStore(outbox.subscribe, outbox.get).deleted.some((d) => d.id === id);
  if (deleted) {
    return (
      <>
        <Back to={href("feed")} label="Beiträge" />
        <Empty title="Beitrag gelöscht">Der Knoten entfernt ihn aus dem Register. Kopien auf anderen Relays können bestehen bleiben.</Empty>
      </>
    );
  }
  return (
    <>
      <Back to={href("feed")} label="Beiträge" />
      <Async state={posts} rows={1}>
        {(all) => {
          const post = all.find((p) => p.event_id === id);
          if (!post) return <Empty title="Beitrag nicht gefunden">Er ist älter als die letzten 200 Beiträge oder wurde zurückgezogen.</Empty>;
          return (
            <>
              <PostCard post={post} />
              <LikeButton key={id} id={id} />
            </>
          );
        }}
      </Async>
      <Section title="Antworten">
        <Async state={replies} rows={2}>{(list) => <ReplyList replies={list} parent={id} />}</Async>
        <div style={{ marginTop: 12 }}>
          <Composer parent={id} placeholder="Antwort schreiben" action="Antworten" />
        </div>
      </Section>
    </>
  );
}
