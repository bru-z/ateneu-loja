-- =========================================================
-- ATENEU & CIA. — Correções na reserva e no pagamento
-- =========================================================
-- 1. O link de pagamento só é entregue para um pedido em aberto, mesmo com duas chamadas ao mesmo tempo.
-- 2. A reserva que atravessa a volta ao início não devolve mais livros do que a loja tinha.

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

-- Igual à anterior, menos em dois pontos: o que está reservado sai dos pedidos, e não do histórico,
-- e a diferença que não cabe no estoque de partida fica anotada em owed.
create or replace function private.reset_demo() returns void
language plpgsql set search_path = '' as $$
begin
  -- espera as compras em andamento e segura as novas até o fim, na mesma ordem que elas usam
  perform from public.editions order by book_id, kind for update;

  delete from public.orders where visitor is null or (status <> 'pendente' and created_at < now() - interval '30 minutes');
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
  delete from public.stripe_events where received_at < now() - interval '1 day';
  delete from auth.users where is_anonymous and created_at < now() - interval '1 day';
end $$;

-- A versão anterior não anotava a diferença das reservas que já atravessaram uma volta ao início.
-- Voltar ao início agora, como a loja faz a cada hora, acerta essa conta.
select private.reset_demo();
