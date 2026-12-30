-- =========================================================
-- ATENEU & CIA. — Rotina dos pedidos vencidos
-- =========================================================
-- Só para o projeto na internet: colar no SQL Editor depois de publicar as funções.
-- A cada cinco minutos, o banco chama a função expire-orders, que pergunta ao Stripe o que houve com os
-- pedidos vencidos e devolve os livros ao estoque. Pode ser colado de novo: o agendamento é substituído.
-- Se o projeto do Supabase mudar, troque o endereço.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('pedidos-vencidos', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://oulvkqtveiovteinnueo.supabase.co/functions/v1/expire-orders',
    timeout_milliseconds := 30000
  )
$$);

-- Para conferir: select * from cron.job_run_details order by start_time desc limit 5;
-- Para desligar:  select cron.unschedule('pedidos-vencidos');
