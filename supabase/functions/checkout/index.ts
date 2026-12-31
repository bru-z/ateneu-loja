// Chamada pela loja: abre, retoma ou cancela o pagamento de um pedido.
import { closeOrder, DbError, rpc, siteUrl, stripe, visitorOf } from "../_shared/comum.ts";

const KINDS: Record<string, string> = { "brochura": "Brochura", "capa-dura": "Capa dura", "colecionador": "Colecionador" };

type Order = {
  id: string; session: string | null; status: string; expires_at: string; shipping_cents: number; total_cents: number;
  items: { title: string; kind: string; price_cents: number; quantity: number }[];
};

// Tudo o que vai para o Stripe sai do pedido gravado: com o mesmo pedido, o Stripe devolve a mesma sessão.
const openPayment = (order: Order) => {
  const line = (name: string, cents: number, quantity: number) =>
    ({ quantity, price_data: { currency: "brl", unit_amount: cents, product_data: { name } } });
  return stripe.checkout.sessions.create({
    mode: "payment",
    locale: "pt-BR",
    // só estes dois, mesmo que haja outros ligados no painel do Stripe: um boleto seguraria o estoque por dias
    allowed_payment_method_types: ["card", "pix"],
    payment_method_options: { pix: { expires_after_seconds: 900 } },
    line_items: [
      ...order.items.map((i) => line(`${i.title} (${KINDS[i.kind]})`, i.price_cents, i.quantity)),
      ...(order.shipping_cents ? [line("Entrega", order.shipping_cents, 1)] : []),
    ],
    adaptive_pricing: { enabled: false }, // sempre em reais, mesmo para quem abre de outro país
    metadata: { order_id: order.id },
    // já preenchido, para ninguém digitar o e-mail de verdade em uma demonstração
    customer_email: "cliente@example.com",
    custom_text: {
      submit: {
        message: "Demonstração: nada é cobrado. Não use dados reais. Cartão de teste: 4242 4242 4242 4242, validade futura e qualquer código. No Pix, use o CPF 000.000.000-00 e clique em Simular digitalização.",
      },
    },
    expires_at: Date.parse(order.expires_at) / 1000,
    success_url: `${siteUrl()}/pedido.html?pago`,
    cancel_url: `${siteUrl()}/pedido.html`,
  }, { idempotencyKey: `pedido-${order.id}` });
};

// O que é esperado (faltou estoque, pedido encerrado) volta como resposta comum; erro é só o que deu errado.
type Answer = Promise<Record<string, unknown>>;

async function create(code: string, items: unknown, delivery: unknown, visitor: string): Answer {
  const order = await rpc("create_order", { p_code: code, p_items: items, p_delivery: delivery, p_visitor: visitor });
  if (order.missing) return { missing: order.missing };
  if (order.busy) return { busy: order.busy };
  if (order.other) return { other: true };
  if (order.status !== "pendente") return { closed: order.status };
  const overdue = Date.parse(order.expires_at) < Date.now();
  if (order.session && !overdue) {
    // o pagamento já foi aberto (clique repetido, volta do Stripe): continua o mesmo
    const { url } = await stripe.checkout.sessions.retrieve(order.session);
    if (url) return { url, total: order.total_cents };
  }
  // já foi pago ou venceu, mas o aviso ou a rotina ainda não passou: resolve agora
  if (order.session || overdue) return { closed: await closeOrder(order.id, order.session) };

  let session;
  try {
    session = await openPayment(order);
  } catch (e) {
    // o link não saiu daqui: os livros voltam na hora, a não ser que outra chamada deste pedido já tenha entregado o dela
    // ou esteja abrindo o pagamento agora (409: a mesma chave em uso no Stripe)
    if ((e as { statusCode?: number }).statusCode !== 409) await rpc("cancel_unopened_order", { p_order: order.id });
    throw e;
  }
  // o link só é entregue se o pedido continua em aberto: ele pode ter sido cancelado enquanto o pagamento abria
  const status = await rpc("set_order_session", { p_order: order.id, p_session: session.id });
  if (status === "pendente") return { url: session.url, total: order.total_cents };
  await stripe.checkout.sessions.expire(session.id).catch(() => {}); // sem o link, ninguém paga: se falhar, vence sozinho
  return { closed: status };
}

async function resume(code: string): Answer {
  const [order] = await rpc("get_order_session", { p_code: code });
  if (order?.status !== "pendente" || !order.session) return { url: null, status: order?.status ?? null };
  const { url } = await stripe.checkout.sessions.retrieve(order.session);
  // sem endereço, já foi pago, venceu ou está em andamento
  return url ? { url } : { url, status: await closeOrder(order.id, order.session) };
}

async function cancel(code: string): Answer {
  const [order] = await rpc("get_order_to_cancel", { p_code: code }); // sempre responde, mesmo que o pedido ainda não tenha chegado
  return { status: order.status === "pendente" ? await closeOrder(order.id, order.session) : order.status };
}

// para continuar ou cancelar basta o código do pedido, que só quem comprou tem
const ACTIONS = new Map([["create", create], ["resume", resume], ["cancel", cancel]]);

Deno.serve(async (req) => {
  const site = siteUrl();
  const headers = {
    "access-control-allow-origin": site,
    "access-control-allow-headers": "authorization, content-type",
    "vary": "origin",
    "cache-control": "no-store",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers });
  if (req.method !== "POST" || req.headers.get("origin") !== site) return reply(403, { error: "forbidden" });

  try {
    const { action, code, items, delivery } = await req.json().catch(() => ({}));
    const run = ACTIONS.get(action);
    if (!run || typeof code !== "string") return reply(400, { error: "invalid" });
    const visitor = run === create ? await visitorOf(req) : "";
    if (visitor === null) return reply(401, { error: "visitor" });
    return reply(200, await run(code, items, delivery, visitor));
  } catch (e) {
    if (e instanceof DbError && e.code.startsWith("22")) return reply(400, { error: "invalid" });
    console.error("checkout:", (e as Error).message); // sem dados do comprador nem o código do pedido
    return reply(502, { error: "unavailable" });
  }
});
