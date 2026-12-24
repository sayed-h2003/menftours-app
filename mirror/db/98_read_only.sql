-- Local Mirror — قراءة فقط (المرحلة 1): أي تغيير جاي من الواجهة (PostgREST) على جدول شغل بيترفض برسالة واضحة.
-- من غيره الحفظ أوفلاين كان هيبان ناجح وبعدين يضيع مع أول مزامنة. بيتنادى بعد كل تشغيل/مزامنة/استرجاع (DbInit.EnsureLocalAsync) — idempotent.
-- ما بيمنعش: أمر أوفلاين من البوابة (mirror.offw — 96_offw.sql) · المزامنة (session_replication_role = replica) · أدوات الجهاز (مفيش request.method) · جداول السجل/الكاش/الجلسات.
-- شاشات قراءة بتكتب أثر جانبي (علامة «اتقرت»، تنظيف منتهي، شكل الشاشة): الأثر بيتساب من غير خطأ والقراءة تكمّل. القايمة بالاسم — أي حاجة تانية بتترفض.
create or replace function mirror._ro() returns trigger language plpgsql as $f$ begin
  if coalesce(current_setting('request.method', true), '') <> '' and coalesce(current_setting('mirror.offw', true), '') = '' then
    if coalesce(current_setting('request.path', true), '') in ('/rpc/msg_get', '/rpc/msg_sweep', '/rpc/vat_filed_list', '/rpc/vat_job_get', '/rpc/bms_jobs', '/rpc/bm_tx_out_list', '/rpc/cs_orphan_list', '/rpc/einv_cert_seen', '/rpc/pp_name_lookup', '/rpc/app_login', '/rpc/app_save_ui_pref') then return null; end if;
    raise exception 'النسخة المحلية للعرض بس — سجّل ده من البرنامج الأونلاين لما النت يرجع' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $f$;
do $$ declare t text; begin
  -- نواتج محسوبة بتتكتب وقت القراءة نفسها (كاش الأرصدة، بصمات الفرق، دفتر الفنادق): كانت بتوقّع شاشة الحسابات وقوايم الرحلات
  foreach t in array array['glx_balc', 'rx_mf_c', 'gle_coal_want', 'pp_name_dict', 'hb_led', 'hb_led_meta', 'hb_snap_ovr', 'aci_ovr_state', 'hb_gl_sar', 'einv_doc_tax'] loop if to_regclass('public.' || t) is not null then execute format('drop trigger if exists aa_mirror_ro on public.%I', t); end if; end loop;
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname !~ '(cache|log$|presence|login_attempts|app_devices|app_secrets|data_versions|pref|_memo$|_hot$|_seen$|outbox|^perf_|slow_ops|^csn|^app_fn_bak$|^glx_balc$|^rx_mf_c$|^gle_coal_want$|^pp_name_dict$|^hb_led$|^hb_led_meta$|^hb_snap_ovr$|^aci_ovr_state$|^hb_gl_sar$|^einv_doc_tax$)'
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'aa_mirror_ro') loop
    execute format('create trigger aa_mirror_ro before insert or update or delete on public.%I for each row execute function mirror._ro()', t);
  end loop;
end $$;

-- المزامنة (replica) ما بتحرّكش عدّاد القيود gl_chg_seq، وكاش الأرصدة ودفتر الفنادق ومحرك المتصفح بيعرفوا التغيير منه ⇒ من غير ده الأرصدة كانت تفضل قديمة بعد كل تحديث.
--   ENABLE REPLICA = بيشتغل مع المزامنة/الاسترجاع/الرجوع بس (الحفظ العادي له تريجراته). +2001 = نافذة الأمان في gas_gl_delta_u ⇒ قراءة كاملة مرة واحدة وبعدها فروق.
create or replace function mirror._gl_bump() returns trigger language plpgsql security definer set search_path = public, pg_catalog as $f$ declare v bigint; begin
  if pg_trigger_depth() > 1 then return null; end if;
  v := greatest(nextval('gl_chg_seq'), coalesce((select max(chg) from gl_entries), 0), coalesce((select max(chg) from gl_lines), 0));
  perform setval('gl_chg_seq', v + 2001); update gl_chg_meta set horizon = v where id = 1; delete from glx_balc; return null;
end $f$;
do $$ declare t text; begin
  if to_regclass('public.gl_chg_seq') is null or to_regclass('public.gl_chg_meta') is null or to_regclass('public.glx_balc') is null then return; end if;
  foreach t in array array['gl_entries', 'gl_lines', 'gl_chg_meta'] loop
    execute format('drop trigger if exists zz_mirror_bump on public.%I', t);
    execute format('create trigger zz_mirror_bump after insert or update or delete on public.%I for each statement execute function mirror._gl_bump()', t);
    execute format('alter table public.%I enable replica trigger zz_mirror_bump', t);
  end loop;
end $$;
