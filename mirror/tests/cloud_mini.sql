-- Local Mirror — سحابة وهمية صغيرة لاختبار ويندوز: بنية وبيانات مخترعة بالكامل (مش منقولة من أي قاعدة حقيقية).
-- بتقلّد شكل ردود دوال mirror_* اللي البرنامج بيناديها بس. تتشغّل مرة واحدة على قاعدة فاضية كـ superuser:
--   psql -v auth_pw=… -v jwt_secret=… -v test_user=… -v test_pw=… -f cloud_mini.sql        ثم فرق اليوم: select cloud.next_day();
\set ON_ERROR_STOP on
create role anon nologin; create role authenticated nologin; create role service_role nologin; create role mirror nologin;
create role authenticator login noinherit password :'auth_pw'; grant anon, authenticated, service_role, mirror to authenticator;
create schema extensions; create extension pgcrypto with schema extensions; grant usage on schema extensions, public to anon, authenticated, mirror;
create schema cloud;
create table cloud.setting (k text primary key, v text not null);
insert into cloud.setting values ('jwt', :'jwt_secret'), ('user', :'test_user'), ('hash', encode(extensions.digest(:'test_pw', 'sha256'), 'hex'));
create table cloud.nights (d date primary key);
create table cloud.versions (tbl text, k text, r jsonb, born date not null, died date);      -- نسخ الصفوف: died فاضي = الحالي
create table cloud.ddl (kind text, n text, d text, primary key (kind, n));                    -- البنية اللي بتتنقل للجهاز
create function cloud.today() returns date language sql stable as $$ select (now() at time zone 'Africa/Cairo')::date $$;

