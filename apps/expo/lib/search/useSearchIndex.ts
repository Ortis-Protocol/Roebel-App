/**
 * Loads the search index: light columns of everything searchable, fetched in parallel
 * the first time the dialog opens and kept for five minutes. A table that fails just
 * contributes nothing, so one broken query never empties the whole search.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { buildDoc, buildVocabulary, type SearchDoc, type SearchDocInput, type Vocabulary } from './engine';
import { pageDocs } from './pages';
import { ymd } from './intent';

type Row = Record<string, any>;

async function rows(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> {
  try {
    const { data, error } = await q;
    if (error) {
      console.warn('[search-index]', (error as { message?: string }).message ?? error);
      return [];
    }
    return (data as Row[] | null) ?? [];
  } catch (e) {
    console.warn('[search-index]', e);
    return [];
  }
}

const WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** "Sa 27.12. · 19:00" */
export function shortDate(date: string | null | undefined, time?: string | null): string {
  if (!date) return '';
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const today = ymd(new Date());
  const tomorrow = ymd(new Date(Date.now() + 86_400_000));
  const day =
    date === today ? 'Heute' : date === tomorrow ? 'Morgen' : `${WEEKDAY[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
  return time ? `${day} · ${time.slice(0, 5)}` : day;
}

export function euro(n: number | null | undefined): string {
  if (n == null) return '';
  return `${n.toFixed(n % 1 === 0 ? 0 : 2).replace('.', ',')} €`;
}

function snippet(text: string | null | undefined, max = 70): string {
  if (!text) return '';
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export async function fetchSearchIndex(): Promise<SearchDocInput[]> {
  const today = ymd(new Date());
  const [events, movies, restaurants, dishes, listings, deals, tours, apps, audio, proposals, news, posts] =
    await Promise.all([
      rows(
        supabase
          .from('events')
          .select('id,title,description,date,time,location,organizer_name,category,image_url,ticket_price,is_popular,is_cancelled,place_ags')
          .in('status', ['approved', 'seeded'])
          .gte('date', today)
          .order('date', { ascending: true })
          .limit(400)
      ),
      rows(
        supabase
          .from('movies')
          .select('id,title,description,date,time,cover_image_url,fsk')
          .eq('status', 'published')
          .gte('date', today)
          .order('date', { ascending: true })
          .limit(60)
      ),
      rows(
        supabase
          .from('restaurants')
          .select('id,name,slug,description,logo_url,cover_image_url,address,is_featured,place_ags')
          // 'seeded' = town-agent rows of other places; the engine filters on placeAgs
          .in('status', ['published', 'seeded', 'claimed'])
          .limit(100)
      ),
      rows(
        supabase
          .from('menu_items')
          .select('id,name,description,price,image_thumb_url,image_url,is_vegetarian,is_vegan,restaurant:restaurants(name,slug,place_ags)')
          .eq('is_available', true)
          .limit(1000)
      ),
      rows(
        supabase
          .from('marketplace_listings')
          .select('id,title,description,price,price_type,category,neighborhood,media_urls,place_ags')
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(200)
      ),
      rows(
        supabase
          .from('business_deals')
          .select('id,title,description,deal_value,image_url,business:businesses(name)')
          .eq('status', 'active')
          .eq('is_active', true)
          .limit(100)
      ),
      rows(
        supabase
          .from('tours')
          .select('slug,title_de,subtitle_de,description_de,cover_image_url,distance_km,duration_min,categories,highlights_de,start_label_de,family_friendly')
          .eq('is_active', true)
          .limit(100)
      ),
      rows(supabase.from('mini_apps').select('slug,name,description,icon_url,category,tags,featured').eq('status', 'live').limit(100)),
      rows(supabase.from('audio_shows').select('id,title,author,description,cover_url,kind').eq('status', 'published').limit(50)),
      rows(
        supabase
          .from('proposals')
          .select('id,title,summary,category,state,created_at')
          .order('created_at', { ascending: false })
          .limit(60)
      ),
      rows(
        supabase
          .from('news_articles')
          .select('id,title,slug,excerpt,cover_image_url,author_name,category,tags,published_at,place_ags')
          .eq('status', 'published')
          .order('published_at', { ascending: false })
          .limit(100)
      ),
      rows(
        supabase
          .from('posts')
          .select('id,content,media_urls,created_at,likes_count,place_ags,account:accounts!posts_account_id_fkey(name),author:users!posts_wallet_address_fkey(username)')
          .eq('status', 'published')
          .is('hidden_at', null)
          .order('created_at', { ascending: false })
          .limit(300)
      ),
    ]);

  const docs: SearchDocInput[] = [...pageDocs()];

  for (const e of events) {
    if (e.is_cancelled) continue;
    const price = typeof e.ticket_price === 'number' ? e.ticket_price : null;
    docs.push({
      kind: 'event',
      id: e.id,
      title: e.title,
      subtitle: [shortDate(e.date, e.time), e.location].filter(Boolean).join(' · '),
      image: e.image_url,
      href: `/event/${e.id}`,
      date: e.date,
      price,
      free: price == null || price === 0,
      placeAgs: e.place_ags,
      popularity: e.is_popular ? 1 : 0,
      fields: [
        { text: e.category, weight: 0.8 },
        { text: e.organizer_name, weight: 0.75 },
        { text: e.location, weight: 0.7 },
        { text: e.description, weight: 0.45 },
      ],
    });
  }
  for (const m of movies) {
    docs.push({
      kind: 'movie',
      id: m.id,
      title: m.title,
      subtitle: ['Kino', shortDate(m.date, m.time), m.fsk != null ? `FSK ${m.fsk}` : null].filter(Boolean).join(' · '),
      image: m.cover_image_url,
      href: `/movies/${m.id}`,
      date: m.date,
      fields: [
        { text: 'kino film', weight: 0.6 },
        { text: m.description, weight: 0.45 },
      ],
    });
  }
  for (const r of restaurants) {
    docs.push({
      kind: 'restaurant',
      id: r.id,
      title: r.name,
      subtitle: ['Gastronomie', r.address].filter(Boolean).join(' · '),
      image: r.logo_url ?? r.cover_image_url,
      href: `/restaurant/${r.slug}`,
      placeAgs: r.place_ags,
      popularity: r.is_featured ? 0.6 : 0,
      fields: [
        { text: 'restaurant essen gastronomie', weight: 0.5 },
        { text: r.description, weight: 0.55 },
        { text: r.address, weight: 0.5 },
      ],
    });
  }
  for (const d of dishes) {
    const rest = d.restaurant as Row | null;
    docs.push({
      kind: 'dish',
      id: d.id,
      title: d.name,
      subtitle: [rest?.name, euro(d.price), d.is_vegan ? 'vegan' : d.is_vegetarian ? 'vegetarisch' : null]
        .filter(Boolean)
        .join(' · '),
      image: d.image_thumb_url ?? d.image_url,
      href: `/restaurant/dish/${d.id}`,
      price: typeof d.price === 'number' ? d.price : null,
      vegan: !!d.is_vegan,
      vegetarian: !!d.is_vegetarian,
      placeAgs: rest?.place_ags ?? null,
      fields: [
        { text: rest?.name, weight: 0.6 },
        { text: d.description, weight: 0.55 },
        { text: d.is_vegan ? 'vegan vegetarisch' : d.is_vegetarian ? 'vegetarisch' : null, weight: 0.6 },
      ],
    });
  }
  for (const l of listings) {
    const price = typeof l.price === 'number' ? l.price : null;
    docs.push({
      kind: 'listing',
      id: String(l.id),
      title: l.title,
      subtitle: ['Marktplatz', l.price_type === 'free' || price === 0 ? 'Zu verschenken' : euro(price), l.neighborhood]
        .filter(Boolean)
        .join(' · '),
      image: Array.isArray(l.media_urls) ? l.media_urls[0] : null,
      href: `/marketplace/${l.id}`,
      price,
      free: l.price_type === 'free' || price === 0,
      placeAgs: l.place_ags,
      fields: [
        { text: l.category, weight: 0.7 },
        { text: l.description, weight: 0.5 },
        { text: l.neighborhood, weight: 0.4 },
      ],
    });
  }
  for (const d of deals) {
    const biz = d.business as Row | null;
    docs.push({
      kind: 'deal',
      id: d.id,
      title: d.title,
      subtitle: ['Angebot', biz?.name, d.deal_value].filter(Boolean).join(' · '),
      image: d.image_url,
      href: `/deals/${d.id}`,
      fields: [
        { text: biz?.name, weight: 0.75 },
        { text: d.description, weight: 0.5 },
        { text: 'angebot rabatt', weight: 0.4 },
      ],
    });
  }
  for (const t of tours) {
    const facts = [
      t.distance_km ? `${String(t.distance_km).replace('.', ',')} km` : null,
      t.duration_min ? `${Math.round(t.duration_min / 6) / 10} h`.replace('.', ',') : null,
    ];
    docs.push({
      kind: 'tour',
      id: t.slug,
      title: t.title_de,
      subtitle: ['Tour', ...facts].filter(Boolean).join(' · '),
      image: t.cover_image_url,
      href: `/tour/${t.slug}`,
      fields: [
        { text: t.subtitle_de, weight: 0.7 },
        { text: Array.isArray(t.categories) ? t.categories.join(' ') : t.categories, weight: 0.7 },
        { text: Array.isArray(t.highlights_de) ? t.highlights_de.join(' ') : t.highlights_de, weight: 0.55 },
        { text: t.start_label_de, weight: 0.5 },
        { text: t.description_de, weight: 0.4 },
        { text: `tour ausflug${t.family_friendly ? ' familie kinder' : ''}`, weight: 0.4 },
      ],
    });
  }
  for (const a of apps) {
    docs.push({
      kind: 'miniapp',
      id: a.slug,
      title: a.name,
      subtitle: ['Mini-App', snippet(a.description, 50)].filter(Boolean).join(' · '),
      image: a.icon_url,
      href: `/mini-app/${a.slug}`,
      popularity: a.featured ? 0.5 : 0,
      fields: [
        { text: a.category, weight: 0.7 },
        { text: Array.isArray(a.tags) ? a.tags.join(' ') : null, weight: 0.7 },
        { text: a.description, weight: 0.5 },
        { text: 'app', weight: 0.4 },
      ],
    });
  }
  for (const s of audio) {
    docs.push({
      kind: 'audio',
      id: s.id,
      title: s.title,
      subtitle: ['Hören', s.author].filter(Boolean).join(' · '),
      image: s.cover_url,
      href: `/audio/${s.id}`,
      fields: [
        { text: s.author, weight: 0.75 },
        { text: s.description, weight: 0.5 },
        { text: `horen podcast ${s.kind ?? ''}`, weight: 0.4 },
      ],
    });
  }
  for (const p of proposals) {
    docs.push({
      kind: 'proposal',
      id: p.id,
      title: p.title,
      subtitle: ['Bürgerumfrage', snippet(p.summary, 50)].filter(Boolean).join(' · '),
      href: `/proposal/${p.id}`,
      fields: [
        { text: p.category, weight: 0.6 },
        { text: p.summary, weight: 0.55 },
        { text: 'umfrage abstimmung', weight: 0.4 },
      ],
    });
  }
  for (const n of news) {
    docs.push({
      kind: 'news',
      id: n.id,
      title: n.title,
      subtitle: ['Neuigkeit', n.published_at ? shortDate(String(n.published_at).slice(0, 10)) : null].filter(Boolean).join(' · '),
      image: n.cover_image_url,
      href: `/news/${n.slug}`,
      placeAgs: n.place_ags,
      fields: [
        { text: n.excerpt, weight: 0.6 },
        { text: Array.isArray(n.tags) ? n.tags.join(' ') : null, weight: 0.65 },
        { text: n.category, weight: 0.6 },
        { text: n.author_name, weight: 0.5 },
      ],
    });
  }
  for (const p of posts) {
    const text = String(p.content ?? '').trim();
    if (!text) continue;
    const who = (p.account as Row | null)?.name ?? ((p.author as Row | null)?.username ? `@${(p.author as Row).username}` : null);
    docs.push({
      kind: 'post',
      id: p.id,
      title: snippet(text, 80),
      subtitle: ['Beitrag', who].filter(Boolean).join(' · '),
      image: Array.isArray(p.media_urls) ? p.media_urls[0] : null,
      href: `/post/${p.id}`,
      placeAgs: p.place_ags,
      popularity: Math.min(1, (p.likes_count ?? 0) / 20),
      fields: [
        { text, weight: 0.7 },
        { text: who, weight: 0.6 },
      ],
    });
  }
  return docs;
}

export type SearchIndex = { docs: SearchDoc[]; vocab: Vocabulary; ready: boolean };

export function useSearchIndex(enabled: boolean): SearchIndex {
  const q = useQuery({
    queryKey: ['search', 'index'],
    queryFn: fetchSearchIndex,
    enabled,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
  return useMemo(() => {
    const docs = (q.data ?? pageDocs()).map(buildDoc);
    return { docs, vocab: buildVocabulary(docs), ready: !!q.data };
  }, [q.data]);
}
