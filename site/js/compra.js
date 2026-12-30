/* =========================================================
   ATENEU & CIA. — O pedido: criar, retomar, cancelar e ver
   =========================================================
   Cada pedido tem um código secreto, sorteado aqui e guardado só neste navegador:
   é ele que abre a página do pedido. Não vai para o endereço da página nem para o Stripe.
   Preços e frete não saem daqui: o servidor usa os do banco.
   ========================================================= */
const Checkout = (() => {
  "use strict";

  const { store, shop } = Comum;
  const db = shop.banco || {};
  const KEY = "ateneu-order"; // { code, items, delivery, open }; open: ainda não se sabe como terminou

  const saved = () => {
    const o = store.get(KEY, null);
    return /^[0-9a-f]{32}$/.test(o?.code) && Array.isArray(o.items) ? o : null;
  };
  const save = o => store.set(KEY, o);
  const newCode = () => [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, "0")).join("");

  async function post(path, body, headers, timeout) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
    try {
      const res = await fetch(`${db.endereco}/${path}`, {
        method: "POST", signal: stop.signal, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body)
      });
      if (!res.ok) throw Object.assign(new Error(`resposta ${res.status}`), { status: res.status });
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  const ask = (action, { code, items, delivery }, headers = {}) => post("functions/v1/checkout", { action, code, items, delivery }, headers, 30000);
  // só criar um pedido pede a entrada de visitante: é por ela que o banco conta os pedidos de cada pessoa
  async function create(o, box) {
    const res = await Visitor.run(async (_, session) => {
      try { return { data: await ask("create", o, { authorization: `Bearer ${session.access_token}` }) }; }
      catch (e) { if (e.status === 401) return { status: 401, error: e }; throw e; }
    }, box);
    if (res.error) throw res.error;
    return res.data;
  }
  const isPaid = status => !!status && !["pendente", "cancelado"].includes(status);

  // Abre o pagamento de { items: [{ book, ed, qty }], delivery }. Devolve um destes:
  // { url, total }: endereço do pagamento e valor calculado pelo banco
  // { missing: [{ book, ed, left }] }: faltou estoque, e nada foi reservado
  // { busy: "visitor" ou "store" }: limite de pedidos desta pessoa ou da loja, e nada foi reservado
  // { paid: true }: o pedido anterior, que parecia em aberto, já estava pago
  // { waiting: true }: o pagamento do pedido anterior está em andamento (um Pix, por exemplo), e nada foi reservado
  // box: onde a conferência contra robôs aparece, se precisar de um clique
  async function start(items, delivery, box) {
    let o = saved();
    if (!o?.open) o = null;
    if (o && JSON.stringify([o.items, o.delivery]) !== JSON.stringify([items, delivery])) {
      // a sacola mudou: o pedido anterior devolve os livros antes de o novo ser feito
      const { status } = await ask("cancel", o);
      if (isPaid(status)) return { paid: true };
      if (status === "pendente") return { waiting: true }; // ainda pode ser pago: o código dele continua guardado
      o = null;
    }
    for (let attempt = 1; ; attempt++) {
      // o código é guardado antes do envio: se a resposta se perder, tentar de novo não cria outro pedido
      if (!o) save(o = { code: newCode(), items, delivery, open: true });
      const res = await create(o, box);
      if (res.url) return res;
      if (res.missing || res.busy) { save(null); return res; }
      if (isPaid(res.closed)) return { paid: true };
      if (res.closed === "pendente") return { waiting: true };
      if (attempt === 2) throw new Error("pedido encerrado");
      o = null; // o pedido anterior venceu ou foi cancelado: faz um novo
    }
  }

  // Endereço para continuar o pagamento, se ainda der tempo: { url }. Sem ele, { status } diz como o pedido está.
  // Os dois podem responder "pendente": o pagamento está em andamento, e não dá para pagar de novo nem cancelar.
  const resume = () => ask("resume", saved());
  const cancel = () => ask("cancel", saved());

  // Situação do pedido no banco. null: este navegador não tem pedido.
  async function view(timeout = 8000) {
    const o = saved();
    if (!o) return null;
    const order = await post("rest/v1/rpc/get_order", { p_code: o.code }, { apikey: db.chave }, timeout);
    if (order && o.open && order.status !== "pendente") await alone(() => {
      const now = saved(); // enquanto a resposta vinha, outra aba pode ter tratado este pedido ou feito outro
      if (now?.code !== o.code || !now.open) return;
      save({ ...now, open: false });
      if (isPaid(order.status)) removeFromCart(now.items);
    });
    return order;
  }
  // uma aba por vez: todas recebem a notícia do pagamento, e só a primeira mexe na sacola
  const alone = task => navigator.locks ? navigator.locks.request(KEY, task) : task();
  // sai o que foi comprado; o que a pessoa acrescentou depois continua na sacola
  function removeFromCart(items) {
    const cart = store.get("ateneu-cart", []);
    if (!Array.isArray(cart)) return;
    const bought = i => items.find(b => b.book === i?.id && b.ed === i?.ed)?.qty ?? 0;
    store.set("ateneu-cart", cart.map(i => bought(i) ? { ...i, qty: i.qty - bought(i) } : i).filter(i => !(i?.qty <= 0)));
  }

  // O que está reservado para esta pessoa em um pedido ainda não pago
  async function reserved() {
    const o = saved();
    if (!o?.open) return [];
    try { return (await view(4000))?.status === "pendente" ? o.items : []; }
    catch (e) { return []; }
  }

  return { start, resume, cancel, view, reserved, exists: () => !!saved() };
})();
