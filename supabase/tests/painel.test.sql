-- O que o painel pode ver e mudar. Uso: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

create function pg_temp.enter(p_claims text) returns text language sql as $$ select set_config('request.jwt.claims', p_claims, true) $$;
create function pg_temp.stock(p_kind text) returns integer language sql as $$ select stock from public.editions where book_id = 'o-idiota' and kind = p_kind $$;
create function pg_temp.price(p_kind text) returns integer language sql as $$ select price_cents from public.editions where book_id = 'o-idiota' and kind = p_kind $$;
create function pg_temp.id(p_code text) returns uuid language sql as $$ select id from public.orders where code_hash = private.hash_code(repeat(p_code, 32)) $$;
create function pg_temp.status(p_code text) returns text language sql as $$ select status from public.orders where id = pg_temp.id(p_code) $$;

delete from public.stock_moves; delete from public.orders;
update public.editions set stock = 10, price_cents = 7000 where book_id = 'o-idiota';
do $$ begin
  perform public.create_order(repeat('a', 32), '[{"book":"o-idiota","ed":"brochura","qty":2}]', 'entrega', gen_random_uuid());
  perform public.create_order(repeat('b', 32), '[{"book":"o-idiota","ed":"capa-dura","qty":1}]', 'retirada', gen_random_uuid());
  perform public.create_order(repeat('c', 32), '[{"book":"o-idiota","ed":"brochura","qty":1}]', 'retirada', gen_random_uuid());
  perform public.settle_order(pg_temp.id('a'), 'pago', 14000 + 1990);
  perform public.settle_order(pg_temp.id('b'), 'pago', 7000);
end $$;

/* ---------------- Quem entra ---------------- */
select throws_ok(q, '42501', 'sem acesso ao painel', 'sem entrada: ' || q) from unnest(array[
  'select public.panel_orders()', $$ select public.panel_move_order(null, 'pago', 'separado') $$,
  $$ select public.panel_edit_edition('o-idiota', 'brochura', 1) $$, $$ select public.panel_edition_history('o-idiota', 'brochura') $$]) q;
select pg_temp.enter('{"sub":"00000000-0000-0000-0000-0000000000aa","is_anonymous":false}');
select throws_ok('select public.panel_orders()', '42501', null, 'entrada com senha não vale na demonstração');
select pg_temp.enter('{"sub":"00000000-0000-0000-0000-0000000000aa"}');
select throws_ok('select public.panel_orders()', '42501', null, 'nem uma entrada sem dizer o tipo');
select pg_temp.enter('{"is_anonymous":true}');
select throws_ok('select public.panel_orders()', '42501', null, 'nem uma sem dono');
select pg_temp.enter('{"sub":"00000000-0000-0000-0000-0000000000aa","is_anonymous":true}');
select lives_ok('select public.panel_orders()', 'a entrada anônima vale');

/* ---------------- Lista e resumo ---------------- */
select is(jsonb_array_length(public.panel_orders() -> 'orders'), 3, 'lista os três pedidos');
select is(public.panel_orders() -> 'sales_today', '{"count": 2, "total_cents": 22990}', 'vendas de hoje: só os pagos');
select is(public.panel_orders() -> 'to_prepare', '2', 'dois a separar');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.panel_orders() -> 'orders' -> 0) k),
  'created_at,delivery,expires_at,id,items,number,shipping_cents,status,total_cents', 'nada além disso: sem o hash do código nem a sessão do Stripe');
update public.orders set created_at = date_trunc('day', now(), 'America/Sao_Paulo') - interval '1 second' where id = pg_temp.id('b');
select is(public.panel_orders() #> '{sales_today,count}', '1', 'venda de ontem não entra no dia');

/* ---------------- Situação do pedido ---------------- */
select is(public.panel_move_order(pg_temp.id('a'), 'pago', 'separado'), 'separado', 'pago → separado');
select is(public.panel_move_order(pg_temp.id('a'), 'pago', 'separado'), 'separado', 'clique repetido não muda nada');
select is(public.panel_move_order(pg_temp.id('a'), 'separado', 'enviado'), 'enviado', 'separado → enviado');
select is(public.panel_move_order(pg_temp.id('a'), 'separado', 'pago'), 'enviado', 'quem via a situação antiga não desfaz o que outra pessoa fez');
select is(public.panel_move_order(pg_temp.id('a'), 'enviado', 'separado'), 'separado', 'dá para voltar um passo');
select is(public.panel_move_order(pg_temp.id('c'), 'pago', 'separado'), 'pendente', 'pedido não pago não é separado');
select throws_ok(format('select public.panel_move_order(pg_temp.id(%L), %L, %L)', 'c', f, t), '22023', null, coalesce(f, 'nulo') || ' → ' || coalesce(t, 'nulo') || ' é recusado')
  from (values ('pendente', 'pago'), ('pago', 'enviado'), ('pago', 'cancelado'), ('cancelado', 'pago'), ('revisar', 'pago'), (null, 'pago'), ('pago', null)) x(f, t);
select is(public.panel_move_order(gen_random_uuid(), 'pago', 'separado'), null, 'pedido desconhecido');

/* ---------------- Estoque e preço ---------------- */
select is(public.panel_edit_edition('o-idiota', 'colecionador', 5, 8000), '{"ok": true, "stock": 15, "price_cents": 8000}', 'soma e troca o preço juntos');
select is(public.panel_edit_edition('o-idiota', 'colecionador', -15), '{"ok": true, "stock": 0, "price_cents": 8000}', 'tira até zerar');
select is(public.panel_edit_edition('o-idiota', 'colecionador', -1, 9000), '{"ok": false, "stock": 0, "price_cents": 8000}', 'não fica negativo, e o preço também não muda');
select is(public.panel_edit_edition('o-idiota', 'brochura', 50), '{"ok": false, "stock": 7, "price_cents": 7000}', 'nem passa de 50');
select throws_ok(format('select public.panel_edit_edition(%L, %L, %s, %s)', 'o-idiota', 'brochura', d, p), '22023', null, 'recusa ' || d || ' e ' || p)
  from (values ('51', 'null'), ('-51', 'null'), ('null', 'null'), ('0', '999'), ('0', '50001')) x(d, p);
select throws_ok($$ select public.panel_edit_edition('nao-existe', 'brochura', 1) $$, '22023', null, 'edição desconhecida');
select is(jsonb_path_query_array(public.panel_edition_history('o-idiota', 'colecionador'), '$[*].after'), '[0, 15]', 'histórico, do mais novo para o mais antigo');
select is(public.panel_edition_history('o-idiota', 'capa-dura') #>> '{0,order}', upper(left(pg_temp.id('b')::text, 8)), 'a venda aparece com o número do pedido');

select * from finish();
rollback;
