-- Sealed user data (apps/web/src/lib/chat/sealed.ts): AI chats, chat files, agent memory and the
-- personal wiki are stored encrypted, each person under their own data key.
--
-- One row per person holds that key twice, never in the clear:
--   user_wrap    encrypted to the person's own Nostr key. Only their device opens it.
--   server_wrap  encrypted with the server's master key (an environment secret, not in this
--                database). This is the delegation that keeps routines working while the person is
--                away. Setting it to null cuts the server off; revoked_at records when.
-- A copy of the database therefore shows ciphertext only.

create table if not exists public.user_data_keys (
  wallet       text primary key check (wallet ~ '^0x[0-9a-f]{40}$'),
  server_wrap  text,
  user_wrap    text,
  user_pubkey  text check (user_pubkey is null or user_pubkey ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz
);

alter table public.user_data_keys enable row level security;
revoke all on public.user_data_keys from public, anon, authenticated;
grant all on public.user_data_keys to service_role;

-- A sealed fact is longer than its text; the 500-character limit is kept by the server (cleanFact).
alter table public.agent_memory drop constraint if exists agent_memory_fact_check;
alter table public.agent_memory add constraint agent_memory_fact_check check (char_length(fact) between 1 and 4000);

-- Off until switched on: 'true' = everyone, a comma-separated list = those wallets only.
-- Reading sealed rows never depends on this switch.
insert into public.app_settings (key, value) values ('user_data_sealing', 'false')
on conflict (key) do nothing;
