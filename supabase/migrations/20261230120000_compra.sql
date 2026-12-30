-- =========================================================
-- ATENEU & CIA. — Compra: reserva, confirmação e devolução
-- =========================================================
-- O estoque baixa quando o pedido é criado (reserva) e volta uma única vez se ele não for pago.
-- As funções daqui são chamadas pelas funções do servidor (supabase/functions), menos get_order.

alter table public.orders
  add column code_hash bytea not null unique, -- o código que abre a página do pedido não é guardado, só o hash dele
  add column expires_at timestamptz not null, -- até quando dá para pagar
  add column stripe_session text unique,
  add column checked_at timestamptz; -- última vez que a rotina de pedidos vencidos olhou este
create index on public.orders (expires_at) where status = 'pendente';

/* ---------------- Peças internas ---------------- */
create schema private;

create function private.hash_code(p_code text) returns bytea
language sql immutable set search_path = '' as $$ select sha256(convert_to(p_code, 'UTF8')) $$;

-- tira do estoque (-1) ou devolve (+1) tudo o que está no pedido, com o registro no histórico
create function private.move_stock(p_order uuid, p_sign integer, p_reason text) returns void
language plpgsql set search_path = '' as $$
begin
  -- sempre na mesma ordem: dois pedidos com os mesmos livros esperam um pelo outro em vez de travar
  perform from public.editions e join public.order_items i using (book_id, kind)
    where i.order_id = p_order order by e.book_id, e.kind for update of e;
  with moved as (
    update public.editions e set stock = e.stock + p_sign * i.quantity
    from public.order_items i
    where i.order_id = p_order and i.book_id = e.book_id and i.kind = e.kind
    returning e.book_id, e.kind, e.stock - p_sign * i.quantity as stock_before, e.stock as stock_after
  )
  insert into public.stock_moves (book_id, kind, reason, stock_before, stock_after, order_id)
  select book_id, kind, p_reason, stock_before, stock_after, p_order from moved;
end $$;

create function private.order_json(o public.orders) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'number', upper(left(o.id::text, 8)), 'status', o.status, 'delivery', o.delivery,
    'shipping_cents', o.shipping_cents, 'total_cents', o.total_cents,
    'created_at', o.created_at, 'expires_at', o.expires_at,
    'items', (select jsonb_agg(jsonb_build_object('title', i.title, 'kind', i.kind, 'price_cents', i.price_cents, 'quantity', i.quantity) order by i.book_id, i.kind)
              from public.order_items i where i.order_id = o.id)
  )
$$;

/* ---------------- Criar o pedido ---------------- */
-- p_items: [{ "book": "dom-casmurro", "ed": "brochura", "qty": 1 }]. Preço, frete e total saem sempre do banco.
-- Se faltar uma unidade de qualquer item, nada é reservado, e a resposta diz quanto há de cada um: { "missing": [...] }.
create function public.create_order(p_code text, p_items jsonb, p_delivery text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  item record;
  v_stock integer;
  v_missing jsonb := '[]';
  v_subtotal integer;
begin
  if p_code !~ '^[0-9a-f]{32}$' or p_delivery not in ('entrega', 'retirada')
    or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30
    or (p_code is null or p_items is null or p_delivery is null) then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;

  -- o mesmo código é sempre o mesmo pedido: repetir a chamada (clique duplo, internet ruim) não reserva de novo
  perform pg_advisory_xact_lock(hashtextextended(p_code, 0));
  select * into o from public.orders where code_hash = private.hash_code(p_code);

  if not found then
    for item in
      select i.book, i.ed, sum(i.qty) as qty, min(i.qty) as lowest
      from jsonb_to_recordset(p_items) as i(book text, ed text, qty integer)
      group by i.book, i.ed order by i.book, i.ed
    loop
      if item.lowest is null or item.lowest < 1 then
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
    insert into public.orders (code_hash, delivery, shipping_cents, total_cents, expires_at)
      select private.hash_code(p_code), p_delivery, f.shipping, v_subtotal + f.shipping, date_trunc('second', now()) + interval '31 minutes'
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

create function public.set_order_session(p_order uuid, p_session text) returns void
language sql security definer set search_path = '' as $$
  update public.orders set stripe_session = p_session where id = p_order and stripe_session is null
$$;

/* ---------------- Encerrar o pedido ---------------- */
-- p_outcome: 'pago' ou 'cancelado'. p_event: o aviso do Stripe, se foi um aviso que trouxe a notícia.
-- O registro do aviso, a situação do pedido e o estoque mudam juntos ou não mudam.
create function public.settle_order(p_order uuid, p_outcome text, p_total integer default null, p_event text default null, p_type text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_status text;
begin
  if p_outcome is null or p_outcome not in ('pago', 'cancelado') then
    raise exception 'resultado inválido' using errcode = '22023';
  end if;
  if p_event is not null then
    insert into public.stripe_events (id, type) values (p_event, p_type) on conflict do nothing;
    if not found then return 'repetido'; end if;
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found then return 'desconhecido'; end if;

  v_status := case
    when o.status = 'pendente' and p_outcome = 'cancelado' then 'cancelado'
    when o.status = 'pendente' and p_total = o.total_cents then 'pago'
    -- valor diferente do pedido, ou pagamento depois de cancelado: alguém da loja precisa olhar
    when o.status in ('pendente', 'cancelado') and p_outcome = 'pago' then 'revisar'
    else o.status
  end;
  if v_status <> o.status then
    update public.orders set status = v_status where id = o.id;
    if v_status = 'cancelado' then perform private.move_stock(o.id, 1, 'devolucao'); end if;
  end if;
  return v_status;
end $$;

/* ---------------- Consultas ---------------- */
-- quem tem o código vê o pedido: sem ele, não há como descobrir nem listar pedidos
create function public.get_order(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.order_json(o) from public.orders o where o.code_hash = private.hash_code(p_code)
$$;

create function public.get_order_session(p_code text) returns table (id uuid, status text, session text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.status, o.stripe_session from public.orders o where o.code_hash = private.hash_code(p_code)
$$;

-- pedidos que já deviam ter sido pagos ou encerrados. Cada um é entregue no máximo uma vez a cada 4 minutos:
-- chamar a rotina muitas vezes não multiplica o trabalho.
create function public.claim_overdue_orders() returns table (id uuid, session text, final boolean)
language sql security definer set search_path = '' as $$
  update public.orders o set checked_at = now()
  where o.id in (
    select p.id from public.orders p
    where p.status = 'pendente' and p.expires_at < now() - interval '4 minutes'
      and (p.checked_at is null or p.checked_at < now() - interval '4 minutes')
    order by p.expires_at limit 20 for update skip locked
  )
  -- final: o Pix vale 15 minutos, então depois de 20 nem um Pix iniciado no último instante ainda pode ser pago
  returning o.id, o.stripe_session, o.expires_at < now() - interval '20 minutes'
$$;

/* ---------------- Permissões ---------------- */
grant execute on function public.get_order(text) to anon;
grant execute on function
  public.create_order(text, jsonb, text), public.set_order_session(uuid, text),
  public.settle_order(uuid, text, integer, text, text), public.get_order_session(text), public.claim_overdue_orders()
  to service_role;
