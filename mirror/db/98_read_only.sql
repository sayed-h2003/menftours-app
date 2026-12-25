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
  foreach t in array array['glx_balc', 'rx_mf_c', 'gle_coal_want', 'pp_name_dict', 'hb_led', 'hb_led_meta', 'hb_snap_ovr', 'aci_ovr_state', 'hb_gl_sar', 'einv_doc_tax', 'rx_dep_ver'] loop if to_regclass('public.' || t) is not null then execute format('drop trigger if exists aa_mirror_ro on public.%I', t); end if; end loop;
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname !~ '(cache|log$|presence|login_attempts|app_devices|app_secrets|data_versions|pref|_memo$|_hot$|_seen$|outbox|^perf_|slow_ops|^csn|^app_fn_bak$|^glx_balc$|^rx_mf_c$|^gle_coal_want$|^pp_name_dict$|^hb_led$|^hb_led_meta$|^hb_snap_ovr$|^aci_ovr_state$|^hb_gl_sar$|^einv_doc_tax$|^rx_dep_ver$)'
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

-- أرقام الصفوف اللي الشاشة نفسها بتسجّلها وهي بتقرا (زي سجل تقارير الفاتورة): عدّاد الجهاز من 1 وصفوف السحابة أعلى منه ⇒ كانت بتخبط في رقم موجود (23505) والشاشة تقع. مدى لوحدها بعيد عن السحابة.
do $$ declare r record; begin
  for r in select distinct coalesce(pg_get_serial_sequence(format('public.%I', c.relname), a.attname), substring(pg_get_expr(d.adbin, d.adrelid) from 'nextval\(''([^'']+)''')) s
     from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.atttypid = 'bigint'::regtype left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'aa_mirror_ro') loop
    continue when r.s is null or to_regclass(r.s) is null;
    execute format('select setval(%L, 4000000000000) where (select last_value from %s) < 4000000000000 and (select seqmax from pg_sequence where seqrelid = %L::regclass) > 5000000000000', r.s, r.s, r.s);
  end loop;
end $$;

-- دوال قراءة بيناديها Apps Script بمفتاح الخادم (مقفولة على المستخدم في السحابة): الجهاز مفيهوش Apps Script، فالصلاحية بتتفحص هنا زي ما كان بيعمل. النداء بيتحوّل ليها في local.js
create or replace function public.mirror_loc(p_fn text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = public, pg_temp as $f$ declare j jsonb; begin
  if app_user() is null then raise exception 'غير مصرّح' using errcode = '42501'; end if;
  if p_fn in ('aud_head', 'aud_page', 'aud_verify') then
    if not app_has('audit.view') then raise exception 'هذه الشاشة متاحة فقط لمستخدم بصلاحية سجل التعديلات أو admin' using errcode = '42501'; end if;
    execute format('select %I($1)', p_fn) into j using coalesce(p -> 'p', '{}'); return j;
  elsif p_fn = 'bot_rows' then
    if not app_has('stats.view') then raise exception 'غير مصرّح' using errcode = '42501'; end if;
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''ts_str'', ts_str, ''username'', username, ''action'', action, ''record_id'', record_id) order by rn), ''[]'') from (select * from audit_log where src = ''main'' and username = ''TelegramBot'' order by rn limit 20000) z' into j; return j;
  elsif p_fn = 'ai_chat_list' then execute 'select ai_chat_list($1)' into j using app_user(); return j;   -- محادثات صاحبها بس
  elsif p_fn = 'ai_chat_get' then execute 'select ai_chat_get($1)' into j using p ->> 'p_id'; return case when j ->> 'usr' = app_user() then j end;
  end if;
  raise exception 'غير مدعوم' using errcode = '0A000';
end $f$;
revoke all on function public.mirror_loc(text, jsonb) from public; grant execute on function public.mirror_loc(text, jsonb) to authenticated;

