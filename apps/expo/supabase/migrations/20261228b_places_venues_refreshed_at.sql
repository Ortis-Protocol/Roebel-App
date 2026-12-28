-- Last successful OpenStreetMap refresh of a place's seeded restaurants and businesses
-- (weekly cron /api/cron/place-venues in apps/web). The job takes the longest-waiting place first.
alter table public.places add column if not exists venues_refreshed_at timestamptz;
