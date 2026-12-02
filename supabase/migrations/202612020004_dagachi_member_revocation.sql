alter table public.dagachi_memberships add column revoked_at timestamptz;

create function public.dagachi_remove_member(p_account uuid, p_team jsonb, p_revision bigint, p_member text)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_team_id text := p_team->>'id';
begin
  perform 1 from public.dagachi_teams t where t.id = v_team_id and t.revision = p_revision for update;
  if not found then return false; end if;
  if not exists (select 1 from public.dagachi_memberships m where m.team_id = v_team_id
      and m.account_id = p_account and m.kind = 'leader' and m.revoked_at is null) then return false; end if;

  update public.dagachi_memberships m set revoked_at = now()
    where m.team_id = v_team_id and m.member_id = p_member
      and m.kind = 'member' and m.revoked_at is null;
  if not found then return false; end if;

  update public.dagachi_teams t set data = p_team, revision = t.revision + 1 where t.id = v_team_id;
  return true;
end;
$$;
revoke all on function public.dagachi_remove_member(uuid,jsonb,bigint,text) from public, anon, authenticated;
grant execute on function public.dagachi_remove_member(uuid,jsonb,bigint,text) to service_role;
