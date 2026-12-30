// Peças usadas pelas três funções. As chaves ficam só no painel do Supabase (Edge Functions > Secrets).
import Stripe from "npm:stripe@23.4.0";

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`falta configurar ${name}`);
  return value;
};

const stripeKey = env("STRIPE_KEY");
// esta loja é uma demonstração: com uma chave de verdade, ela nem abre
if (!/^(sk|rk)_test_/.test(stripeKey)) throw new Error("STRIPE_KEY precisa ser uma chave de teste");

// STRIPE_HOST só existe nos testes deste computador, que usam um Stripe de mentira
const fake = Deno.env.get("STRIPE_HOST");
export const stripe = new Stripe(stripeKey, {
  timeout: 8000,
  maxNetworkRetries: 1, // a repetição leva a mesma Idempotency-Key: não abre dois pagamentos
  ...(fake && { host: fake.split(":")[0], port: fake.split(":")[1], protocol: "http" as const }),
});
export const webhookSecret = () => env("STRIPE_WEBHOOK_SECRET");
export const siteUrl = () => env("SITE_URL").replace(/\/$/, "");

/* ---------------- Banco ---------------- */
const secretKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? env("SUPABASE_SERVICE_ROLE_KEY");

export class DbError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
// só as funções do banco liberadas para service_role: não há acesso direto às tabelas
export async function rpc(name: string, args: Record<string, unknown> = {}) {
  const headers: Record<string, string> = { apikey: secretKey, "content-type": "application/json" };
  if (secretKey.startsWith("ey")) headers.authorization = `Bearer ${secretKey}`; // chave no formato antigo
  const res = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(args) });
  const body = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new DbError(body?.code ?? "", `${name}: ${body?.message ?? res.status}`);
  return body;
}

/* ---------------- Visitante ---------------- */
// Quem está comprando: a entrada anônima que o site manda junto. O Supabase confere se ela é válida e ainda existe.
export async function visitorOf(req: Request): Promise<string | null> {
  const authorization = req.headers.get("authorization");
  if (!authorization) return null;
  const res = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: secretKey, authorization } });
  if (res.status >= 500) throw new Error(`visitante: ${res.status}`);
  return res.ok ? (await res.json()).id ?? null : null;
}

/* ---------------- Encerrar ---------------- */
// o que a sessão do Stripe diz sobre o pedido; null: ainda não dá para saber
export const outcomeOf = (s: Stripe.Checkout.Session) =>
  s.payment_status === "paid" ? "pago" : s.status === "expired" ? "cancelado" : null;

// Encerra o pagamento no Stripe e, só depois, o pedido. Se já estava pago, confirma em vez de cancelar.
// final: passou tanto tempo que nem um Pix em andamento pode mais ser pago.
// Devolve a situação do pedido. 'pendente': o pagamento está em andamento (um Pix, por exemplo) e ainda pode ser confirmado.
export async function closeOrder(id: string, session: string | null, final = false): Promise<string> {
  if (!session) {
    // sem pagamento aberto, o banco cancela na hora. Se ele abriu neste instante, é preciso encerrar antes no Stripe
    const order = await rpc("cancel_unopened_order", { p_order: id });
    if (order.status !== "pendente") return order.status;
    session = order.session as string;
  }
  const s = await stripe.checkout.sessions.expire(session).catch((e) => {
    if (e.type !== "StripeInvalidRequestError") throw e; // sem resposta do Stripe, o link pode estar valendo: fica para a próxima tentativa
    return stripe.checkout.sessions.retrieve(session); // o Stripe recusa encerrar o que já foi pago, encerrado ou está em andamento
  });
  const outcome = outcomeOf(s) ?? (final && s.status === "complete" ? "cancelado" : null);
  return outcome ? await rpc("settle_order", { p_order: id, p_outcome: outcome, p_total: s.amount_total }) : "pendente";
}
