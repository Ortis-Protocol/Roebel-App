import type { RecordPost } from "@ortis-protocol/record-client";
import { feed, thread } from "../lib/data";
import { ago } from "../lib/format";
import { href } from "../lib/router";
import { useData } from "../lib/useData";
import { Text } from "../markdown";
import { Async, Avatar, Back, Empty, Img, Section, Tag } from "../ui";

function PostCard({ post, linked }: { post: RecordPost; linked?: boolean }) {
  const name = post.author_name ?? "Unbekannt";
  const body = (
    <>
      <header className="post-head">
        <Avatar src={post.author_avatar} name={name} square={post.is_org} />
        <span className="post-author">
          <span className="row-title">{name}</span>
          <span className="row-meta">{ago(post.created_at)}</span>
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
  return (
    <Async state={state}>
      {(posts) =>
        posts.length === 0 ? (
          <Empty title="Noch keine Beiträge">Sobald jemand in dieser Stadt öffentlich schreibt, steht es hier.</Empty>
        ) : (
          <div className="stack">{posts.map((p) => <PostCard key={p.event_id} post={p} linked />)}</div>
        )
      }
    </Async>
  );
}

export function PostPage({ id }: { id: string }) {
  const posts = useData("feed", feed);
  const replies = useData(`thread:${id}`, () => thread(id));
  return (
    <>
      <Back to={href("feed")} label="Beiträge" />
      <Async state={posts} rows={1}>
        {(all) => {
          const post = all.find((p) => p.event_id === id);
          if (!post) return <Empty title="Beitrag nicht gefunden">Er ist älter als die letzten 200 Beiträge oder wurde zurückgezogen.</Empty>;
          return <PostCard post={post} />;
        }}
      </Async>
      <Section title="Antworten">
        <Async state={replies} rows={2}>
          {(list) =>
            list.length === 0 ? <p className="muted">Noch keine Antworten.</p> : (
              <div className="stack">
                {[...list].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => <PostCard key={r.event_id} post={r} />)}
              </div>
            )
          }
        </Async>
      </Section>
    </>
  );
}
