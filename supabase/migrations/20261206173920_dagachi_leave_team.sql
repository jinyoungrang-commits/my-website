grant delete on public.dagachi_memberships to service_role;

create function public.dagachi_leave_team(p_account uuid, p_team jsonb, p_revision bigint)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_team_id text := p_team->>'id';
begin
  update public.dagachi_teams
  set data = p_team, revision = revision + 1
  where id = v_team_id and revision = p_revision
    and exists (
      select 1 from public.dagachi_memberships
      where account_id = p_account and team_id = v_team_id
        and revoked_at is null and kind in ('member', 'professor')
    );
  if not found then return false; end if;

  delete from public.dagachi_memberships
  where account_id = p_account and team_id = v_team_id
    and revoked_at is null and kind in ('member', 'professor');
  if not found then raise exception 'Membership changed while leaving team'; end if;
  return true;
end;
$$;
revoke all on function public.dagachi_leave_team(uuid,jsonb,bigint) from public, anon, authenticated;
grant execute on function public.dagachi_leave_team(uuid,jsonb,bigint) to service_role;
