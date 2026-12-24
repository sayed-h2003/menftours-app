-- Local Mirror shim for pg_cron 1.6.4: same table/function shapes the migrations use, no scheduler.
\echo Use "CREATE EXTENSION pg_cron" to load this file. \quit
create table cron.job (
  jobid bigserial primary key, schedule text not null, command text not null,
  nodename text not null default 'localhost', nodeport int not null default coalesce(inet_server_port(), 5432),
  database text not null default current_database(), username text not null default current_user,
  active boolean not null default true, jobname text unique);
create table cron.job_run_details (
  jobid bigint, runid bigserial primary key, job_pid int, database text, username text, command text,
  status text, return_message text, start_time timestamptz, end_time timestamptz);
create function cron.schedule(schedule text, command text) returns bigint language sql as
$$ insert into cron.job (schedule, command) values ($1, $2) returning jobid $$;
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
$$ insert into cron.job (jobname, schedule, command) values ($1, $2, $3)
   on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = true
   returning jobid $$;
create function cron.schedule_in_database(job_name text, schedule text, command text, database text, username text default null, active boolean default true) returns bigint language sql as
$$ insert into cron.job (jobname, schedule, command, database, username, active) values ($1, $2, $3, $4, coalesce($5, current_user), $6)
   on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = excluded.active
   returning jobid $$;
create function cron.unschedule(job_id bigint) returns boolean language sql as
$$ with d as (delete from cron.job where jobid = $1 returning 1) select exists (select 1 from d) $$;
create function cron.unschedule(job_name text) returns boolean language plpgsql as
$$ declare n int; begin delete from cron.job where jobname = $1; get diagnostics n = row_count;
   if n = 0 then raise exception 'could not find valid entry for job ''%''', $1; end if; return true; end $$;
create function cron.alter_job(job_id bigint, schedule text default null, command text default null, database text default null, username text default null, active boolean default null) returns void language sql as
$$ update cron.job set schedule = coalesce($2, schedule), command = coalesce($3, command), database = coalesce($4, database),
   username = coalesce($5, username), active = coalesce($6, active) where jobid = $1 $$;
grant usage on schema cron to public;
grant select on cron.job, cron.job_run_details to public;