-- ── البنية المخترعة ──
insert into cloud.ddl values
 ('ext', 'pgcrypto', 'create extension if not exists pgcrypto with schema extensions;'),
 ('types', 'demo_kind', $d$do $x$ begin if to_regtype('public.demo_kind') is null then create type public.demo_kind as enum ('a', 'b'); end if; end $x$;$d$),
 ('seq', 'demo_note_seq', 'create sequence if not exists public.demo_note_seq;'),
 ('tables', 'app_secrets', E'create table if not exists public.app_secrets (\n  k text not null,\n  v text,\n  constraint app_secrets_pkey primary key (k)\n);\nalter table public.app_secrets enable row level security;'),
 ('tables', 'data_versions', E'create table if not exists public.data_versions (\n  group_name text not null primary key,\n  token text,\n  updated_at timestamp with time zone default now()\n);'),
 ('tables', 'demo_login', E'create table if not exists public.demo_login (\n  name text not null primary key,\n  title text,\n  hash text not null\n);\nalter table public.demo_login enable row level security;'),
 ('tables', 'demo_people', E'create table if not exists public.demo_people (\n  id bigint generated always as identity not null primary key,\n  name text not null,\n  phone text,\n  kind demo_kind default ''a''::demo_kind not null\n);'),
 ('tables', 'demo_notes', E'create table if not exists public.demo_notes (\n  id bigint default nextval(''demo_note_seq''::regclass) not null primary key,\n  person_id bigint not null,\n  body text,\n  amount numeric(12,2) default 0 not null\n);'),
 ('idx', 'demo_people_name', 'create index if not exists demo_people_name on public.demo_people using btree (name);'),
 ('views', 'demo_totals', 'create or replace view public.demo_totals as select person_id, sum(amount) as total from public.demo_notes group by person_id'),
 ('fk', 'demo_notes.demo_notes_person', $d$do $x$ begin if not exists (select 1 from pg_constraint where conname = 'demo_notes_person') then alter table public.demo_notes add constraint demo_notes_person foreign key (person_id) references public.demo_people (id); end if; end $x$;$d$),
 ('pol', 'demo_login.demo_none', $d$do $x$ begin if not exists (select 1 from pg_policies where tablename = 'demo_login') then create policy demo_none on public.demo_login for select to anon using (false); end if; end $x$;$d$),
 ('fn', 'demo_stamp()', $d$create or replace function public.demo_stamp() returns trigger language plpgsql as $f$ begin new.name := btrim(new.name); return new; end $f$;$d$),
 ('fn', 'demo_count()', $d$create or replace function public.demo_count() returns bigint language sql stable security definer set search_path = public as $f$ select count(*) from demo_people $f$;$d$),
 ('fn', 'demo_phone(bigint)', $d$create or replace function public.demo_phone(p_id bigint) returns text language sql stable security definer set search_path = public as $f$ select coalesce((select phone from demo_people where id = p_id), '') $f$;$d$),
 -- اسمها مش باين إنها كتابة ⇒ لازم التريجر المحلي (98_read_only.sql) هو اللي يرفضها مش البوابة
 ('fn', 'demo_visit()', $d$create or replace function public.demo_visit() returns int language sql security definer set search_path = public as $f$ update demo_people set phone = 'x' where id = 1 returning 1 $f$;$d$),
 ('fn', 'app_login(text,text)', $d$create or replace function public.app_login(p_user text, p_hash text) returns jsonb language plpgsql security definer set search_path = public, extensions as $f$
   declare who demo_login; body text; until_s bigint := extract(epoch from now())::bigint + 3600; begin
     select * into who from demo_login where name = p_user and hash = p_hash; if not found then return '{"success": false}'; end if;
     select x.h || '.' || translate(encode(hmac(x.h, (select v from app_secrets where k = 'jwt_secret'), 'sha256'), 'base64'), E'+/=\n', '-_') into body
       from (select string_agg(translate(encode(convert_to(p, 'UTF8'), 'base64'), E'+/=\n', '-_'), '.' order by o) h
               from unnest(array['{"alg":"HS256","typ":"JWT"}', jsonb_build_object('role', 'authenticated', 'app_user', who.name, 'perms', '["admin"]'::jsonb, 'exp', until_s)::text]) with ordinality u (p, o)) x;
     return jsonb_build_object('success', true, 'username', who.name, 'fullName', who.title, 'permissionsRaw', '["admin"]', 'token', body, 'expiresAt', until_s * 1000); end $f$;$d$),
 -- زي دالة حقيقية مسحوبة من كل المستخدمين على السحابة: مالهاش سطر acl ⇒ لازم تبقى مقفولة على الجهاز
 ('fn', 'demo_hidden()', $d$create or replace function public.demo_hidden() returns text language sql stable security definer set search_path = public as $f$ select 'سري' $f$;$d$),
 ('acl', 'f:app_login(text,text)', '{"anon": ["EXECUTE"], "authenticated": ["EXECUTE"]}'), ('acl', 'f:demo_count()', '{"authenticated": ["EXECUTE"]}'),
 ('acl', 'f:demo_phone(bigint)', '{"anon": ["EXECUTE"], "authenticated": ["EXECUTE"]}'), ('acl', 'f:demo_visit()', '{"authenticated": ["EXECUTE"]}'),
 ('acl', 't:demo_notes', '{"authenticated": ["SELECT"]}'), ('acl', 't:demo_totals', '{"authenticated": ["SELECT"], "inv": true}'),
 ('trg', 'demo_people.demo_stamp', $d$do $x$ begin if not exists (select 1 from pg_trigger where tgname = 'demo_stamp') then create trigger demo_stamp before insert or update on public.demo_people for each row execute function public.demo_stamp(); end if; end $x$;$d$);

-- ── البيانات المخترعة (ليلة امبارح) ──
insert into cloud.nights values (cloud.today() - 1);
insert into cloud.versions select 'demo_people', i::text, jsonb_build_object('id', i, 'name', 'عميل تجريبي ' || i, 'phone', '0100000' || lpad(i::text, 4, '0'), 'kind', case i % 2 when 0 then 'a' else 'b' end), cloud.today() - 1 from generate_series(1, 1200) i;
insert into cloud.versions select 'demo_notes', i::text, jsonb_build_object('id', i, 'person_id', i, 'body', 'ملاحظة ' || i, 'amount', i * 10.5), cloud.today() - 1 from generate_series(100, 400) i;
insert into cloud.versions select 'demo_login', u.v, jsonb_build_object('name', u.v, 'title', 'مستخدم تجريبي', 'hash', h.v), cloud.today() - 1 from cloud.setting u, cloud.setting h where u.k = 'user' and h.k = 'hash';
insert into cloud.versions values ('data_versions', 'demo', '{"group_name": "demo", "token": "1"}', cloud.today() - 1);

