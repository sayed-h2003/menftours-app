-- Local Mirror — cluster roles (run once as the Postgres superuser, against any database).
-- Same role names Supabase has, so every `grant … to anon/authenticated/service_role` in supabase/NNN_*.sql applies as-is.
-- Passwords are supplied by the shell via psql variables (never stored in the repo):
--   psql -v auth_pw='…' -v mirror_pw='…' -f 00_roles.sql
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then create role supabase_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'postgres') then create role postgres superuser login; end if;
  -- sync/backup user: applies deltas with session_replication_role=replica (needs superuser) — local machine only
  if not exists (select 1 from pg_roles where rolname = 'mirror') then create role mirror login superuser; end if;
end $$;
grant anon, authenticated, service_role to authenticator;
alter role authenticator password :'auth_pw';
alter role mirror password :'mirror_pw';
