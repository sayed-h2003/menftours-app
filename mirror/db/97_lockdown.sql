-- Local Mirror — قفل الصلاحيات المحلي: الافتراضي المنع. دالة أو جدول صلاحيته مش معروفة من السحابة (mirror.acl) ما يتنادوش من الواجهة.
-- بيتنادى بعد إنشاء القاعدة وكل تشغيل/مزامنة/استرجاع (DbInit.LockdownAsync) — idempotent، وبيكتب بس لو فيه فرق.
--   mirror.acl: obj = 'f:' || الدالة::regprocedure  |  't:' || اسم الجدول/العرض · priv = {"authenticated": ["EXECUTE"], "anon": […], "inv": true|false (للعروض)}
--   قبل الدخول (anon): الأربع دوال اللي الواجهة بتناديهم بالمفتاح العام فعلاً بس — نفس قائمة Gateway.PreLogin.
create schema if not exists mirror;
create table if not exists mirror.acl (obj text primary key, priv jsonb not null);
do $lock$
declare r record; want text[]; known boolean; w text; me text := current_user; pre constant text[] := array['app_login', 'app_store_info', 'app_dev_resume', 'app_dev_revoke'];
begin
  perform pg_advisory_xact_lock(hashtext('mirror.lockdown')); perform set_config('search_path', 'public, pg_temp', true);
  known := exists (select 1 from mirror.acl);
  -- أي حاجة تتعمل بعد كده تتولد مقفولة (الافتراضي في Postgres: أي دالة جديدة متاحة للكل)
  foreach w in array array[me, 'postgres'] loop
    execute format('alter default privileges for role %I revoke execute on functions from public', w);
    execute format('alter default privileges for role %I in schema public revoke all on functions from public, anon, authenticated, service_role', w);
    execute format('alter default privileges for role %I in schema public revoke all on tables from public, anon, authenticated, service_role', w);
    execute format('alter default privileges for role %I in schema public revoke all on sequences from public, anon, authenticated, service_role', w);
  end loop;
  if pg_has_role('authenticator', 'service_role', 'member') and exists (select 1 from pg_auth_members m where m.member = 'authenticator'::regrole and m.roleid = 'service_role'::regrole)
  then revoke service_role from authenticator; end if;   -- الواجهة ما بتشتغلش بيه أبداً

  -- (0.4.3) زي السحابة بالظبط: app_has/gl_can_cap بيقروا auth.jwt() بدور المستخدم — من غيرها شرط قراءة المرفقات (Files.cs) بيقع ويترفض للكل. جداول auth نفسها من غير أي صلاحية، وPostgREST بيعرض public بس
  if to_regnamespace('auth') is not null and not has_schema_privilege('authenticated', 'auth', 'usage') then grant usage on schema auth to authenticated; end if;

  for r in select p.oid::regprocedure::text sig, p.proname::text nm, a.priv,
             array(select distinct case x.grantee when 0 then 'public' else x.grantee::regrole::text end from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee <> p.proowner order by 1) have
           from pg_proc p left join mirror.acl a on a.obj = 'f:' || p.oid::regprocedure::text
           where p.pronamespace = 'public'::regnamespace and p.prokind <> 'a' and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') loop
    want := array_remove(array[
      case when r.nm = any (pre) and (not known or coalesce(r.priv -> 'anon' ? 'EXECUTE', false)) then 'anon' end,
      case when coalesce(r.priv -> 'authenticated' ? 'EXECUTE', false) or r.nm = 'mirror_loc' then 'authenticated' end], null);
    if r.have is distinct from want then
      execute format('revoke all on routine %s from public, anon, authenticated, service_role', r.sig);
      if cardinality(want) > 0 then execute format('grant execute on routine %s to %s', r.sig, array_to_string(want, ', ')); end if;
    end if;
  end loop;

  for r in select c.oid, c.relname::text nm, c.relkind k, a.priv,
             array(select distinct case x.grantee when 0 then 'public' else x.grantee::regrole::text end || ':' || x.privilege_type from aclexplode(c.relacl) x where x.grantee <> c.relowner order by 1) have,
             coalesce((select o.option_value::boolean from pg_options_to_table(c.reloptions) o where o.option_name = 'security_invoker'), false) inv
           from pg_class c left join mirror.acl a on a.obj = 't:' || c.relname
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f') and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e') loop
    -- عرض من غير ما نعرف بيشتغل بصلاحية مين ⇒ مقفول (السحابة بتبعت نص العرض من غير security_invoker، ومن غيره بيتخطى سياسات الصفوف)
    want := case when r.k = 'v' and r.priv -> 'inv' is null then '{}'
                 else array(select 'authenticated:' || v from jsonb_array_elements_text(coalesce(r.priv -> 'authenticated', '[]')) v
                             where v = any (case when r.k = 'S' then array['SELECT', 'UPDATE', 'USAGE'] else array['DELETE', 'INSERT', 'SELECT', 'UPDATE'] end) order by 1) end;
    if r.k = 'v' and r.priv -> 'inv' is not null and (r.priv ->> 'inv')::boolean is distinct from r.inv then execute format('alter view public.%I set (security_invoker = %s)', r.nm, r.priv ->> 'inv'); end if;
    if r.have is distinct from want then
      execute format('revoke all on %s public.%I from public, anon, authenticated, service_role', case when r.k = 'S' then 'sequence' else 'table' end, r.nm);
      foreach w in array want loop execute format('grant %s on %s public.%I to authenticated', split_part(w, ':', 2), case when r.k = 'S' then 'sequence' else 'table' end, r.nm); end loop;
    end if;
  end loop;
end $lock$;
