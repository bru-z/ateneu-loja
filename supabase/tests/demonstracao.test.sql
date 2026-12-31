-- Limites da demonstração e a volta ao início. Uso: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(86);

create function pg_temp.enter(p_n int) returns text language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-%s","is_anonymous":true}', lpad(p_n::text, 12, '0')), true) $$;
create function pg_temp.who(p_n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid $$;
create function pg_temp.code(n int) returns text language sql as $$ select lpad(n::text, 32, '0') $$;
create function pg_temp.id(n int) returns uuid language sql as $$ select id from public.orders where code_hash = private.hash_code(pg_temp.code(n)) $$;
create function pg_temp.buy(n int, p_who int, p_qty int default 1, p_kind text default 'brochura') returns jsonb language sql as $$
  select public.create_order(pg_temp.code(n), jsonb_build_array(jsonb_build_object('book', 'o-idiota', 'ed', p_kind, 'qty', p_qty)), 'retirada', pg_temp.who(p_who)) $$;
create function pg_temp.stock(p_kind text) returns integer language sql as $$ select stock from public.editions where book_id = 'o-idiota' and kind = p_kind $$;

delete from public.stock_moves; delete from public.orders; delete from private.panel_changes;
update public.editions set stock = 50, price_cents = 5000 where book_id = 'o-idiota';
update private.start_editions set stock = 50, price_cents = 5000 where book_id = 'o-idiota';

/* ---------------- Limites de compra ---------------- */
select throws_ok('select pg_temp.buy(1, 1, 4)', '22023', 'quantidade inválida', 'quatro unidades da mesma edição são recusadas');
select throws_ok($$ select public.create_order(pg_temp.code(1), '[{"book":"o-idiota","ed":"brochura","qty":2},{"book":"o-idiota","ed":"brochura","qty":2}]', 'retirada', pg_temp.who(1)) $$, '22023', null, 'mesmo em duas linhas');
select throws_ok($$ select public.create_order(pg_temp.code(1), '[{"book":"o-idiota","ed":"brochura","qty":1}]', 'retirada', null) $$, '22023', null, 'sem visitante, não há pedido');
select ok(pg_temp.buy(1, 1, 3) ? 'id', 'três unidades passam');
select ok(pg_temp.buy(2, 1) ? 'id', 'o segundo pedido em aberto também');
select is(pg_temp.buy(3, 1), '{"busy": "visitor"}', 'o terceiro não');
select is(pg_temp.stock('brochura'), 46, 'e nada é reservado');
select ok(pg_temp.buy(2, 1) ? 'id', 'repetir um pedido que já existe não esbarra no limite');
select is(public.settle_order(pg_temp.id(1), 'cancelado'), 'cancelado', 'cancelado um,');
select ok(pg_temp.buy(3, 1) ? 'id', 'abre vaga para outro');
do $$ begin
  for n in 4..10 loop
    perform public.settle_order(pg_temp.id(n - 1), 'cancelado');
    perform pg_temp.buy(n, 1);
  end loop;
  perform public.settle_order(pg_temp.id(10), 'cancelado');
end $$;
select is((select count(*) from public.orders where visitor = pg_temp.who(1)), 10::bigint, 'dez pedidos feitos pela mesma pessoa');
select is(pg_temp.buy(11, 1), '{"busy": "visitor"}', 'criar e cancelar sem parar também tem limite');
do $$ begin
  for n in 101..124 loop perform pg_temp.buy(n, n); end loop;
end $$;
select is((select count(*) from public.orders where status = 'pendente'), 25::bigint, '25 pedidos em aberto na loja');
select is(pg_temp.buy(130, 130), '{"busy": "store"}', 'o próximo espera, mesmo de outra pessoa');

/* ---------------- Limite do painel ---------------- */
select is_empty($$ select from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  and p.provolatile = 'v' and p.prosrc !~ 'private\.count_change\(\)' $$, 'toda função do painel que muda algo conta para o limite');
select pg_temp.enter(1);
select lives_ok($$ select public.panel_edit_edition('o-idiota', 'colecionador', -1) from generate_series(1, 15) $$, 'quinze mudanças em um minuto');
select throws_ok($$ select public.panel_edit_edition('o-idiota', 'colecionador', -1) $$, 'PT429', 'limite por minuto', 'a décima sexta espera');
select throws_ok($$ select public.panel_move_order(null, 'pago', 'separado') $$, 'PT429', 'limite por minuto', 'os pedidos contam junto');
select lives_ok('select public.panel_orders()', 'ver continua liberado');
select pg_temp.enter(2);
select lives_ok($$ select public.panel_edit_edition('o-idiota', 'colecionador', -1) $$, 'outra pessoa não é afetada');
insert into private.panel_changes select pg_temp.who(3), now() - interval '10 minutes' from generate_series(1, 59);
select pg_temp.enter(3);
select lives_ok($$ select public.panel_edit_edition('o-idiota', 'colecionador', -1) $$, 'sessenta mudanças em uma hora');
select throws_ok($$ select public.panel_edit_edition('o-idiota', 'colecionador', -1) $$, 'PT429', 'limite por hora', 'depois disso, só na próxima');
insert into private.panel_changes select pg_temp.who(4), now() - interval '10 minutes' from generate_series(1, 400 - (select count(*)::int from private.panel_changes));
select pg_temp.enter(5);
select throws_ok($$ select public.panel_edit_edition('o-idiota', 'colecionador', -1) $$, 'PT429', 'limite por hora', 'e há um limite para todos juntos');

/* ---------------- Volta ao início ---------------- */
delete from public.stock_moves; delete from public.orders; delete from private.panel_changes;
update public.editions e set stock = s.stock, price_cents = s.price_cents from private.start_editions s where s.book_id = e.book_id and s.kind = e.kind;
update public.editions set stock = 10, price_cents = 5000 where book_id = 'o-idiota';
update private.start_editions set stock = 10, price_cents = 5000 where book_id = 'o-idiota';
do $$ begin
  perform pg_temp.buy(201, 201, 3); -- fica: à espera de pagamento
  perform pg_temp.buy(202, 202, 2); perform public.settle_order(pg_temp.id(202), 'pago', 10000); -- fica: feito há 59 minutos
  perform pg_temp.buy(203, 203, 1); perform public.settle_order(pg_temp.id(203), 'pago', 5000); -- sai: feito há 61 minutos
  perform pg_temp.buy(204, 204, 1); perform public.settle_order(pg_temp.id(204), 'cancelado'); -- fica, mas os livros já voltaram
  perform pg_temp.buy(205, 205, 3, 'capa-dura'); -- fica: vencido, mas ainda sem resposta do Stripe
  update public.orders o set created_at = now() - make_interval(mins => m) from (values (202, 59), (203, 61), (205, 31)) v(n, m) where o.visitor = pg_temp.who(n);
  perform pg_temp.enter(6);
  perform public.panel_edit_edition('o-idiota', 'brochura', -4, 9900);
  perform public.panel_edit_edition('o-idiota', 'colecionador', 7);
  perform public.panel_edit_edition('dom-casmurro', 'brochura', 0, 1000);
  update public.editions set stock = 0 where book_id = 'o-idiota' and kind = 'capa-dura';
end $$;
select is(pg_temp.stock('brochura'), 0, 'antes: 10 − 3 − 2 − 1 − 4 na brochura');
insert into auth.users (id, is_anonymous, created_at) values (pg_temp.who(901), true, now() - interval '25 hours'), (pg_temp.who(902), true, now() - interval '23 hours'), (pg_temp.who(903), false, now() - interval '90 days');
create temp table before as select book_id, kind, xmin::text as version from public.editions where book_id not in ('o-idiota', 'dom-casmurro');
delete from private.refused_codes;
insert into private.refused_codes values ('\x01', 'cancelado', now() - interval '11 minutes'), ('\x02', 'cancelado', now() - interval '9 minutes');
select lives_ok('select private.reset_demo()', 'a loja volta ao início');
select is_empty($$ select from public.editions e join before b using (book_id, kind) where e.xmin::text <> b.version $$, 'quem já estava igual não é tocado: nada é enviado às lojas à toa');
select is(pg_temp.stock('brochura'), 5, 'brochura: 10 de partida, menos os 5 dos pedidos que ficaram');
select is(pg_temp.stock('capa-dura'), 7, 'capa dura: 10 menos 3, mesmo com o pedido vencido');
select is(pg_temp.stock('colecionador'), 10, 'o que foi somado no painel sai');
select is_empty($$ select from public.editions e join private.start_editions s using (book_id, kind) where e.price_cents <> s.price_cents $$, 'todos os preços voltam');
select results_eq($$ select visitor from public.orders where visitor is not null order by visitor $$, $$ select pg_temp.who(n) from unnest(array[201, 202, 204, 205]) n $$, 'só o pedido pago há mais tempo sai');
select is((select stock_before || '→' || stock_after from public.stock_moves where reason = 'reinicio' and book_id = 'o-idiota' and kind = 'brochura'), '0→5', 'o histórico explica a mudança');
select is((select count(*) from private.panel_changes), 0::bigint, 'o limite do painel recomeça');
select results_eq('select code_hash, status from private.refused_codes order by at', $$ values ('\x02'::bytea, 'cancelado'), (private.hash_code(pg_temp.code(203)), 'pago') $$,
  'os códigos recusados há mais de 10 minutos saem, e entra o do pedido apagado, sem os de exemplo');
select is(pg_temp.buy(203, 203), '{"status": "pago"}', 'enviado de novo, ele não reserva: já foi pago');
select is((select status from public.get_order_to_cancel(pg_temp.code(203))), 'pago', 'e cancelar diz o mesmo');
create function pg_temp.still_refused(p_ask text) returns bigint language plpgsql as $$ begin
  update private.refused_codes set at = now() - interval '11 minutes';
  execute p_ask;
  perform private.reset_demo();
  return (select count(*) from private.refused_codes where code_hash = private.hash_code(pg_temp.code(203)));
end $$;
select is(pg_temp.still_refused('select pg_temp.buy(203, 203)'), 1::bigint, 'enquanto alguma aba pergunta por ele, o código continua recusado,');
select is(pg_temp.still_refused('select public.get_order_to_cancel(pg_temp.code(203))'), 1::bigint, 'também ao cancelar');
select is(pg_temp.still_refused('select 1'), 0::bigint, 'sem perguntas, sai');
select is((select count(*) from public.orders where visitor is null), 5::bigint, 'há cinco pedidos de exemplo');
select results_eq($$ select o.total_cents from public.orders o where visitor is null and total_cents <> shipping_cents + (select sum(price_cents * quantity) from public.order_items i where i.order_id = o.id) $$, array[]::integer[], 'com os totais certos');
select is((select count(*) from public.stock_moves where order_id in (select id from public.orders where visitor is null)), 0::bigint, 'que não mexem no estoque');
select is_empty($$ select from auth.users where id = pg_temp.who(901) $$, 'entrada anônima de ontem é apagada');
select is((select count(*) from auth.users where id in (pg_temp.who(902), pg_temp.who(903))), 2::bigint, 'a de hoje e a de quem tem senha ficam');
select lives_ok('select private.reset_demo()', 'de novo');
select is((select count(*) from public.orders where visitor is null), 5::bigint, 'os exemplos não se acumulam');
select is(pg_temp.stock('brochura'), 5, 'nem o estoque muda');
select is(public.settle_order(pg_temp.id(201), 'cancelado'), 'cancelado', 'o pedido que ficou aberto ainda pode ser cancelado');
select is(pg_temp.stock('brochura'), 8, 'e devolve só o que era dele');
select is(public.settle_order(pg_temp.id(203), 'cancelado', 5000, 'evt_teste_tarde', 't'), 'desconhecido', 'um aviso sobre o pedido apagado é ignorado');

/* ---------------- Reserva maior que o estoque de partida ---------------- */
-- o painel aumenta o estoque, três pessoas reservam 3 + 3 + 2, e a loja volta ao início com 5
create function pg_temp.owed() returns integer language sql as $$ select owed from private.start_editions where book_id = 'o-idiota' and kind = 'brochura' $$;
create function pg_temp.scene(n int) returns void language plpgsql as $$ begin
  delete from public.stock_moves; delete from public.orders; delete from private.panel_changes;
  update private.start_editions set stock = 5, owed = 0 where book_id = 'o-idiota' and kind = 'brochura';
  update public.editions set stock = 9 where book_id = 'o-idiota' and kind = 'brochura';
  perform pg_temp.buy(n + 1, n + 1, 3); perform pg_temp.buy(n + 2, n + 2, 3); perform pg_temp.buy(n + 3, n + 3, 2);
  perform private.reset_demo();
end $$;
create function pg_temp.drop_all(variadic p_ns int[]) returns integer[] language plpgsql as $$
declare n int; seen int[] := '{}'; begin
  foreach n in array p_ns loop perform public.settle_order(pg_temp.id(n), 'cancelado'); seen := seen || pg_temp.stock('brochura'); end loop;
  return seen;
end $$;

select pg_temp.scene(300);
select is(pg_temp.stock('brochura'), 0, 'oito reservados, cinco de partida: nada à venda');
select is(pg_temp.owed(), 3, 'e três ficam anotados');
select is(pg_temp.drop_all(301, 302, 303), array[0, 3, 5], 'cancelar um por um termina no estoque de partida');
select is(pg_temp.owed(), 0, 'sem nada anotado');
select is((select count(*) from public.stock_moves where order_id = pg_temp.id(301) and reason = 'devolucao'), 0::bigint, 'quem não devolveu nada não aparece no histórico');
select is((select stock_before || '→' || stock_after from public.stock_moves where order_id = pg_temp.id(302) and reason = 'devolucao'), '0→3', 'quem devolveu, aparece com o que voltou');
select lives_ok('select private.reset_demo()', 'outra volta logo depois,');
select is(pg_temp.stock('brochura'), 5, 'com os pedidos cancelados ainda guardados, não muda o estoque');

select pg_temp.scene(310);
select is(pg_temp.drop_all(313, 312, 311), array[0, 2, 5], 'em outra ordem, o final é o mesmo: o segundo devolve só uma parte');

select pg_temp.scene(320);
select is(pg_temp.drop_all(323), array[0], 'um cancelado,');
select lives_ok('select private.reset_demo()', 'e a loja volta ao início de novo no meio');
select is(array[pg_temp.stock('brochura'), pg_temp.owed()], array[0, 1], 'seis reservados: falta anotar só um');
select is(pg_temp.drop_all(321, 322), array[2, 5], 'e o final continua certo');

select pg_temp.scene(330);
select pg_temp.enter(7);
select is(public.panel_edit_edition('o-idiota', 'brochura', 4) ->> 'stock', '4', 'o que o painel soma depois da volta fica à venda');
select ok(pg_temp.buy(334, 334, 2) ? 'id', 'e pode ser comprado');
select is(pg_temp.drop_all(331, 334, 332, 333), array[2, 4, 7, 9], 'no fim, os cinco de partida mais os quatro do painel');

select pg_temp.scene(340);
select is(public.settle_order(pg_temp.id(341), 'pago', 15000), 'pago', 'um dos três é pago');
select is(pg_temp.drop_all(342, 343), array[0, 2], 'os outros devolvem só o que cabe: 5 de partida menos os 3 vendidos');
select is(public.settle_order(pg_temp.id(342), 'cancelado'), 'cancelado', 'cancelar de novo');
select is(pg_temp.stock('brochura'), 2, 'não devolve outra vez');
update public.orders set created_at = now() - interval '61 minutes' where id = pg_temp.id(341);
select lives_ok('select private.reset_demo()', 'quando o pedido pago sai da demonstração,');
select is(array[pg_temp.stock('brochura'), pg_temp.owed()], array[5, 0], 'a loja volta inteira ao início');

-- a compra feita depois da volta ao início não paga a conta das antigas
select pg_temp.scene(350);
select is(public.panel_edit_edition('o-idiota', 'brochura', 2) ->> 'stock', '2', 'o painel põe mais dois à venda');
select ok(pg_temp.buy(354, 354, 2) ? 'id', 'alguém compra os dois');
select is(pg_temp.drop_all(354), array[2], 'e cancela antes dos pedidos antigos: os dois voltam');
select is(pg_temp.owed(), 3, 'e a conta das antigas não muda');
select ok(pg_temp.buy(355, 355, 1) ? 'id', 'um deles é vendido de novo');
select is(pg_temp.drop_all(351, 352, 355, 353), array[1, 4, 5, 7], 'no fim, os cinco de partida mais os dois do painel');

select pg_temp.scene(360);
select is(public.panel_edit_edition('o-idiota', 'brochura', 2) ->> 'stock', '2', 'de novo, mais dois do painel');
select ok(pg_temp.buy(364, 364, 2) ? 'id', 'comprados');
select lives_ok('select private.reset_demo()', 'e a loja volta ao início outra vez');
select is(array[pg_temp.stock('brochura'), pg_temp.owed()], array[0, 5], 'agora os quatro pedidos entram na conta: 3 + 3 + 2 + 2, para 5 de partida');
select is(pg_temp.drop_all(364, 361, 363, 362), array[0, 0, 2, 5], 'e o final é o estoque de partida');
select is((select count(*) from public.orders where held_since is not null and visitor is not null), 0::bigint, 'sem nenhum livro preso');

/* ---------------- Quem pode chamar ---------------- */
select is_empty($$ select p.proname, r from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r where p.pronamespace = 'private'::regnamespace and has_function_privilege(r, p.oid, 'EXECUTE') $$, 'ninguém de fora chama as peças internas');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_order' and p.pronargs = 3), null, 'a versão antiga de create_order não existe mais');

select * from finish();
rollback;
