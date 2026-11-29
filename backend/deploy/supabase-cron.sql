-- First add these two secrets in Supabase Vault:
--   cloudpool_vercel_base_url: your Vercel deployment base URL
--   cloudpool_finalizer_secret: the same CRON_SECRET configured in Vercel

select cron.schedule(
  'cloudpool-pool-finalizer',
  '* * * * *',
  $$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'cloudpool_vercel_base_url'
    ) || '/api/cron/finalize-pools',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'cloudpool_finalizer_secret'
      )
    ),
    body := '{}'::jsonb
  ) as request_id;
  $$
);
