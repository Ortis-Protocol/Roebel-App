-- The apps publish a member's own feed posts to the node when nostr_publications has no
-- row for them. A post imported from a connected app (20261229c) is already on the node,
-- signed by that app, so without a row it would be published a second time under the
-- member's own key. The row carries no event id and no key: the table is public.
do $$
declare d text := pg_get_functiondef('public.import_app_post(text,text,text,text,text,text[],text,text,timestamptz)'::regprocedure);
declare anchor text := E'  return jsonb_strip_nulls(jsonb_build_object(\n    ''outcome'', case';
begin
  if position('nostr_publications' in d) > 0 then return; end if;
  if position(anchor in d) = 0 then raise exception 'unexpected function body'; end if;
  execute replace(d, anchor, E'  -- The apps publish a member''s own posts to the node when the ledger has no row for them.\n  -- This post is already there, signed by the app. No event id and no key: the table is public.\n  if v_post is not null then\n    insert into nostr_publications (source_type, source_id, pubkey_hex, event_id, status, relay_message)\n    values (''post'', v_post::text, repeat(''0'', 64), null, ''published'', ''written by a connected app'')\n    on conflict (source_type, source_id) do nothing;\n  end if;\n\n' || anchor);
end $$;