-- JIT بيترجم الاستعلام الكبير في ثواني وهو نفسه بيخلص في مللي (تقرير الفواتير/العمرة: 6.5 ث ⇒ 0.02 ث والشاشة كانت بتقف على مهلة الـ8 ث). هنا مش في ملف الإعدادات بس علشان يوصل للأجهزة اللي اتركّبت قبل كده
do $$ begin
  if not exists (select 1 from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase where d.datname = current_database() and s.setrole = 0 and 'jit=off' = any (s.setconfig)) then
    execute format('alter database %I set jit = off', current_database()); end if;
exception when insufficient_privilege then null;   -- تحسين سرعة بس: ما يوقفش التشغيل
end $$;

-- هاشات كلمات السر ما تتخزنش على الجهاز حتى لو السحابة بعتتها (837 لسه/مقفول): كل طرق الاستقبال (بذرة، ليلي، كل دقيقة، استرجاع) بتعدّي من هنا، واللي نزل من نسخة أقدم بيتمسح.
--   app_users.password_hash مستثنى: الدخول من غير نت (app_login) بيقارن بيه.
create or replace function mirror._nohash() returns trigger language plpgsql as $f$ begin
  -- أمر كتابة أوفلاين (96_offw): كلمة سر البوابة بتتولّد عشوائي، فالتنفيذ على السحابة وقت الرفع هيطلّع كلمة تانية غير اللي اتعرضت ⇒ مرفوض من الأول (838 بيرفضه وقت الرفع كمان)
  if coalesce(current_setting('mirror.offw', true), '') <> '' and current_setting('session_replication_role') = 'origin' then raise exception 'المستخدمون وكلمات مرور البوابات تُعدَّل من البرنامج عبر الإنترنت فقط.'; end if;
  if tg_table_name = 'app_config' then
    new.value := jsonb_set(jsonb_set(new.value, '{h}', case when coalesce(new.value ->> 'h', '') = '' then '""' else '"***"' end::jsonb, false), '{hs}', '[]', false);
  elsif new.tbl = 'app_users' then new.raw := jsonb_set(new.raw, '{1}', '""', false);
  else new.raw := jsonb_set(jsonb_set(new.raw, '{2}', '""', false), '{3}', '""', false); end if;
  return new; end $f$;
do $$ declare o text := current_setting('session_replication_role'); begin
  if to_regclass('public.store_rows') is null or to_regclass('public.app_config') is null then return; end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.store_rows'::regclass and tgname = 'aa_mirror_nohash') then
    create trigger aa_mirror_nohash before insert or update on public.store_rows for each row when (new.tbl in ('hb_users', 'hb_portal', 'app_users') and jsonb_typeof(new.raw) = 'array') execute function mirror._nohash();
    alter table public.store_rows enable always trigger aa_mirror_nohash; end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.app_config'::regclass and tgname = 'aa_mirror_nohash') then
    create trigger aa_mirror_nohash before insert or update on public.app_config for each row when (new.key = 'masar_station' and jsonb_typeof(new.value) = 'object') execute function mirror._nohash();
    alter table public.app_config enable always trigger aa_mirror_nohash; end if;
  perform set_config('session_replication_role', 'replica', true);   -- مسح من غير ما يحرّك أرقام الإصدارات · الشرط بيخليه ما يكتبش لو نضيف
  update public.store_rows set raw = raw where tbl in ('hb_users', 'hb_portal') and jsonb_typeof(raw) = 'array' and (coalesce(raw ->> 2, '') <> '' or coalesce(raw ->> 3, '') <> '') or tbl = 'app_users' and jsonb_typeof(raw) = 'array' and coalesce(raw ->> 1, '') <> '';
  update public.app_config set value = value where key = 'masar_station' and jsonb_typeof(value) = 'object' and (coalesce(value ->> 'h', '') not in ('', '***') or value -> 'hs' <> '[]');
  perform set_config('session_replication_role', o, true);
end $$;
