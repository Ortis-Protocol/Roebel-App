-- Aktionen with pictures and a video (2026-12-22): up to 8 images and 1 video per Aktion, in the
-- order the organisation chose. Items are { "type": "image" | "video", "url": "https://…" }; the API
-- only accepts our public Supabase Storage objects or Cloudflare Stream (lib/org-campaigns.ts parseMedia).
alter table public.org_campaigns
  add column if not exists media jsonb not null default '[]'::jsonb
  check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 9);
