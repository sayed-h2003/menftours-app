-- Local Mirror — database bootstrap (run once inside the fresh database, as superuser), BEFORE replaying supabase/NNN_*.sql.
-- Recreates the Supabase-shaped surroundings the migrations assume: `extensions` schema + contrib extensions,
-- the shim extensions (pg_cron / pg_net / supabase_vault from mirror/db/ext — copy them into share/extension first),
-- storage/auth/realtime stubs, Supabase default privileges, and the mirror.* bookkeeping tables.
\set ON_ERROR_STOP on
create schema if not exists extensions;
create schema if not exists storage;
create schema if not exists auth;
create schema if not exists realtime;
create schema if not exists mirror;
create schema if not exists cron;
create schema if not exists net;
create schema if not exists vault;

-- contrib (all ship with Postgres for Windows)
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema public;   -- in public on the cloud (gin_trgm_ops, similarity… unqualified)
create extension if not exists fuzzystrmatch with schema extensions;
do $$ begin create extension if not exists "uuid-ossp" with schema extensions; exception when others then raise notice 'uuid-ossp: %', sqlerrm; end $$;   -- مفيش دالة بتستخدمها؛ بعض نسخ ويندوز المحمولة من غيرها
create extension if not exists pg_stat_statements with schema extensions;   -- needs shared_preload_libraries = 'pg_stat_statements' (mirror/db/postgresql.mirror.conf)
-- shims (mirror/db/ext)
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

-- search_path like Supabase: extensions resolve unqualified (gen_random_bytes, digest, levenshtein, pg_stat_statements_reset…)
do $$ begin execute format('alter database %I set search_path = "$user", public, extensions', current_database()); end $$;
set search_path = "$user", public, extensions;

-- auth.* (Supabase Auth is not used by the app; auth.jwt()/auth.role() read PostgREST's GUCs exactly like Supabase's definitions)
create or replace function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
create or replace function auth.role() returns text language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')) $$;
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text, created_at timestamptz default now());

-- storage.* metadata tables (same columns the migrations read/write; the files themselves stay in the cloud in phase 1)
create table if not exists storage.buckets (
  id text primary key, name text not null unique, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(),
  public boolean default false, avif_autodetection boolean default false, file_size_limit bigint, allowed_mime_types text[], owner_id text);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid,
  created_at timestamptz default now(), updated_at timestamptz default now(), last_accessed_at timestamptz default now(), metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored, version text, owner_id text, user_metadata jsonb);
create index if not exists objects_bucket_name on storage.objects (bucket_id, name);

-- realtime.*
create table if not exists realtime.messages (
  id uuid primary key default gen_random_uuid(), topic text not null, extension text not null, payload jsonb, event text, private boolean default false,
  inserted_at timestamptz not null default now(), updated_at timestamptz not null default now());
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as
$$ insert into realtime.messages (topic, extension, payload, event, private) values ($3, 'broadcast', $1, $2, $4) $$;

-- mirror.* bookkeeping: applied migration ledger + sync cursor + runs
create table if not exists mirror.applied (file text primary key, applied_at timestamptz not null default now(), ms int, ok boolean not null, err text, mode text);
create table if not exists mirror.state (k text primary key, v jsonb not null, at timestamptz not null default now());
create table if not exists mirror.sync_log (id bigserial primary key, at timestamptz not null default now(), day date, kind text, puts int, dels int, skipped int, ms int, note text);
revoke all on schema mirror from public, anon, authenticated;

-- Supabase default privileges (what the cloud project has out of the box)
grant usage on schema public, extensions, storage, cron, net to anon, authenticated, service_role;
grant usage on schema vault to service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema storage grant all on tables to anon, authenticated, service_role;
alter default privileges in schema storage grant all on functions to anon, authenticated, service_role;
select 'bootstrap ok' as r;

-- mirror_schema بيبعت الدوال والإجراءات بس ⇒ دالة التجميع الوحيدة في الواجهة (رصيد متراكم) بتتعمل هنا قبل باقي الدوال
create or replace function public._glx_acc_f(s float8, d float8, c float8) returns float8 language sql immutable as $$ select round((coalesce(s, 0) + coalesce(d, 0) - coalesce(c, 0))::numeric, 2)::float8 $$;
do $a$ begin
  if to_regprocedure('public._glx_acc(double precision, double precision)') is null then
    create aggregate public._glx_acc(float8, float8) (sfunc = public._glx_acc_f, stype = float8, initcond = '0');
  end if;
  grant execute on function public._glx_acc(float8, float8) to authenticated;
end $a$;
