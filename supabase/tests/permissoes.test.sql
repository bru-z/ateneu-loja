-- O que a chave pública consegue ler e mudar. Uso: npx supabase test db
-- Tudo aqui roda em uma transação desfeita no fim: os dados não mudam.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

/* ---------------- Dados iniciais ---------------- */
select is((select count(*) from public.books), 343::bigint, 'são 343 livros');
select is((select count(*) from public.editions), 1029::bigint, 'cada livro tem três edições');
select ok((select bool_or(stock = 0) and bool_or(stock between 1 and 3) from public.editions), 'há edições esgotadas e outras no fim');

/* ---------------- Regras do banco ---------------- */
select throws_ok($$ update public.editions set stock = stock - 1 where stock = 0 $$, '23514', null, 'o estoque não fica negativo');
select throws_ok($$ update public.editions set price_cents = 0 $$, '23514', null, 'o preço não chega a zero');
select throws_ok($$ insert into public.settings values (true, 0, 0) $$, '23505', null, 'só existe uma linha de frete');
select throws_ok($$ insert into public.settings values (false, 0, 0) $$, '23514', null, 'nem com outra chave');
select throws_ok($$ update public.books set genres = '{romance,inventado}' $$, '23514', null, 'gênero desconhecido é recusado');
select throws_ok($$ update public.books set genres = '{}' $$, '23514', null, 'livro sem gênero é recusado');

/* ---------------- Todas as tabelas, inclusive as que vierem depois ---------------- */
select is_empty($$ select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity $$,
  'toda tabela tem a segurança por linha ligada');
select is_empty($$
  select c.relname, r.role, p.priv from pg_class c,
    unnest(array['anon', 'authenticated', 'service_role']) r(role),
    unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(priv)
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r.role, c.oid, p.priv) $$,
  'ninguém altera tabelas direto, nem com a chave secreta');

select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
  where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE')), 'get_order', 'das funções do banco, o visitante só chama a que mostra o pedido dele');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
  where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  'panel_edit_edition, panel_edition_history, panel_move_order, panel_orders', 'quem entrou só chama as do painel');
select is((select string_agg(tablename, ', ') from pg_publication_tables where pubname = 'supabase_realtime'), 'editions', 'ao vivo, só saem as edições');
select ok(not has_schema_privilege('anon', 'private', 'usage') and not has_schema_privilege('authenticated', 'private', 'usage') and not has_schema_privilege('service_role', 'private', 'usage'),
  'as peças internas ficam fechadas para todos');

create table public.nova (id int);
create function public.nova() returns int language sql as 'select 1';
select ok(not has_table_privilege('anon', 'public.nova', 'select'), 'tabela nova nasce fechada');
select ok(not has_function_privilege('anon', 'public.nova()', 'execute'), 'função nova nasce fechada para visitantes');
select ok(not has_function_privilege('authenticated', 'public.nova()', 'execute'), 'e para quem entrou');
select ok(not has_function_privilege('service_role', 'public.nova()', 'execute'), 'e para a chave secreta');

/* ---------------- Como visitante (chave pública) ---------------- */
update public.books set active = false where id = 'dom-casmurro';
update public.editions set active = false where book_id = 'o-idiota' and kind = 'colecionador';
insert into public.orders (id, delivery, shipping_cents, total_cents, code_hash, expires_at) values ('00000000-0000-0000-0000-000000000001', 'retirada', 0, 6890, '\x00', now());

set local role anon;
select is((select count(*) from public.books), 342::bigint, 'visitante não vê o livro desativado');
select is_empty($$ select from public.editions where book_id = 'dom-casmurro' $$, 'nem o preço das edições dele');
select is((select count(*) from public.editions where book_id = 'o-idiota'), 2::bigint, 'nem a edição desativada');
select is((select count(*) from public.settings), 1::bigint, 'visitante lê o frete');
select throws_ok(format('select * from public.%I', t), '42501', null, 'visitante não lê ' || t)
  from unnest(array['orders', 'order_items', 'stock_moves', 'stripe_events']) t;
select throws_ok($$ update public.editions set stock = 99 $$, '42501', null, 'visitante não muda o estoque');
select throws_ok($$ update public.books set title = 'x' $$, '42501', null, 'visitante não muda textos');
select throws_ok($$ insert into public.orders (delivery, shipping_cents, total_cents) values ('retirada', 0, 1) $$, '42501', null, 'visitante não cria pedido direto');
select throws_ok($$ delete from public.books $$, '42501', null, 'visitante não apaga livros');
reset role;

/* ---------------- Com uma entrada no Supabase, mesmo anônima (papel authenticated) ---------------- */
set local role authenticated;
select throws_ok(format('select * from public.%I', t), '42501', null, 'quem entrou não lê ' || t)
  from unnest(array['books', 'editions', 'settings', 'orders', 'order_items', 'stock_moves', 'stripe_events']) t;
select throws_ok($$ update public.editions set stock = 99 $$, '42501', null, 'quem entrou não muda o estoque');
reset role;

/* ---------------- Compra guardada ---------------- */
insert into public.order_items values ('00000000-0000-0000-0000-000000000001', 'o-idiota', 'brochura', 'O Idiota', 6890, 1);
select throws_ok($$ delete from public.editions where book_id = 'o-idiota' $$, '23503', null, 'livro vendido não é apagado');

select * from finish();
rollback;
