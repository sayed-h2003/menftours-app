-- Local Mirror — الكتابة أوفلاين (المرحلة 1): سجل الأوامر + تتبّع الصفوف. docs/OFFLINE_WRITES_DESIGN.md
-- بيتنفذ لو الإعداد offlineWrites مفتوح أو فيه أوامر معلّقة (DbInit.EnsureLocalAsync) — idempotent.
--   · الواجهة عمرها ما بتكتب هنا مباشرة: البوابة بتنفّذ الأمر (Offw.cs) وبتحط mirror.offw = رقم الأمر جوه المعاملة ⇒ aa_mirror_ro يعدّي والتتبّع يشتغل.
--   · كله في schema mirror ⇒ المزامنة ما بتلمسوش، والنسخة اليومية بتاخده.
create schema if not exists mirror;
create sequence if not exists mirror.offw_ord;
create table if not exists mirror.offw_q (
  rid uuid primary key, ord bigint not null default nextval('mirror.offw_ord'), st text not null default 'pending' check (st in ('pending', 'stuck', 'cancelled', 'done')),
  fn text not null, args jsonb not null, usr text not null, claims jsonb not null, at timestamptz not null default clock_timestamp(),
  res jsonb, title text, err text, base jsonb not null default '[]', made jsonb not null default '[]', cloud jsonb, ended_at timestamptz);
-- cloud = رد السحابة {res, made, upd, at} (اترفعت) · up = حالة آخر محاولة رفع {st: sending|conflict|failed|review, ...}
alter table mirror.offw_q add column if not exists up jsonb;
create index if not exists offw_q_st on mirror.offw_q (st, ord);
-- صورة كل صف قبل وبعد. الجداول غير المتزامنة (الصادر، القياس) بتتتبّع برضه علشان الرجوع يبقى كامل
create table if not exists mirror.offw_chg (id bigserial primary key, rid uuid not null, t text not null, k text not null, op "char" not null, b jsonb, a jsonb);
create index if not exists offw_chg_rid on mirror.offw_chg (rid, id);
create index if not exists offw_chg_tk on mirror.offw_chg (t, k, id);
revoke all on all tables in schema mirror from public, anon, authenticated;

-- نفس مفتاح bak.one / DeltaSync: concat_ws('|', coalesce(pk::text, '')) — ومن غير مفتاح أساسي: md5 الصف
create or replace function mirror._offw_cap() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $f$
declare r uuid := nullif(current_setting('mirror.offw', true), '')::uuid; pk text[]; b jsonb; a jsonb; kb text; ka text; begin
  if r is null then return null; end if;
  if tg_op <> 'INSERT' then b := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then a := to_jsonb(new); end if;
  if b = a then return null; end if;
  if tg_nargs = 0 then kb := md5(b::text); ka := md5(a::text);
  else pk := tg_argv; kb := case when b is not null then (select string_agg(coalesce(b ->> c, ''), '|' order by o) from unnest(pk) with ordinality u(c, o)) end;
    ka := case when a is not null then (select string_agg(coalesce(a ->> c, ''), '|' order by o) from unnest(pk) with ordinality u(c, o)) end; end if;
  if kb is not null and ka is not null and kb <> ka then   -- المفتاح نفسه اتغيّر ⇒ حذف + إضافة
    insert into mirror.offw_chg (rid, t, k, op, b) values (r, tg_table_name, kb, 'D', b); b := null; end if;
  insert into mirror.offw_chg (rid, t, k, op, b, a) values (r, tg_table_name, coalesce(ka, kb), case when b is null then 'I' when a is null then 'D' else 'U' end, b, a);
  return null; end $f$;
-- أول كتابة في الأمر بتاخد القفل المشترك مع المزامنة (0x6F666677 = 'offw') ⇒ القراءات ما بتستناش، والأوامر بتترتّب بترتيب التثبيت
create or replace function mirror._offw_lock() returns trigger language plpgsql security definer set search_path = pg_catalog as $f$ begin
  if coalesce(current_setting('mirror.offw', true), '') <> '' then
    if tg_op = 'TRUNCATE' then raise exception 'عملية تفريغ جدول غير متاحة أوفلاين' using errcode = '0A000'; end if;
    perform pg_advisory_xact_lock(1868981879); end if;
  return null; end $f$;

do $$ declare r record; begin
  for r in select c.oid, c.relname, coalesce((select string_agg(quote_literal(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = c.oid and i.indisprimary), '') pk
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('app_secrets', 'data_versions') loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_offw_cap') then
      execute format('create trigger zz_offw_cap after insert or update or delete on public.%I for each row execute function mirror._offw_cap(%s)', r.relname, r.pk);
    end if;
    if not exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'aa_offw_lock') then
      execute format('create trigger aa_offw_lock before insert or update or delete or truncate on public.%I for each statement execute function mirror._offw_lock()', r.relname);
    end if;
  end loop;
end $$;

-- أرقام الجهاز في مدى بعيد عن السحابة: من غيره أول إضافة كانت بتاخد رقم موجود (المزامنة ما بتحرّكش العدّادات)، والرقم المؤقت كان هيشبه رقم حقيقي.
--   2,000,000,000+ (جوه مدى int) · أرقام القيود 9,000,000+ (JE-9000001). p_skip = قفزة بعد استرجاع نسخة
create or replace function mirror.offw_seq(p_skip bigint default 0) returns int language plpgsql set search_path = pg_catalog as $f$
declare r record; b bigint; n int := 0; begin
  for r in select s.sequencename q, coalesce(s.last_value, 0) v, s.max_value m from pg_sequences s where s.schemaname = 'public' loop
    b := case when r.q = 'gl_entry_seq' then 9000000 else 2000000000 end; b := greatest(b, r.v) + case when r.v >= b then p_skip else 0 end;
    if r.m > b and b > r.v then perform setval(format('public.%I', r.q)::regclass, b, true); n := n + 1; end if;
  end loop; return n; end $f$;
select mirror.offw_seq();
