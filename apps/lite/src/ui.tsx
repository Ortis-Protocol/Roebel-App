import { useState, type ReactNode } from "react";
import type { Loaded } from "./lib/useData";
import { getNodeUrl } from "./lib/record";

export function Img({ src, alt = "", className }: { src: string | null | undefined; alt?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return <img src={src} alt={alt} className={className} loading="lazy" decoding="async" onError={() => setBroken(true)} />;
}

export function Avatar({ src, name, square }: { src: string | null | undefined; name: string | null; square?: boolean }) {
  const [broken, setBroken] = useState(false);
  const cls = "avatar" + (square ? " avatar-square" : "");
  if (src && !broken) return <img className={cls} src={src} alt="" loading="lazy" onError={() => setBroken(true)} />;
  return <span className={cls} aria-hidden="true">{(name ?? "?").trim().charAt(0).toUpperCase() || "?"}</span>;
}

export function Skeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Wird geladen">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton-row" key={i}>
          <div className="skeleton skeleton-thumb" />
          <div className="skeleton-lines">
            <div className="skeleton" style={{ width: `${70 - (i % 3) * 12}%` }} />
            <div className="skeleton" style={{ width: `${40 + (i % 2) * 15}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Unreachable({ error }: { error: Error }) {
  return (
    <div className="empty" role="alert">
      <p className="empty-title">Der Knoten antwortet nicht</p>
      <p>
        {new URL(getNodeUrl()).host} ist gerade nicht erreichbar. Prüfe deine Verbindung und lade die Seite neu, oder
        wähle unter <a href="#/knoten">Knoten</a> einen anderen.
      </p>
      <p className="mono small">{error.message}</p>
    </div>
  );
}

/** Loading, error and empty handling in one place, so every list behaves the same. */
export function Async<T>({ state, rows, children }: { state: Loaded<T>; rows?: number; children: (data: T) => ReactNode }) {
  if (state.error) return <Unreachable error={state.error} />;
  if (state.loading || state.data === undefined) return <Skeleton rows={rows} />;
  return <>{children(state.data)}</>;
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? "is-active" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Back({ to, label }: { to: string; label: string }) {
  return (
    <a className="back" href={to}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {label}
    </a>
  );
}

export function Section({ title, children, count }: { title: string; children: ReactNode; count?: number }) {
  return (
    <section className="section">
      <h2>
        {title}
        {count !== undefined && <span className="count">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

/** A list row: optional thumbnail, title, up to two lines of detail. */
export function Row({ to, thumb, title, meta, detail, badge }: { to?: string; thumb?: ReactNode; title: string; meta?: ReactNode; detail?: ReactNode; badge?: ReactNode }) {
  const body = (
    <>
      {thumb}
      <span className="row-body">
        <span className="row-title">{title}</span>
        {meta && <span className="row-meta">{meta}</span>}
        {detail && <span className="row-detail">{detail}</span>}
      </span>
      {badge}
    </>
  );
  return to ? <a className="row" href={to}>{body}</a> : <div className="row">{body}</div>;
}

export function Thumb({ src }: { src: string | null | undefined }) {
  return <span className="thumb"><Img src={src} /></span>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>;
}
