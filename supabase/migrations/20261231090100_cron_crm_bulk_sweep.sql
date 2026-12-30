-- Varredura geral automática: a cada 30 minutos, procura contatos com IA
-- ligada cuja última mensagem é do cliente (sem resposta nossa ainda) e
-- manda a Sofia responder E ENVIAR sozinha, sem aprovação. Rodar de forma
-- recorrente também cobre o caso de o cliente responder de novo depois de
-- uma varredura anterior: a próxima execução já pega essa conversa de
-- volta, naturalmente, sem precisar de uma checagem separada.
SELECT cron.unschedule('crm-bulk-sweep')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-bulk-sweep');

SELECT cron.schedule(
  'crm-bulk-sweep',
  '*/30 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://doaaarwdaayioxjnedpj.supabase.co/functions/v1/crm-bulk-sweep',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  $$
);
