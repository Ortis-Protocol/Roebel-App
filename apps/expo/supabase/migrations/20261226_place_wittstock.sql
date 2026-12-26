-- Ortis place: Wittstock/Dosse (AGS 12068468, Ostprignitz-Ruppin, Brandenburg), status 'seeding'.
-- Same model as Neubrandenburg, Büchen and Strausberg (20261203b_place_tenancy): the daily
-- event-sources cron reads the pages below and writes events / news with status 'seeded',
-- then creates unclaimed organiser profiles. The Röbel store app never reads 'seeded' rows.
--
-- Sources checked 2026-12-26:
--   - wittstock.de (Verwaltungsportal, server-rendered): calendar, district filters, news list.
--     robots.txt blocks named SEO/AI bots only; one fetch per page and day.
--   - The news RSS (/news/rss.xml) wraps titles in CDATA, which pageToText drops: use the HTML list.
--   - rundum.wittstock.de/events.html loads its calendar by script (empty for the crawler): left out.
--   - Stadtstack has no data for this AGS (coverage: unsupported_place), so the Ortsassistent
--     answers without council or statistics tools here.

insert into public.places (ags, name, state_code, lat, lng, status) values
  ('12068468', 'Wittstock/Dosse', 'bb', 53.1633, 12.4859, 'seeding')
on conflict (ags) do update set status = excluded.status;

-- created_at is staggered on purpose: the cron runs sources in created_at order, four at a
-- time. The town calendar must finish before the district and museum pages run, because they
-- list some of the same events and the duplicate check reads what is already stored.
insert into public.event_sources (name, url, place_ags, kind, enabled, created_at) values
  ('Stadt Wittstock/Dosse · Veranstaltungskalender', 'https://www.wittstock.de/veranstaltungen/index.php',            '12068468', 'events', true, now()),
  ('Stadt Wittstock/Dosse · Nachrichten',            'https://www.wittstock.de/news/1',                               '12068468', 'news',   true, now() + interval '1 second'),
  ('Wittstock/Dosse · Veranstaltungen in Freyenstein', 'https://www.wittstock.de/veranstaltungen/rubrik.php?ort=1434', '12068468', 'events', true, now() + interval '2 seconds'),
  ('Wittstock/Dosse · Veranstaltungen in Zempow',    'https://www.wittstock.de/veranstaltungen/rubrik.php?ort=1442',  '12068468', 'events', true, now() + interval '3 seconds'),
  ('Kreismuseen Alte Bischofsburg · Veranstaltungen', 'https://www.mdk-wittstock.de/veranstaltungen/index.php',       '12068468', 'events', true, now() + interval '4 seconds')
on conflict (url, kind) do nothing;
