create table public.dagachi_news_reads (
  account_id uuid not null,
  team_id text not null,
  topic text not null check (topic in ('today', 'activity', 'feedback', 'invite')),
  read_through timestamptz not null,
  primary key (account_id, team_id, topic),
  foreign key (account_id, team_id)
    references public.dagachi_memberships(account_id, team_id) on delete cascade
);
alter table public.dagachi_news_reads enable row level security;
revoke all on public.dagachi_news_reads from public, anon, authenticated;
grant select, insert, update on public.dagachi_news_reads to service_role;

create function public.dagachi_mark_news_read(p_account uuid, p_team text, p_topic text, p_through timestamptz)
returns void
language sql security invoker set search_path = ''
as $$
  insert into public.dagachi_news_reads(account_id, team_id, topic, read_through)
  values (p_account, p_team, p_topic, p_through)
  on conflict (account_id, team_id, topic)
  do update set read_through = greatest(dagachi_news_reads.read_through, excluded.read_through);
$$;
revoke all on function public.dagachi_mark_news_read(uuid,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.dagachi_mark_news_read(uuid,text,text,timestamptz) to service_role;
