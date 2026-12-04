begin;

create table public.dagachi_recovery_emails (
  account_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique
);

create table public.dagachi_recovery_codes (
  purpose text not null check (purpose in ('link', 'reset')),
  account_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  code_hash text not null,
  issued_at timestamptz not null default now(),
  used_at timestamptz,
  primary key (purpose, account_id)
);

alter table public.dagachi_recovery_emails enable row level security;
alter table public.dagachi_recovery_codes enable row level security;
revoke all on public.dagachi_recovery_emails, public.dagachi_recovery_codes from public, anon, authenticated;
grant select, insert, update on public.dagachi_recovery_emails, public.dagachi_recovery_codes to service_role;
grant delete on public.dagachi_recovery_codes to service_role;

create function public.dagachi_issue_recovery_code(p_purpose text, p_account uuid, p_email text, p_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(465202612);
  delete from public.dagachi_recovery_codes where issued_at < now() - interval '1 day';
  if exists (
    select 1 from public.dagachi_recovery_codes
    where issued_at > now() - interval '2 minutes'
      and purpose = p_purpose and (email = p_email or account_id = p_account)
  ) or (
    select count(*) from public.dagachi_recovery_codes where issued_at > now() - interval '1 hour'
  ) >= 25 then
    return false;
  end if;
  insert into public.dagachi_recovery_codes (purpose, account_id, email, code_hash)
  values (p_purpose, p_account, p_email, p_hash)
  on conflict (purpose, account_id) do update
  set email = excluded.email, code_hash = excluded.code_hash, issued_at = now(), used_at = null;
  return true;
end;
$$;
revoke all on function public.dagachi_issue_recovery_code(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.dagachi_issue_recovery_code(text, uuid, text, text) to service_role;

commit;
