-- =========================================================
-- ATENEU & CIA. — Rotinas do banco
-- =========================================================
-- Só para o projeto na internet: colar no SQL Editor depois de publicar as funções.
-- 1. A cada cinco minutos, o banco chama a função expire-orders, que pergunta ao Stripe o que houve com os
-- pedidos vencidos e devolve os livros ao estoque.
-- 2. A cada hora, a demonstração volta ao início (private.reset_demo).
-- 3. Uma vez por dia, o registro destas rotinas é limpo.
-- Pode ser colado de novo: os agendamentos são substituídos.
-- Se o projeto do Supabase mudar, troque o endereço.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('pedidos-vencidos', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://oulvkqtveiovteinnueo.supabase.co/functions/v1/expire-orders',
    timeout_milliseconds := 30000
  )
$$);

select cron.schedule('volta-ao-inicio', '0 * * * *', 'select private.reset_demo()');

select cron.schedule('limpa-registro', '30 6 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '3 days' $$);

-- Para conferir: select jobname, status, start_time from cron.job_run_details join cron.job using (jobid) order by start_time desc limit 5;
-- Para desligar:  select cron.unschedule('pedidos-vencidos');
