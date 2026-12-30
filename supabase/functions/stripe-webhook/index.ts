// Chamada pelo Stripe. É a única notícia de pagamento que vale: a volta do comprador para o site não confirma nada.
import { outcomeOf, rpc, stripe, webhookSecret } from "../_shared/comum.ts";

const EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
];

Deno.serve(async (req) => {
  let event;
  try {
    // a assinatura é conferida sobre o corpo original, sem passar por JSON
    event = await stripe.webhooks.constructEventAsync(await req.text(), req.headers.get("stripe-signature") ?? "", webhookSecret());
  } catch {
    return new Response("assinatura inválida", { status: 400 });
  }

  const known = event.type as string;
  if (!EVENTS.includes(known) || event.livemode) return Response.json({ ignored: true });
  // deno-lint-ignore no-explicit-any
  const session = event.data.object as any;
  const order = session.metadata?.order_id;
  const outcome = known.endsWith("async_payment_failed") ? "cancelado" : outcomeOf(session);
  // sem order_id, o pagamento não nasceu nesta loja; sem resultado, é um Pix à espera de confirmação
  if (!order || !outcome) return Response.json({ ignored: true });

  try {
    const status = await rpc("settle_order", {
      p_order: order, p_outcome: outcome, p_total: session.amount_total, p_event: event.id, p_type: known,
    });
    return Response.json({ status });
  } catch (e) {
    console.error("stripe-webhook:", event.id, (e as Error).message);
    return new Response("tente de novo", { status: 500 }); // o Stripe repete o aviso mais tarde
  }
});
