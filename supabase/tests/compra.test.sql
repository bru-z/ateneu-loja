-- Reserva, confirmação e devolução do estoque. Uso: npx supabase test db
-- Tudo aqui roda em uma transação desfeita no fim: os dados não mudam.
begin;
create extension if not exists pgtap with schema extensions;
select plan(78);

delete from public.stock_moves; delete from public.orders; delete from private.refused_codes;
update public.editions set stock = 5, price_cents = 5000 where book_id = 'o-idiota' and kind = 'brochura';
update public.editions set stock = 1, price_cents = 9000 where book_id = 'o-idiota' and kind = 'capa-dura';
update public.editions set stock = 2 where book_id = 'o-idiota' and kind = 'colecionador';
create function pg_temp.stock(k text) returns int language sql as $$ select stock from public.editions where book_id = 'o-idiota' and kind = k $$;
create function pg_temp.item(k text, q int) returns jsonb language sql as $$ select jsonb_build_object('book', 'o-idiota', 'ed', k, 'qty', q) $$;
create function pg_temp.code(n int) returns text language sql as $$ select lpad(n::text, 32, '0') $$;
create function pg_temp.id(n int) returns uuid language sql as $$ select id from public.orders where code_hash = private.hash_code(pg_temp.code(n)) $$;

/* ---------------- Criar ---------------- */
select is(public.create_order(pg_temp.code(1), jsonb_build_array(pg_temp.item('brochura', 2)), 'entrega', gen_random_uuid()) ->> 'total_cents', '11990', 'entrega abaixo de R$ 200 soma o frete');
select is(pg_temp.stock('brochura'), 3, 'a reserva baixa o estoque');
select results_eq($$ select reason, stock_before, stock_after from public.stock_moves where order_id = pg_temp.id(1) $$, $$ values ('reserva', 5, 3) $$, 'e fica no histórico');
select is(public.create_order(pg_temp.code(1), jsonb_build_array(pg_temp.item('brochura', 2)), 'entrega', gen_random_uuid()) ->> 'id', pg_temp.id(1)::text, 'o mesmo código devolve o mesmo pedido');
select is(pg_temp.stock('brochura'), 3, 'sem reservar de novo');
select is(public.create_order(pg_temp.code(2), jsonb_build_array(pg_temp.item('capa-dura', 1)), 'retirada', gen_random_uuid()) ->> 'total_cents', '9000', 'retirada não tem frete');
select is(public.create_order(pg_temp.code(3), jsonb_build_array(pg_temp.item('brochura', 1), pg_temp.item('capa-dura', 1)), 'retirada', gen_random_uuid()),
  '{"missing": [{"ed": "capa-dura", "book": "o-idiota", "left": 0}]}', 'falta um item: a resposta diz qual e quanto há');
