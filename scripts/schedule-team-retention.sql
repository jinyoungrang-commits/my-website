do $retention$
begin
  if not exists (select 1 from vault.secrets where name = 'dagachi_retention_token') then
    raise exception 'Set the Dagachi retention token in Vault first';
  end if;
end
$retention$;

select cron.schedule(
  'dagachi-team-retention',
  '20 19 * * *',
  $job$
    select net.http_post(
      url := 'https://vjchpaepbxwbzhygddna.supabase.co/functions/v1/dagachi-retention',
      headers := jsonb_build_object('x-dagachi-retention-token', deleted_token.decrypted_secret),
      timeout_milliseconds := 30000
    )
    from vault.decrypted_secrets as deleted_token
    where deleted_token.name = 'dagachi_retention_token';
  $job$
);
