-- Local Mirror — قراءة فقط (المرحلة 1): أي تغيير جاي من الواجهة (PostgREST) على جدول شغل بيترفض برسالة واضحة.
-- من غيره الحفظ أوفلاين كان هيبان ناجح وبعدين يضيع مع أول مزامنة. بيتنادى بعد كل تشغيل/مزامنة/استرجاع (DbInit.EnsureLocalAsync) — idempotent.
-- ما بيمنعش: المزامنة (session_replication_role = replica) · أدوات الجهاز (مفيش request.method) · جداول السجل/الكاش/الجلسات.
create or replace function mirror._ro() returns trigger language plpgsql as $f$ begin
  if coalesce(current_setting('request.method', true), '') <> '' then raise exception 'النسخة المحلية للعرض بس — سجّل ده من البرنامج الأونلاين لما النت يرجع' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $f$;
do $$ declare t text; begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname !~ '(cache|log$|presence|login_attempts|app_devices|app_secrets|data_versions|pref|_memo$|_hot$|_seen$|outbox|^perf_|slow_ops|^csn|^app_fn_bak$)'
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'aa_mirror_ro') loop
    execute format('create trigger aa_mirror_ro before insert or update or delete on public.%I for each row execute function mirror._ro()', t);
  end loop;
end $$;
