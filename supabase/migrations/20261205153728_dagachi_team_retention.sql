create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.dagachi_retention_queue (
  team_id text primary key,
  queued_at timestamptz not null default now()
);
alter table public.dagachi_retention_queue enable row level security;
revoke all on public.dagachi_retention_queue from public, anon, authenticated;
grant select, insert, delete on public.dagachi_retention_queue to service_role;
grant delete on public.dagachi_teams to service_role;

create function public.dagachi_team_expires_at(p_team jsonb)
returns timestamptz
language sql stable security invoker set search_path = ''
as $$
  select case when p_team->>'finalizedAt' is not null then
    greatest((p_team->>'finalizedAt')::timestamptz, (p_team#>>'{evaluationSchedule,releaseAt}')::timestamptz)
      + interval '2160 hours'
  end;
$$;
revoke all on function public.dagachi_team_expires_at(jsonb) from public, anon, authenticated;
grant execute on function public.dagachi_team_expires_at(jsonb) to service_role;

create function public.dagachi_expire_team_records()
returns integer
language sql security invoker set search_path = ''
as $$
  with due as (
    select id from public.dagachi_teams
    where public.dagachi_team_expires_at(data) <= statement_timestamp()
    order by id
    limit 10
    for update skip locked
  ), removed as (
    delete from public.dagachi_teams t using due
    where t.id = due.id
    returning t.id
  ), queued as (
    insert into public.dagachi_retention_queue(team_id)
    select id from removed
    on conflict (team_id) do nothing
  )
  select count(*)::integer from removed;
$$;
revoke all on function public.dagachi_expire_team_records() from public, anon, authenticated;
grant execute on function public.dagachi_expire_team_records() to service_role;
