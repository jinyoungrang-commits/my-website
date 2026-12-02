create table public.dagachi_teams (
  id text primary key,
  data jsonb not null,
  revision bigint not null default 0
);
create unique index dagachi_member_code on public.dagachi_teams ((data->>'memberCode'));
create unique index dagachi_professor_code on public.dagachi_teams ((data->>'professorCode'));

create table public.dagachi_memberships (
  account_id uuid not null references auth.users(id) on delete cascade,
  team_id text not null references public.dagachi_teams(id) on delete cascade,
  member_id text,
  kind text not null check (kind in ('leader','member','professor')),
  primary key (account_id, team_id)
);
create index dagachi_membership_team on public.dagachi_memberships(team_id);

create table public.dagachi_inquiries (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.dagachi_teams enable row level security;
alter table public.dagachi_memberships enable row level security;
alter table public.dagachi_inquiries enable row level security;
revoke all on public.dagachi_teams, public.dagachi_memberships, public.dagachi_inquiries from public, anon, authenticated;
grant select, insert, update on public.dagachi_teams to service_role;
grant select, insert on public.dagachi_memberships to service_role;
grant select, insert on public.dagachi_inquiries to service_role;

create function public.dagachi_participate(
  p_account uuid, p_team jsonb, p_revision bigint, p_member text, p_kind text, p_action text
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_team_id text := p_team->>'id';
begin
  if p_action = 'create' then
    insert into public.dagachi_teams(id, data) values (v_team_id, p_team);
  elsif p_action = 'join' then
    update public.dagachi_teams set data = p_team, revision = revision + 1
      where id = v_team_id and revision = p_revision;
    if not found then return false; end if;
  elsif p_action <> 'observe' then
    raise exception 'Invalid participation action';
  end if;
  insert into public.dagachi_memberships(account_id, team_id, member_id, kind)
    values (p_account, v_team_id, p_member, p_kind);
  return true;
exception when unique_violation then
  return false;
end;
$$;
revoke all on function public.dagachi_participate(uuid,jsonb,bigint,text,text,text) from public, anon, authenticated;
grant execute on function public.dagachi_participate(uuid,jsonb,bigint,text,text,text) to service_role;
