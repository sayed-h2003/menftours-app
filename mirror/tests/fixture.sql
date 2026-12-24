-- Local Mirror — smoke-test fixture (synthetic, local only): the local JWT secret for app_login + one test user.
--   psql -v jwt_secret='…' -v test_user=mirror_test -v test_pw=mirror123 -d smp_local -f fixture.sql
-- app_login signs its session token with app_secrets.jwt_secret ⇒ must equal PostgREST's jwt-secret (LocalSecrets.JwtSecret). Never a cloud value.
insert into app_config (key, value) values ('perm_maps', '{}'::jsonb) on conflict (key) do nothing;   -- app_login يرفض من غيره (fallback)
insert into app_secrets (k, v) values ('jwt_secret', :'jwt_secret') on conflict (k) do update set v = excluded.v;
insert into app_users (username, full_name, password_hash, role, permissions, active, must_change_pwd)
  values (:'test_user', 'مستخدم تجريبي (نسخة محلية)', encode(extensions.digest(:'test_pw', 'sha256'), 'hex'), 'admin', '["admin"]'::jsonb, true, false)
  on conflict (username) do update set password_hash = excluded.password_hash, active = true, must_change_pwd = false;
select 'fixture ok' r, (select count(*) from app_users) users;