-- فرق النهارده: تعديل (7) + حذف (9) + إضافة (5001)
create function cloud.next_day() returns text language plpgsql as $$ declare d date := cloud.today(); old jsonb; begin
  insert into cloud.nights values (d);
  update cloud.versions set died = d where tbl = 'demo_people' and k = '7' returning r into old; insert into cloud.versions values ('demo_people', '7', old || '{"phone": "0111111111"}', d);
  update cloud.versions set died = d where tbl = 'demo_people' and k = '9';
  insert into cloud.versions values ('demo_people', '5001', '{"id": 5001, "name": "عميل جديد النهارده", "phone": "0122222222", "kind": "b"}', d);
  return 'ok'; end $$;

-- ── الدوال اللي البرنامج بيناديها على السحابة (نفس شكل الردود) ──
create function mirror_login(p_user text, p_hash text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$ declare h text; t bigint := extract(epoch from now())::bigint + 7200; begin
  if not exists (select 1 from cloud.setting a, cloud.setting b where a.k = 'user' and a.v = p_user and b.k = 'hash' and b.v = p_hash) then return '{"success": false}'; end if;
  select string_agg(translate(encode(convert_to(p, 'UTF8'), 'base64'), E'+/=\n', '-_'), '.' order by o) into h from unnest(array['{"alg":"HS256","typ":"JWT"}', jsonb_build_object('role', 'mirror', 'exp', t)::text]) with ordinality u (p, o);
  return jsonb_build_object('success', true, 'token', h || '.' || translate(encode(hmac(h, (select v from cloud.setting where k = 'jwt'), 'sha256'), 'base64'), E'+/=\n', '-_')); end $$;
create function mirror_schema(p_kind text, p_after text, p_size int) returns jsonb language plpgsql stable security definer as $$ begin
  if not exists (select 1 from cloud.ddl where kind = p_kind) then raise exception 'p_kind' using errcode = '22023'; end if;   -- زي السحابة لما ما تعرفش النوع
  return (with p as (select n, d from cloud.ddl where kind = p_kind and n > p_after order by n limit p_size) select jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object('n', n, 'd', d) order by n), '[]'), 'next', case when count(*) = p_size then max(n) end) from p); end $$;
create function mirror_seed_tables() returns jsonb language sql stable security definer as $$
  select jsonb_build_object('as_of', (select max(d) from cloud.nights), 'tables', (select jsonb_agg(jsonb_build_object('t', tbl, 'n', c)) from (select tbl, count(*) c from cloud.versions where died is null group by 1) x)) $$;
create function mirror_seed(p_tbl text, p_after text, p_size int) returns jsonb language sql stable security definer as $$
  with p as (select k, r from cloud.versions where tbl = p_tbl and died is null and k > p_after order by k limit p_size) select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('k', k, 'r', r) order by k), '[]')) from p $$;
create function mirror_pull(p_day date, p_op text, p_t text, p_k text, p_size int) returns jsonb language sql stable security definer as $$
  select case when not exists (select 1 from cloud.nights where d = p_day) then '{"pending": true}'::jsonb else jsonb_build_object('day', p_day,
    'end', coalesce((select jsonb_agg(jsonb_build_object('t', tbl, 'k', k)) from cloud.versions where died = p_day), '[]'), 'put', coalesce((select jsonb_agg(jsonb_build_object('t', tbl, 'k', k, 'r', r)) from cloud.versions where born = p_day), '[]'), 'next', null) end $$;
create function mirror_hot(p_known jsonb) returns jsonb language sql stable as $$ select '{"same": true}'::jsonb $$;
revoke execute on all functions in schema public from public; grant execute on function mirror_login(text, text) to anon;
grant execute on function mirror_schema(text, text, int), mirror_seed_tables(), mirror_seed(text, text, int), mirror_pull(date, text, text, text, int), mirror_hot(jsonb) to mirror;
select 'cloud mini ok' r, (select count(*) from cloud.versions) versions, (select count(*) from cloud.ddl) ddl;
