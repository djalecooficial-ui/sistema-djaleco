-- Toda segunda-feira às 8h, o Gerente de Vendas manda um resumo semanal
-- (meta vs realizado, funil, projeção) pro WhatsApp do staff configurado.
SELECT cron.unschedule('sales-manager-weekly-report')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sales-manager-weekly-report');

SELECT cron.schedule(
  'sales-manager-weekly-report',
  '0 8 * * 1',
  $$
  SELECT net.http_post(
    url := 'https://doaaarwdaayioxjnedpj.supabase.co/functions/v1/sales-manager-report',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  $$
);
