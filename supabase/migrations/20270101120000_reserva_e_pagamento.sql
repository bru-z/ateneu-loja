-- =========================================================
-- ATENEU & CIA. — Correções na reserva e no pagamento
-- =========================================================
-- 1. O link de pagamento só é entregue para um pedido em aberto, mesmo com duas chamadas ao mesmo tempo.
-- 2. Cancelar vale também para um pedido que ainda não chegou, e um código não serve para duas sacolas.
-- 3. A reserva que atravessa a volta ao início não devolve mais livros do que a loja tinha.

/* ---------------- Link de pagamento ---------------- */
-- Guarda o pagamento aberto no Stripe e devolve a situação do pedido. O link só vale se ela for 'pendente'.
drop function public.set_order_session(uuid, text);
create function public.set_order_session(p_order uuid, p_session text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.status = 'pendente' and o.stripe_session is distinct from p_session then
    if o.stripe_session is not null then
      raise exception 'o pedido já tem outro pagamento aberto' using errcode = '55000';
    end if;
    update public.orders set stripe_session = p_session where id = o.id;
  end if;
  return o.status;
end $$;

-- Cancela o pedido que ainda não tem pagamento aberto: ninguém recebeu o link, e os livros voltam na hora.
-- Se já tem, não mexe em nada: devolve o pagamento, que precisa ser encerrado antes no Stripe.
create function public.cancel_unopened_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.status = 'pendente' and o.stripe_session is null then
    o.status := public.settle_order(o.id, 'cancelado');
  end if;
  return jsonb_build_object('status', o.status, 'session', o.stripe_session);
end $$;

grant execute on function public.set_order_session(uuid, text), public.cancel_unopened_order(uuid) to service_role;

/* ---------------- Um pedido por vez ---------------- */
-- Códigos que não valem mais, embora não haja pedido com eles: ou o cancelamento chegou antes do pedido, que a internet atrasou,
-- ou o pedido foi apagado na volta ao início. status é como terminou, e at, a última vez em que a loja disse isso a um navegador.
-- Como em orders, só o hash. A volta ao início apaga os antigos.
create table private.refused_codes (code_hash bytea primary key, status text not null default 'cancelado', at timestamptz not null default now());

-- O pedido que vai ser cancelado. Se ele ainda não chegou, o código é recusado: quando chegar, já entra cancelado.
-- Assim, depois de cancelar, a loja sabe que aquele código não reserva mais nada.
create function public.get_order_to_cancel(p_code text) returns table (id uuid, status text, session text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_code is null or p_code !~ '^[0-9a-f]{32}$' then
    raise exception 'código inválido' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_code, 0)); -- a mesma trava de create_order: um espera o outro terminar
  return query select o.id, o.status, o.stripe_session from public.orders o where o.code_hash = private.hash_code(p_code);
  if found then return; end if;
  return query update private.refused_codes r set at = now() where r.code_hash = private.hash_code(p_code) returning null::uuid, r.status, null::text;
  if found then return; end if;
  -- ninguém precisa de entrada para cancelar: o limite impede encher o banco com códigos inventados
  if (select count(*) from private.refused_codes) >= 1000 then
    raise exception 'muitos códigos recusados' using errcode = '54000';
  end if;
  insert into private.refused_codes values (private.hash_code(p_code));
  return query select null::uuid, 'cancelado', null::text;
end $$;
grant execute on function public.get_order_to_cancel(text) to service_role;

