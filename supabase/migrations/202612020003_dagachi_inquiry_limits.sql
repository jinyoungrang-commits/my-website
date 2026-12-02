alter table public.dagachi_inquiries add column account_id uuid references auth.users(id) on delete set null;

create index dagachi_inquiry_account_time on public.dagachi_inquiries(account_id, created_at);
create index dagachi_inquiry_email_time on public.dagachi_inquiries((lower(data->>'email')), created_at);

create function public.dagachi_submit_inquiry(p_id text, p_account uuid, p_data jsonb)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_email text := lower(p_data->>'email');
  v_since timestamptz;
begin
  if p_account is null or v_email is null then return false; end if;
  perform pg_advisory_xact_lock(30511, hashtext(p_account::text));
  perform pg_advisory_xact_lock(30512, hashtext(v_email));
  v_since := clock_timestamp() - interval '10 minutes';
  if (select count(*) from public.dagachi_inquiries where account_id = p_account and created_at >= v_since) >= 3
      or (select count(*) from public.dagachi_inquiries where lower(data->>'email') = v_email and created_at >= v_since) >= 3
    then return false; end if;
  insert into public.dagachi_inquiries(id, account_id, data, created_at) values (p_id, p_account, p_data, clock_timestamp());
  return true;
end;
$$;
revoke all on function public.dagachi_submit_inquiry(text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.dagachi_submit_inquiry(text,uuid,jsonb) to service_role;
