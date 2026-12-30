-- A person can withdraw the server's access to their sealed data in the app and give it back
-- (apps/web/src/lib/chat/data-access.ts). While server_wrap is null the server has no key.
-- key_check is a hash of the 256-bit data key, written on withdrawal: it lets the server recognise
-- the right key when the person hands it back, and does not help anyone to find the key.
alter table public.user_data_keys add column if not exists key_check text
  check (key_check is null or key_check ~ '^[0-9a-f]{64}$');
create index if not exists user_data_keys_withdrawn_idx on public.user_data_keys (wallet) where server_wrap is null;
