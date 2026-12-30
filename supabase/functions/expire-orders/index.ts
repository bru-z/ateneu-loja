// Chamada a cada cinco minutos pelo banco (supabase/agendamento.sql). Resolve os pedidos cujo aviso do Stripe não chegou.
// Não precisa de senha: não recebe nem devolve dados, e o banco entrega cada pedido vencido só de tempos em tempos.
import { closeOrder, rpc } from "../_shared/comum.ts";

Deno.serve(async () => {
  try {
    const orders: { id: string; session: string | null; final: boolean }[] = await rpc("claim_overdue_orders");
    const results = await Promise.allSettled(orders.map((o) => closeOrder(o.id, o.session, o.final)));
    results.forEach((r, i) => r.status === "rejected" && console.error("expire-orders:", orders[i].id, r.reason?.message));
    return Response.json({ checked: orders.length });
  } catch (e) {
    console.error("expire-orders:", (e as Error).message);
    return Response.json({ error: "unavailable" }, { status: 500 });
  }
});
