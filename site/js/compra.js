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
  // { code, items, delivery, open, ... }; open: ainda não se sabe como terminou.
  // Sem items, não há pedido: code é só o ponto de partida para calcular o próximo.
  const KEY = "ateneu-order";

  const hex = bytes => [...bytes].map(n => n.toString(16).padStart(2, "0")).join("");
  const save = o => store.set(KEY, o);
  const newCode = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const reset = () => save({ code: newCode() });
  const valid = o => /^[0-9a-f]{32}$/.test(o?.code);
  if (!valid(store.get(KEY, null))) reset();
  const last = () => { const o = store.get(KEY, null); return valid(o) ? o : {}; };
  const saved = () => { const o = last(); return Array.isArray(o.items) ? o : null; };

  // O código do próximo pedido sai do anterior e da sacola. Duas abas que fazem a mesma compra chegam ao mesmo código,
  // e o banco vê um pedido só. Sem conhecer o anterior, que é secreto, não dá para calcular.
  const nextCode = async (previous, wanted) =>
    hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(previous + wanted)), 0, 16));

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
  // { existing: true }: vale um pedido que já existe: ele estava pago, ou outra aba acabou de fazê-lo
  // { waiting: true }: o pagamento do pedido anterior está em andamento (um Pix, por exemplo), e nada foi reservado
  // box: onde a conferência contra robôs aparece, se precisar de um clique
  async function start(items, delivery, box) {
    const wanted = JSON.stringify([items, delivery]);
    let ended; // código que o servidor já encerrou
    for (let attempt = 1; attempt <= 3; attempt++) {
      let o = last();
      const open = o.open && o.code !== ended;
      if (!open || JSON.stringify([o.items, o.delivery]) !== wanted) {
        if (open) {
          if (attempt > 1) return { existing: true }; // outra aba fez outro pedido enquanto esta esperava
          // a sacola mudou: o pedido anterior devolve os livros antes de o novo ser feito
          const { status } = await ask("cancel", o);
          if (isPaid(status)) return { existing: true };
          if (status === "pendente") return { waiting: true }; // ainda pode ser pago: o código dele continua guardado
        }
        // o código é guardado antes do envio: se a resposta se perder, tentar de novo não cria outro pedido
        const next = {
          code: o.code ? await nextCode(o.code, wanted) : newCode(), // sem código, o navegador não deixa guardar nada
          items, delivery, open: true, inCart: items.map(inCart)
        };
        if (last().code === o.code) save(next);
        if (o.code && last().code !== next.code) continue; // outra aba trocou o pedido antes: confere o dela
        o = next;
      }
      const res = await create(o, box);
      const now = last();
      if (res.url) {
        if (now.code !== o.code && now.open) { // outra aba pôs outro pedido no lugar deste
          await ask("cancel", o).catch(() => {});
          return { existing: true };
        }
        save({ ...(now.code === o.code ? now : o), link: true });
        return res;
      }
      if (res.missing || res.busy) {
        if (now.code === o.code && !now.link) reset(); // com link, outra aba conseguiu fazer este mesmo pedido
        return res;
      }
      if (isPaid(res.closed)) return { existing: true };
      if (res.closed === "pendente") return { waiting: true };
      ended = o.code; // venceu ou foi cancelado: faz um novo
    }
    throw new Error("pedido encerrado");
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
      if (isPaid(order.status)) removeFromCart(now);
    });
    return order;
  }
  // uma aba por vez: todas recebem a notícia do pagamento, e só a primeira mexe na sacola
  const alone = task => navigator.locks ? navigator.locks.request(KEY, task) : task();
  const cartLines = () => { const cart = store.get("ateneu-cart", []); return Array.isArray(cart) ? cart : []; };
  const inCart = ({ book, ed }) => cartLines().find(i => i?.id === book && i.ed === ed)?.qty;
  // Sai o que foi comprado, e o que a pessoa acrescentou depois fica. A linha que não mudou desde a compra sai inteira:
  // a sacola pode guardar mais unidades do que havia em estoque, mas quem comprou só viu, e pagou, as que havia.
  function removeFromCart(o) {
    store.set("ateneu-cart", cartLines().flatMap(i => {
      const k = o.items.findIndex(b => b.book === i?.id && b.ed === i.ed);
      if (k < 0) return [i];
      const left = i.qty === o.inCart?.[k] ? 0 : i.qty - o.items[k].qty;
      return left > 0 ? [{ ...i, qty: left }] : [];
    }));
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
