-- =========================================================
-- ATENEU & CIA. — Painel da loja
-- =========================================================
-- O painel não lê nem altera tabelas: só chama as quatro funções daqui.
-- Quem entra nele é um visitante com entrada anônima do Supabase, que tem o papel authenticated.

/* ---------------- Quem pode usar ---------------- */
-- Para o Supabase, a entrada anônima e a com senha têm o mesmo papel. Este painel é só de demonstração:
-- aceita apenas a anônima. Em uma loja de verdade, é aqui que se confere se a pessoa é da equipe.
create function private.check_panel_access() returns void
language plpgsql stable set search_path = '' as $$
begin
  if (select auth.uid()) is null or (select auth.jwt() ->> 'is_anonymous') is distinct from 'true' then
    raise exception 'sem acesso ao painel' using errcode = '42501';
  end if;
end $$;

/* ---------------- Pedidos ---------------- */
-- Não devolve o código do pedido nem o pagamento do Stripe.
create function public.panel_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_panel_access();
  return jsonb_build_object(
    'orders', (
      select coalesce(jsonb_agg(private.order_json(o) || jsonb_build_object('id', o.id) order by o.created_at desc), '[]')
      from (select * from public.orders order by created_at desc limit 100) o
    ),
    -- do dia no horário de São Paulo
    'sales_today', (
      select jsonb_build_object('count', count(*), 'total_cents', coalesce(sum(total_cents), 0))
      from public.orders
      where status in ('pago', 'separado', 'enviado')
        and created_at >= date_trunc('day', now(), 'America/Sao_Paulo')
    ),
    'to_prepare', (select count(*) from public.orders where status = 'pago')
  );
end $$;

-- Só um passo por vez, para a frente ou para trás: pago ↔ separado ↔ enviado.
-- p_from é a situação que a pessoa estava vendo. Se outra pessoa já mudou o pedido, nada acontece.
-- Devolve a situação em que o pedido ficou.
create function public.panel_move_order(p_order uuid, p_from text, p_to text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  perform private.check_panel_access();
  if (p_from, p_to) not in (('pago', 'separado'), ('separado', 'enviado'), ('enviado', 'separado'), ('separado', 'pago'))
    or p_from is null or p_to is null then
    raise exception 'passo não permitido' using errcode = '22023';
  end if;
  update public.orders set status = p_to where id = p_order and status = p_from;
  select status into v_status from public.orders where id = p_order;
  return v_status;
end $$;

/* ---------------- Estoque e preço ---------------- */
-- p_delta: quantos entraram (positivo) ou saíram (negativo). O estoque muda por soma, e não por valor final:
-- assim, uma venda feita enquanto a tela estava aberta não é apagada. p_price: o preço novo, ou nulo para não mexer.
create function public.panel_edit_edition(p_book text, p_kind text, p_delta integer default 0, p_price integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.editions;
  v_stock integer;
begin
  perform private.check_panel_access();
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

-- as 20 últimas mudanças de estoque de uma edição
create function public.panel_edition_history(p_book text, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_panel_access();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'reason', m.reason, 'before', m.stock_before, 'after', m.stock_after, 'at', m.created_at,
      'order', upper(left(m.order_id::text, 8))) order by m.id desc), '[]')
    from (select * from public.stock_moves where book_id = p_book and kind = p_kind order by id desc limit 20) m
  );
end $$;

grant execute on function
  public.panel_orders(), public.panel_move_order(uuid, text, text),
  public.panel_edit_edition(text, text, integer, integer), public.panel_edition_history(text, text)
  to authenticated;

/* ---------------- Atualização ao vivo ---------------- */
-- As mudanças de preço e estoque chegam às lojas abertas. A mesma regra de leitura do catálogo vale aqui:
-- o visitante só recebe edições ativas, e ninguém consegue publicar um aviso falso.
alter publication supabase_realtime add table public.editions;
