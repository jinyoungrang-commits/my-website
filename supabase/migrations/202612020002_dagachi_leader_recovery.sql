create unique index dagachi_recovery_hash on public.dagachi_teams ((data->>'recoveryHash'))
  where data->>'recoveryHash' is not null;

create function public.dagachi_recover_leader(p_account uuid, p_hash text)
returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  v_team_id text;
begin
  select t.id into v_team_id from public.dagachi_teams t
    where t.data->>'recoveryHash' = p_hash for update;
  if v_team_id is null then return null; end if;

  if exists (select 1 from public.dagachi_memberships m
      where m.team_id = v_team_id and m.account_id = p_account) then
    return null;
  end if;

  update public.dagachi_memberships set account_id = p_account
    where team_id = v_team_id and kind = 'leader';
  if not found then return null; end if;

  update public.dagachi_teams set data = data - 'recoveryHash', revision = revision + 1
    where id = v_team_id;
  return v_team_id;
exception when unique_violation then
  return null;
end;
$$;
grant update on public.dagachi_memberships to service_role;
revoke all on function public.dagachi_recover_leader(uuid,text) from public, anon, authenticated;
grant execute on function public.dagachi_recover_leader(uuid,text) to service_role;
