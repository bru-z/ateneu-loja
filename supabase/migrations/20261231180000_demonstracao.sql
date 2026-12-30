-- =========================================================
-- ATENEU & CIA. — Demonstração segura
-- =========================================================
-- A loja fica aberta a qualquer visitante. Aqui estão os limites de compra e de uso do painel,
-- e a rotina que, a cada hora, devolve preços, estoque e pedidos ao ponto de partida.

/* ---------------- Limites de compra ---------------- */
alter table public.settings add column max_per_item integer not null default 3 check (max_per_item > 0); -- unidades de cada edição por pedido
alter table public.orders add column visitor uuid; -- a entrada anônima de quem comprou. Vazio: pedido de exemplo

-- Igual à anterior, com o visitante e três limites. Além de { "missing": [...] }, pode responder:
-- { "busy": "visitor" }: este visitante já tem 2 pedidos sem pagar, ou fez 10 desde a última volta ao início
-- { "busy": "store" }: a loja já tem 25 pedidos sem pagar
drop function public.create_order(text, jsonb, text);
create function public.create_order(p_code text, p_items jsonb, p_delivery text, p_visitor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  item record;
  v_stock integer;
  v_missing jsonb := '[]';
  v_subtotal integer;
  v_limit integer := (select max_per_item from public.settings);
  v_open integer; v_mine_open integer; v_mine integer;
begin
  if p_code !~ '^[0-9a-f]{32}$' or p_delivery not in ('entrega', 'retirada')
    or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30
    or (p_code is null or p_items is null or p_delivery is null or p_visitor is null) then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;

  -- o mesmo código é sempre o mesmo pedido: repetir a chamada (clique duplo, internet ruim) não reserva de novo
  perform pg_advisory_xact_lock(hashtextextended(p_code, 0));
  select * into o from public.orders where code_hash = private.hash_code(p_code);

  if not found then
    -- um pedido novo por vez: sem isso, vários ao mesmo tempo passariam juntos pela contagem
    perform pg_advisory_xact_lock(hashtextextended('limite de pedidos', 0));
    select count(*) filter (where status = 'pendente'),
           count(*) filter (where status = 'pendente' and visitor = p_visitor),
           count(*) filter (where visitor = p_visitor)
      into v_open, v_mine_open, v_mine from public.orders;
    if v_mine_open >= 2 or v_mine >= 10 then return '{"busy": "visitor"}'; end if;
    if v_open >= 25 then return '{"busy": "store"}'; end if;

    for item in
      select i.book, i.ed, sum(i.qty) as qty, min(i.qty) as lowest
      from jsonb_to_recordset(p_items) as i(book text, ed text, qty integer)
      group by i.book, i.ed order by i.book, i.ed
    loop
      if item.lowest is null or item.lowest < 1 or item.qty > v_limit then
        raise exception 'quantidade inválida' using errcode = '22023';
      end if;
      select e.stock into v_stock from public.editions e join public.books b on b.id = e.book_id
        where e.book_id = item.book and e.kind = item.ed and e.active and b.active for update of e;
      if not found then v_stock := 0; end if;
      if v_stock < item.qty then
        v_missing := v_missing || jsonb_build_object('book', item.book, 'ed', item.ed, 'left', v_stock);
      end if;
    end loop;
    if v_missing <> '[]' then return jsonb_build_object('missing', v_missing); end if;

    select sum(e.price_cents * i.qty) into v_subtotal
      from jsonb_to_recordset(p_items) as i(book text, ed text, qty integer)
      join public.editions e on e.book_id = i.book and e.kind = i.ed;

    -- o Stripe pede pelo menos 30 minutos, contados quando ele recebe: um a mais cobre o caminho
    insert into public.orders (code_hash, visitor, delivery, shipping_cents, total_cents, expires_at)
      select private.hash_code(p_code), p_visitor, p_delivery, f.shipping, v_subtotal + f.shipping, date_trunc('second', now()) + interval '31 minutes'
      from (select case when p_delivery = 'entrega' and v_subtotal < s.free_shipping_cents then s.shipping_cents else 0 end as shipping
            from public.settings s) f
      returning * into o;
    insert into public.order_items (order_id, book_id, kind, title, price_cents, quantity)
      select o.id, e.book_id, e.kind, b.title, e.price_cents, sum(i.qty)
      from jsonb_to_recordset(p_items) as i(book text, ed text, qty integer)
      join public.editions e on e.book_id = i.book and e.kind = i.ed
      join public.books b on b.id = e.book_id
      group by e.book_id, e.kind, b.title, e.price_cents;
    perform private.move_stock(o.id, -1, 'reserva');
  end if;

  return private.order_json(o) || jsonb_build_object('id', o.id, 'session', o.stripe_session);
end $$;
grant execute on function public.create_order(text, jsonb, text, uuid) to service_role;

/* ---------------- Limite de mudanças no painel ---------------- */
-- Uma linha por mudança. A tabela é esvaziada a cada volta ao início.
create table private.panel_changes (visitor uuid not null, at timestamptz not null default clock_timestamp());

-- Por visitante: 15 por minuto e 60 por hora. Somando todos: 400 por hora, menos da metade das 1.029 edições.
create function private.count_change() returns void
language plpgsql set search_path = '' as $$
declare
  v_minute integer; v_hour integer; v_all integer;
begin
  perform private.check_panel_access();
  perform pg_advisory_xact_lock(hashtextextended('limite do painel', 0));
  select count(*) filter (where visitor = auth.uid() and at > now() - interval '1 minute'),
         count(*) filter (where visitor = auth.uid()), count(*)
    into v_minute, v_hour, v_all from private.panel_changes;
  -- PT429: a API responde com o código 429, "pedidos demais"
  if v_hour >= 60 or v_all >= 400 then raise exception 'limite por hora' using errcode = 'PT429'; end if;
  if v_minute >= 15 then raise exception 'limite por minuto' using errcode = 'PT429'; end if;
  insert into private.panel_changes (visitor) values (auth.uid());
end $$;

-- as duas funções que mudam algo passam a contar. O resto delas não mudou
create or replace function public.panel_move_order(p_order uuid, p_from text, p_to text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  perform private.count_change();
  if (p_from, p_to) not in (('pago', 'separado'), ('separado', 'enviado'), ('enviado', 'separado'), ('separado', 'pago'))
    or p_from is null or p_to is null then
    raise exception 'passo não permitido' using errcode = '22023';
  end if;
  update public.orders set status = p_to where id = p_order and status = p_from;
  select status into v_status from public.orders where id = p_order;
  return v_status;
end $$;

create or replace function public.panel_edit_edition(p_book text, p_kind text, p_delta integer default 0, p_price integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.editions;
  v_stock integer;
begin
  perform private.count_change();
  if p_delta is null or p_delta not between -50 and 50 or p_price not between 1000 and 50000 then
    raise exception 'fora dos limites' using errcode = '22023';
  end if;

  select * into e from public.editions where book_id = p_book and kind = p_kind and active for update;
  if not found then raise exception 'edição não encontrada' using errcode = '22023'; end if;
  v_stock := e.stock + p_delta;
  if p_delta <> 0 and v_stock not between 0 and 50 then
    -- o estoque mudou enquanto a tela estava aberta: devolve o atual para a pessoa decidir de novo
    return jsonb_build_object('ok', false, 'stock', e.stock, 'price_cents', e.price_cents);
  end if;

  if p_delta <> 0 or p_price <> e.price_cents then
    update public.editions set stock = v_stock, price_cents = coalesce(p_price, price_cents)
      where book_id = p_book and kind = p_kind returning * into e;
  end if;
  if p_delta <> 0 then
    insert into public.stock_moves (book_id, kind, reason, stock_before, stock_after)
      values (p_book, p_kind, 'ajuste', e.stock - p_delta, e.stock);
  end if;
  return jsonb_build_object('ok', true, 'stock', e.stock, 'price_cents', e.price_cents);
end $$;

/* ---------------- Volta ao início ---------------- */
-- preço e estoque de partida de cada edição
create table private.start_editions (
  book_id text not null,
  kind text not null,
  price_cents integer not null,
  stock integer not null,
  primary key (book_id, kind),
  foreign key (book_id, kind) references public.editions
);
-- em um banco que já está em uso, o estoque de partida é o atual sem as compras já feitas. Em um banco novo, quem preenche é o seed.sql
insert into private.start_editions
  select e.book_id, e.kind, e.price_cents, e.stock - coalesce((select sum(m.stock_after - m.stock_before) from public.stock_moves m where m.book_id = e.book_id and m.kind = e.kind), 0)
  from public.editions e;

alter table public.stock_moves drop constraint stock_moves_reason_check,
  add constraint stock_moves_reason_check check (reason in ('reserva', 'devolucao', 'ajuste', 'reinicio'));

-- Pedidos de exemplo, para o painel não abrir vazio. Não mexem no estoque, e ninguém tem o código deles.
create function private.add_sample_orders() returns void
language sql set search_path = '' as $$
  with sample(status, delivery, ago, items) as (values
    ('pago', 'entrega', interval '9 minutes', '{"dom-casmurro/brochura": 1}'::jsonb),
    ('pago', 'retirada', interval '26 minutes', '{"emma/brochura": 2, "jane-eyre/capa-dura": 1}'),
    ('separado', 'retirada', interval '1 hour 20 minutes', '{"o-idiota/brochura": 1}'),
    ('separado', 'entrega', interval '2 hours 5 minutes', '{"os-miseraveis/capa-dura": 1, "frankenstein/brochura": 1}'),
    ('enviado', 'entrega', interval '4 hours 40 minutes', '{"orgulho-e-preconceito/brochura": 1}')
  ), item as (
    select s.ago, e.book_id, e.kind, b.title, e.price_cents, i.value::integer as quantity
    from sample s, jsonb_each_text(s.items) i
      join private.start_editions e on e.book_id || '/' || e.kind = i.key
      join public.books b on b.id = e.book_id
  ), total as (
    select s.*, t.cents, case when s.delivery = 'entrega' and t.cents < f.free_shipping_cents then f.shipping_cents else 0 end as shipping
    from sample s join (select ago, sum(price_cents * quantity)::integer as cents from item group by ago) t using (ago), public.settings f
  ), added as (
    insert into public.orders (status, delivery, shipping_cents, total_cents, created_at, expires_at, code_hash)
    select status, delivery, shipping, cents + shipping, now() - ago, now() - ago + interval '31 minutes', sha256(convert_to(gen_random_uuid()::text, 'UTF8'))
    from total returning id, created_at
  )
  insert into public.order_items (order_id, book_id, kind, title, price_cents, quantity)
  select a.id, i.book_id, i.kind, i.title, i.price_cents, i.quantity from added a join item i on a.created_at = now() - i.ago
$$;

-- Chamada a cada hora (supabase/agendamento.sql).
-- Ficam os pedidos à espera de pagamento e os dos últimos 30 minutos, com os livros deles fora do estoque.
create function private.reset_demo() returns void
language plpgsql set search_path = '' as $$
begin
  -- espera as compras em andamento e segura as novas até o fim, na mesma ordem que elas usam
  perform from public.editions order by book_id, kind for update;

  delete from public.orders where visitor is null or (status <> 'pendente' and created_at < now() - interval '30 minutes');
  delete from public.stock_moves where order_id is null;

  -- só muda as linhas que estão diferentes: cada mudança é enviada às lojas abertas
  with goal as (
    select e.book_id, e.kind, e.stock as before, s.price_cents, greatest(0, s.stock - coalesce(held.quantity, 0)) as after
    from public.editions e join private.start_editions s using (book_id, kind)
      left join (select book_id, kind, sum(stock_before - stock_after)::integer as quantity from public.stock_moves group by book_id, kind) held using (book_id, kind)
  ), noted as (
    insert into public.stock_moves (book_id, kind, reason, stock_before, stock_after)
    select book_id, kind, 'reinicio', before, after from goal where before <> after
  )
  update public.editions e set price_cents = g.price_cents, stock = g.after from goal g
    where g.book_id = e.book_id and g.kind = e.kind and (e.price_cents <> g.price_cents or e.stock <> g.after);

  perform private.add_sample_orders();
  delete from private.panel_changes;
  delete from public.stripe_events where received_at < now() - interval '1 day';
  delete from auth.users where is_anonymous and created_at < now() - interval '1 day';
end $$;
