begin;

alter table public.dagachi_inquiries
  add column notification_status text
    check (notification_status in ('pending', 'sent', 'failed', 'not_configured')),
  add column notification_attempts smallint,
  add column notification_updated_at timestamptz;

alter table public.dagachi_inquiries
  alter column notification_status set default 'pending',
  alter column notification_attempts set default 0,
  alter column notification_updated_at set default now();

grant update (notification_status, notification_attempts, notification_updated_at)
  on public.dagachi_inquiries to service_role;

commit;