-- Igual à anterior, com mais duas respostas:
-- { "status": "cancelado" } ou outra situação, sem o resto: o código não vale mais (private.refused_codes)
-- { "other": true }: o código já é de um pedido em aberto com outra sacola ou outra entrega, feito em outra aba
create or replace function public.create_order(p_code text, p_items jsonb, p_delivery text, p_visitor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  item record;
  v_stock integer;
  v_missing jsonb := '[]';
  v_subtotal integer;
  v_limit integer := (select max_per_item from public.settings);
  v_open integer; v_mine_open integer; v_mine integer;
  v_ended text;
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
    update private.refused_codes set at = now() where code_hash = private.hash_code(p_code) returning status into v_ended;
    if found then return jsonb_build_object('status', v_ended); end if;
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
  elsif o.status = 'pendente' and (o.delivery <> p_delivery
    or (select jsonb_object_agg(i.book_id || '/' || i.kind, i.quantity) from public.order_items i where i.order_id = o.id)
      is distinct from (select jsonb_object_agg(i.book || '/' || i.ed, i.qty)
                        from (select book, ed, sum(qty) as qty from jsonb_to_recordset(p_items) as r(book text, ed text, qty integer) group by book, ed) i)) then
    return '{"other": true}';
  end if;

  return private.order_json(o) || jsonb_build_object('id', o.id, 'session', o.stripe_session);
end $$;

/* ---------------- Reserva e volta ao início ---------------- */
-- desde quando os livros do pedido estão fora do estoque. Vazio: não estão
alter table public.orders add column held_since timestamptz;

-- Unidades reservadas além do estoque de partida. Acontece quando o painel aumenta o estoque, alguém compra
-- e a loja volta ao início: o estoque para em zero, e a diferença é descontada quando essas reservas voltarem.
alter table private.start_editions
  add column owed integer not null default 0 check (owed >= 0),
  add column owed_since timestamptz; -- a volta ao início que fez a conta: só entram as reservas anteriores a ela

-- igual à anterior, com o desconto na devolução. A reserva feita depois da volta ao início devolve tudo o que tirou
create or replace function private.move_stock(p_order uuid, p_sign integer, p_reason text) returns void
language plpgsql set search_path = '' as $$
begin
  -- sempre na mesma ordem: dois pedidos com os mesmos livros esperam um pelo outro em vez de travar
  perform from public.editions e join public.order_items i using (book_id, kind)
    where i.order_id = p_order order by e.book_id, e.kind for update of e;
  with change as (
    select i.book_id, i.kind, p_sign * i.quantity as units,
           case when p_sign > 0 and o.held_since < s.owed_since then least(i.quantity, s.owed) else 0 end as owed
    from public.orders o join public.order_items i on i.order_id = o.id left join private.start_editions s using (book_id, kind)
    where o.id = p_order
  ), settled as (
    update private.start_editions s set owed = s.owed - c.owed from change c
    where c.owed > 0 and s.book_id = c.book_id and s.kind = c.kind
  ), moved as (
    update public.editions e set stock = e.stock + c.units - c.owed from change c
    where c.units <> c.owed and e.book_id = c.book_id and e.kind = c.kind
    returning e.book_id, e.kind, e.stock - c.units + c.owed as stock_before, e.stock as stock_after
  )
  insert into public.stock_moves (book_id, kind, reason, stock_before, stock_after, order_id)
  select book_id, kind, p_reason, stock_before, stock_after, p_order from moved;
  -- a hora do relógio, e não a do começo da transação: as edições já estão travadas, e a ordem com a volta ao início é exata
  update public.orders set held_since = case when p_sign < 0 then clock_timestamp() end where id = p_order;
end $$;

-- os pedidos que já existem. Vem depois da função: uma compra feita durante a atualização não fica de fora
update public.orders o set held_since = o.created_at
  where exists (select from public.stock_moves m where m.order_id = o.id and m.reason = 'reserva')
    and not exists (select from public.stock_moves m where m.order_id = o.id and m.reason = 'devolucao');

-- Igual à anterior, menos em quatro pontos: o que está reservado sai dos pedidos, e não do histórico, a diferença que não cabe
-- no estoque de partida fica anotada em owed, os pedidos ficam por uma hora em vez de meia, e o código do que saiu fica recusado.
create or replace function private.reset_demo() returns void
language plpgsql set search_path = '' as $$
begin
  -- espera as compras em andamento e segura as novas até o fim, na mesma ordem que elas usam
  perform from public.editions order by book_id, kind for update;

  -- um Pix ainda pode ser pago 51 minutos depois do pedido: com uma hora, nenhum some logo depois de pago.
  -- Outra aba ainda pode enviar o mesmo pedido: sem o código recusado, ele voltaria a reservar
  with gone as (
    delete from public.orders where visitor is null or (status <> 'pendente' and created_at < now() - interval '1 hour')
    returning code_hash, status, visitor
  )
  insert into private.refused_codes select code_hash, status from gone where visitor is not null;
  delete from public.stock_moves where order_id is null;

  -- só muda as linhas que estão diferentes: cada mudança é enviada às lojas abertas
  with goal as (
    select book_id, kind, e.stock as before, s.price_cents,
           greatest(0, s.stock - coalesce(held.quantity, 0)) as after, greatest(0, coalesce(held.quantity, 0) - s.stock) as owed
    from public.editions e join private.start_editions s using (book_id, kind)
      left join (select i.book_id, i.kind, sum(i.quantity)::integer as quantity
                 from public.order_items i join public.orders o on o.id = i.order_id
                 where o.held_since is not null group by i.book_id, i.kind) held using (book_id, kind)
  ), noted as (
    insert into public.stock_moves (book_id, kind, reason, stock_before, stock_after)
    select book_id, kind, 'reinicio', before, after from goal where before <> after
  ), owing as (
    update private.start_editions s set owed = g.owed, owed_since = clock_timestamp() from goal g
    where g.book_id = s.book_id and g.kind = s.kind and (g.owed > 0 or s.owed > 0)
  )
  update public.editions e set price_cents = g.price_cents, stock = g.after from goal g
    where g.book_id = e.book_id and g.kind = e.kind and (e.price_cents <> g.price_cents or e.stock <> g.after);

  perform private.add_sample_orders();
  delete from private.panel_changes;
  -- o navegador confere o código logo antes de enviar e desiste em 30 segundos: 10 minutos depois da última resposta, nada mais está a caminho
  delete from private.refused_codes where at < now() - interval '10 minutes';
  delete from public.stripe_events where received_at < now() - interval '1 day';
  delete from auth.users where is_anonymous and created_at < now() - interval '1 day';
end $$;

-- A versão anterior não anotava a diferença das reservas que já atravessaram uma volta ao início.
-- Voltar ao início agora, como a loja faz a cada hora, acerta essa conta.
select private.reset_demo();