select is(pg_temp.stock('brochura'), 3, 'e nada é reservado');
select is(pg_temp.id(3), null, 'nem o pedido é criado');
select is(public.create_order(pg_temp.code(4), jsonb_build_array(pg_temp.item('colecionador', 1), pg_temp.item('colecionador', 2)), 'retirada', gen_random_uuid()) #>> '{missing,0,left}', '2', 'o mesmo item em duas linhas é somado');
update public.settings set free_shipping_cents = 5000;
select is(public.create_order(pg_temp.code(5), jsonb_build_array(pg_temp.item('brochura', 1)), 'entrega', gen_random_uuid()) ->> 'total_cents', '5000', 'a partir do valor da tabela, o frete é grátis');
select ok((select expires_at between now() + interval '30 minutes' and now() + interval '32 minutes' from public.orders where id = pg_temp.id(5)), 'o pagamento vale 31 minutos');
update public.editions set price_cents = 1 where book_id = 'o-idiota';
select is((select price_cents from public.order_items where order_id = pg_temp.id(5)), 5000, 'mudar o preço depois não muda o pedido');
update public.editions set price_cents = 5000 where book_id = 'o-idiota';

select throws_ok(format('select public.create_order(%L, %L, %L, gen_random_uuid())', c, i, d), '22023', null, m) from (values
  ('curto', jsonb_build_array(pg_temp.item('brochura', 1)), 'retirada', 'código fora do formato é recusado'),
  (null, jsonb_build_array(pg_temp.item('brochura', 1)), 'retirada', 'sem código é recusado'),
  (pg_temp.code(9), '[]', 'retirada', 'pedido vazio é recusado'),
  (pg_temp.code(9), jsonb_build_array(pg_temp.item('brochura', 0)), 'retirada', 'quantidade zero é recusada'),
  (pg_temp.code(9), jsonb_build_array(pg_temp.item('brochura', -1)), 'retirada', 'quantidade negativa é recusada'),
  (pg_temp.code(9), jsonb_build_array(pg_temp.item('brochura', 3), pg_temp.item('brochura', -2)), 'retirada', 'mesmo escondida em outra linha'),
  (pg_temp.code(9), jsonb_build_array(pg_temp.item('brochura', null)), 'retirada', 'sem quantidade é recusado'),
  (pg_temp.code(9), jsonb_build_array(pg_temp.item('brochura', 1)), 'correio', 'entrega desconhecida é recusada')
) t(c, i, d, m);
select is(public.create_order(pg_temp.code(9), '[{"book": "nao-existe", "ed": "brochura", "qty": 1}]', 'retirada', gen_random_uuid()) #>> '{missing,0,left}', '0', 'livro que não existe conta como esgotado');
update public.books set active = false where id = 'o-idiota';
select is(public.create_order(pg_temp.code(9), jsonb_build_array(pg_temp.item('brochura', 1)), 'retirada', gen_random_uuid()) #>> '{missing,0,left}', '0', 'livro desativado também');
update public.books set active = true where id = 'o-idiota';

/* ---------------- Encerrar ---------------- */
select is(public.settle_order(pg_temp.id(1), 'pago', 11990, 'evt_teste_1', 't'), 'pago', 'o aviso de pagamento confirma o pedido');
select is(public.settle_order(pg_temp.id(1), 'pago', 11990, 'evt_teste_1', 't'), 'repetido', 'o aviso repetido não faz nada');
select is(public.settle_order(pg_temp.id(1), 'cancelado', 11990, 'evt_teste_2', 't'), 'pago', 'pedido pago não é cancelado por um aviso atrasado');
select is(pg_temp.stock('brochura'), 2, 'e o estoque não volta');
select is(public.settle_order(pg_temp.id(2), 'cancelado', null, 'evt_teste_3', 't'), 'cancelado', 'pagamento vencido cancela o pedido');
select is(pg_temp.stock('capa-dura'), 1, 'e o estoque volta');
select is(public.settle_order(pg_temp.id(2), 'cancelado'), 'cancelado', 'cancelar de novo não muda nada');
select is(pg_temp.stock('capa-dura'), 1, 'o estoque volta uma única vez');
select is((select count(*) from public.stock_moves where order_id = pg_temp.id(2)), 2::bigint, 'o histórico tem a reserva e a devolução');
select is(public.settle_order(pg_temp.id(2), 'pago', 9000, 'evt_teste_4', 't'), 'revisar', 'pago depois de cancelado vai para revisão');
select is(pg_temp.stock('capa-dura'), 1, 'sem mexer no estoque');
select is(public.settle_order(pg_temp.id(5), 'pago', 1, 'evt_teste_5', 't'), 'revisar', 'valor diferente vai para revisão');
select is(public.settle_order(gen_random_uuid(), 'pago', 1, 'evt_teste_6', 't'), 'desconhecido', 'pagamento de outro lugar é ignorado');

/* ---------------- Link de pagamento ---------------- */
select lives_ok(format('select public.create_order(%L, %L, %L, gen_random_uuid())', pg_temp.code(n), jsonb_build_array(pg_temp.item('colecionador', 1)), 'retirada'), 'pedido ' || n) from generate_series(21, 22) n;
select is(public.set_order_session(pg_temp.id(21), 'cs_a'), 'pendente', 'pagamento guardado: o link pode ser entregue');
select is(public.set_order_session(pg_temp.id(21), 'cs_a'), 'pendente', 'a chamada repetida recebe a mesma resposta');
select throws_ok(format('select public.set_order_session(%L, %L)', pg_temp.id(21), 'cs_b'), '55000', null, 'um segundo pagamento para o mesmo pedido é recusado');
select is(public.cancel_unopened_order(pg_temp.id(21)), '{"status": "pendente", "session": "cs_a"}', 'com pagamento aberto, o banco não cancela sozinho: devolve o que precisa ser encerrado');
select is(pg_temp.stock('colecionador'), 0, 'e a reserva continua');
select is(public.settle_order(pg_temp.id(21), 'pago', 5000, 'evt_teste_21', 't'), 'pago', 'o pagamento confirma o pedido');
select is(public.cancel_unopened_order(pg_temp.id(21)) ->> 'status', 'pago', 'que já não pode ser cancelado');
select is(public.cancel_unopened_order(pg_temp.id(22)), '{"status": "cancelado", "session": null}', 'sem pagamento aberto, cancela na hora');
select is(pg_temp.stock('colecionador'), 1, 'e devolve os livros');
select is(public.set_order_session(pg_temp.id(22), 'cs_c'), 'cancelado', 'o pagamento que abriu tarde não vale: o pedido já foi cancelado');
select is((select stripe_session from public.orders where id = pg_temp.id(22)), null, 'nem fica guardado');
select is(public.set_order_session(gen_random_uuid(), 'cs_d'), null, 'pedido que não existe mais também não');

/* ---------------- Um pedido por vez ---------------- */
update public.editions set stock = 5 where book_id = 'o-idiota' and kind = 'brochura';
create function pg_temp.to_cancel(n int) returns text language sql as $$ select concat_ws(' ', status, session, id = pg_temp.id(n)) from public.get_order_to_cancel(pg_temp.code(n)) $$;
create function pg_temp.again(n int, p_items jsonb, p_delivery text) returns jsonb language sql as $$ select public.create_order(pg_temp.code(n), p_items, p_delivery, gen_random_uuid()) $$;
select is(pg_temp.to_cancel(31), 'cancelado', 'dá para cancelar um pedido que ainda não chegou');
select is(pg_temp.to_cancel(31), 'cancelado', 'e repetir');
select is(pg_temp.again(31, jsonb_build_array(pg_temp.item('brochura', 2)), 'retirada'), '{"status": "cancelado"}', 'quando ele chega, já está cancelado');
select is(pg_temp.id(31), null, 'não vira pedido');
select is(pg_temp.stock('brochura'), 5, 'nem reserva livros');
select is((select count(*) from private.refused_codes), 1::bigint, 'só o código recusado fica anotado');
select ok(pg_temp.again(32, jsonb_build_array(pg_temp.item('brochura', 2)), 'retirada') ? 'id', 'outro código continua valendo');
select is(pg_temp.to_cancel(32), 'pendente t', 'o pedido que já chegou é devolvido como está,');
select is((select count(*) from private.refused_codes), 1::bigint, 'sem anotar nada');
select is(pg_temp.again(32, m.items, m.delivery), '{"other": true}', m.why) from (values
  (jsonb_build_array(pg_temp.item('brochura', 1)), 'retirada', 'o mesmo código com outra quantidade é recusado'),
  (jsonb_build_array(pg_temp.item('brochura', 2), pg_temp.item('colecionador', 1)), 'retirada', 'com mais um livro também'),
  (jsonb_build_array(pg_temp.item('brochura', 2)), 'entrega', 'com outra entrega também')) m(items, delivery, why);
select is(pg_temp.again(32, jsonb_build_array(pg_temp.item('brochura', 1), pg_temp.item('brochura', 1)), 'retirada') ->> 'id', pg_temp.id(32)::text, 'a mesma sacola, escrita de outro jeito, é o mesmo pedido');
select is(pg_temp.stock('brochura'), 3, 'e nada disso reserva de novo');
select is(public.settle_order(pg_temp.id(32), 'cancelado'), 'cancelado', 'depois de cancelado,');
select is(pg_temp.again(32, jsonb_build_array(pg_temp.item('brochura', 1)), 'retirada') ->> 'status', 'cancelado', 'o código não serve para outra sacola');
select is(pg_temp.to_cancel(1), 'pago t', 'cancelar um pedido pago devolve que ele está pago');
select throws_ok(format('select public.get_order_to_cancel(%L)', c), '22023', null, 'código fora do formato é recusado') from unnest(array['abc', null]) c;
insert into private.refused_codes select sha256(n::text::bytea) from generate_series(1, 999) n;
select throws_ok(format('select public.get_order_to_cancel(%L)', pg_temp.code(33)), '54000', null, 'há um limite de códigos anotados');
select is(pg_temp.to_cancel(1), 'pago t', 'que não atrapalha os pedidos que existem');

/* ---------------- Pedidos vencidos ---------------- */
select lives_ok(format('select public.create_order(%L, %L, %L, gen_random_uuid())', pg_temp.code(6), jsonb_build_array(pg_temp.item('brochura', 1)), 'retirada'), 'mais um pedido');
select is_empty('select * from public.claim_overdue_orders()', 'pedido dentro do prazo não é incomodado');
update public.orders set expires_at = now() - interval '5 minutes' where id = pg_temp.id(6);
select results_eq('select id, final from public.claim_overdue_orders()', $$ select pg_temp.id(6), false $$, 'depois do prazo, a rotina o recebe');
select is_empty('select * from public.claim_overdue_orders()', 'mas não duas vezes seguidas');

/* ---------------- Página do pedido ---------------- */
set local role anon;
select is(public.get_order(lpad('1', 32, '0')) ->> 'status', 'pago', 'com o código, o visitante vê o pedido');
select ok(not public.get_order(lpad('1', 32, '0')) ?| array['id', 'session', 'code_hash'], 'sem os dados internos');
select is(public.get_order(lpad('8', 32, '0')), null, 'com outro código, não vê nada');
reset role;

select * from finish();
rollback;
