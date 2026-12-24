-- Local Mirror shim for pg_net 0.20.4
\echo Use "CREATE EXTENSION pg_net" to load this file. \quit
create table net.local_outq (
  id bigserial primary key, method text not null, url text, params jsonb, headers jsonb, body jsonb,
  timeout_ms int, at timestamptz not null default now(), status text not null default 'queued', note text);
create index local_outq_status on net.local_outq (status, at);
create table net.http_request_queue (id bigint primary key, method text, url text, headers jsonb, body bytea, timeout_milliseconds int);
create table net._http_response (
  id bigint, status_code int, content_type text, headers jsonb, content text, timed_out boolean, error_msg text,
  created timestamptz not null default now());
create index _http_response_created on net._http_response (created);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds int default 2000) returns bigint language sql as
$$ insert into net.local_outq (method, url, params, headers, body, timeout_ms) values ('POST', $1, $3, $4, $2, $5) returning id $$;
create function net.http_get(url text, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 2000) returns bigint language sql as
$$ insert into net.local_outq (method, url, params, headers, timeout_ms) values ('GET', $1, $2, $3, $4) returning id $$;
create function net.http_delete(url text, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 2000) returns bigint language sql as
$$ insert into net.local_outq (method, url, params, headers, timeout_ms) values ('DELETE', $1, $2, $3, $4) returning id $$;
create function net.http_collect_response(request_id bigint, async boolean default true) returns record language sql as
$$ select ('ERROR'::text, 'local mirror: request queued in net.local_outq, no response'::text, null::record) $$;
create function net.worker_restart() returns boolean language sql as $$ select true $$;
grant usage on schema net to public;
grant all on net.local_outq, net._http_response, net.http_request_queue to public;
grant usage, select on sequence net.local_outq_id_seq to public;
