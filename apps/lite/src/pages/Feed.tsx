import { useState, useSyncExternalStore } from "react";
import type { RecordPost } from "@ortis-protocol/record-client";
import { feed, profiles, thread } from "../lib/data";
import { connectionStore, publishAs, publishError } from "../lib/session";
import { appNameOf } from "../lib/delegation";
import { ago } from "../lib/format";
import { href } from "../lib/router";
import { useData } from "../lib/useData";
import { Text } from "../markdown";
import { Async, Avatar, Back, Empty, Img, Section, Tag } from "../ui";

/**
 * What this browser has published in this visit. The index picks new events up
 * on its next pass, so until then the writer sees their own words from here.
 */
let sent: RecordPost[] = [];
const sentListeners = new Set<() => void>();
const sentStore = {
  subscribe(fn: () => void) {
    sentListeners.add(fn);
    return () => sentListeners.delete(fn);
  },
  get: () => sent,
};

function useAuthor() {
  const conn = useSyncExternalStore(connectionStore.subscribe, connectionStore.get);
  const people = useData("profiles", profiles);
  const me = conn ? people.data?.people.get(conn.member) : undefined;
  return { conn, name: me?.name ?? null, avatar: me?.picture ?? null };
}

function Composer({ parent, placeholder, action }: { parent?: string; placeholder: string; action: string }) {
  const { conn, name, avatar } = useAuthor();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!conn) {
    return (
      <div className="hint">
        <span>{parent ? "Zum Antworten verbindest du Ortis Lite mit der Ortis App." : "Zum Schreiben verbindest du Ortis Lite mit der Ortis App."}</span>
        <a href="#/konto">Verbinden</a>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    const result = await publishAs(1, content, parent ? [["e", parent, "", "root"]] : []);
    setBusy(false);
    if (!result.ok || !result.event) return setError(publishError(result.message));
    sent = [
      {
        id: result.event.id, event_id: result.event.id, author_pubkey: conn.member, author_name: name, author_avatar: avatar,
        is_org: false, is_agent: false, content, media_urls: [], created_at: new Date(result.event.created_at * 1000).toISOString(),
        likes_count: 0, comments_count: 0, parent_event_id: parent ?? null, quoted_event_id: null,
      },
      ...sent,
    ];
    sentListeners.forEach((fn) => fn());
    setText("");
  };

  return (
    <form className="composer" onSubmit={submit}>
      <textarea value={text} onChange={(e) => { setText(e.target.value); setError(null); }} placeholder={placeholder} aria-label={placeholder} maxLength={2000} disabled={busy} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="composer-foot">
        <span className="muted">Als {name ?? "Mitglied"}, öffentlich</span>
        <button className="button button-primary" type="submit" disabled={busy || !text.trim()}>{busy ? "Wird gesendet" : action}</button>
      </div>
    </form>
  );
}

function LikeButton({ id }: { id: string }) {
  const conn = useSyncExternalStore(connectionStore.subscribe, connectionStore.get);
  const [state, setState] = useState<"idle" | "busy" | "done" | string>("idle");
  if (!conn) return null;
  const like = async () => {
    setState("busy");
    const result = await publishAs(7, "+", [["e", id]]);
    setState(result.ok ? "done" : publishError(result.message));
  };
  const failed = state !== "idle" && state !== "busy" && state !== "done";
  return (
    <>
      <div className="form-actions">
        <button className="button" onClick={like} disabled={state === "busy" || state === "done"}>
          {state === "done" ? "Gefällt dir" : state === "busy" ? "Wird gesendet" : "Gefällt mir"}
        </button>
      </div>
      {failed && <p className="error" role="alert">{state}</p>}
    </>
  );
}

function PostCard({ post, linked }: { post: RecordPost; linked?: boolean }) {
  const name = post.author_name ?? "Unbekannt";
  const app = appNameOf(post.event_id);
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

export function FeedPage() {
  const state = useData("feed", feed);
  const mine = useSyncExternalStore(sentStore.subscribe, sentStore.get).filter((p) => !p.parent_event_id);
  return (
    <>
      <Composer placeholder="Was gibt es Neues in der Stadt?" action="Veröffentlichen" />
      {mine.length > 0 && <div className="stack">{mine.map((p) => <PostCard key={p.event_id} post={p} />)}</div>}
      <Async state={state}>
        {(posts) =>
          posts.length === 0 && mine.length === 0 ? (
            <Empty title="Noch keine Beiträge">Sobald jemand in dieser Stadt öffentlich schreibt, steht es hier.</Empty>
          ) : (
            <div className="stack">{posts.filter((p) => !mine.some((m) => m.event_id === p.event_id)).map((p) => <PostCard key={p.event_id} post={p} linked />)}</div>
          )
        }
      </Async>
    </>
  );
}

export function PostPage({ id }: { id: string }) {
  const posts = useData("feed", feed);
  const replies = useData(`thread:${id}`, () => thread(id));
  const mine = useSyncExternalStore(sentStore.subscribe, sentStore.get).filter((p) => p.parent_event_id === id);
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
              <LikeButton id={post.event_id} />
            </>
          );
        }}
      </Async>
      <Section title="Antworten">
        <Async state={replies} rows={2}>
          {(list) => {
            const all = [...list.filter((r) => !mine.some((m) => m.event_id === r.event_id)), ...mine].sort((a, b) => a.created_at.localeCompare(b.created_at));
            return all.length === 0 ? <p className="muted">Noch keine Antworten.</p> : (
              <div className="stack">{all.map((r) => <PostCard key={r.event_id} post={r} />)}</div>
            );
          }}
        </Async>
        <div style={{ marginTop: 12 }}>
          <Composer parent={id} placeholder="Antwort schreiben" action="Antworten" />
        </div>
      </Section>
    </>
  );
}
