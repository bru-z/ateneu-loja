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
  // Sem items, não há pedido: code ainda não foi usado e serve para o próximo.
  const KEY = "ateneu-order";

  const hex = bytes => [...bytes].map(n => n.toString(16).padStart(2, "0")).join("");
  const save = o => store.set(KEY, o);
  const newCode = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const valid = o => /^[0-9a-f]{32}$/.test(o?.code);
  if (!valid(store.get(KEY, null))) save({ code: newCode() });
  const last = () => { const o = store.get(KEY, null); return valid(o) ? o : {}; };
  const saved = () => { const o = last(); return Array.isArray(o.items) ? o : null; };

  // O código do próximo pedido sai do anterior: todas as abas chegam ao mesmo, e o banco só aceita um pedido por código.
  // Como o seguinte só é usado depois de o anterior terminar, há no máximo um pedido em aberto, em qualquer ordem de respostas.
  // Sem conhecer o anterior, que é secreto, não dá para calcular.
  const nextCode = async code => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)), 0, 16));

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
  // Outra aba já viu este pedido pago ou cancelado, ou fez o seguinte, o que só acontece depois de este terminar.
  const ended = o => { const now = last(); return !!now.code && (now.code !== o.code || (!!now.items && !now.open)); };
  // só criar um pedido pede a entrada de visitante: é por ela que o banco conta os pedidos de cada pessoa
  async function create(o, box) {
    const res = await Visitor.run(async (_, session) => {
      // a conferência contra robôs pode esperar um clique por muito tempo: só envia se este ainda for o pedido atual
      if (ended(o)) return { data: { existing: true } };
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
  // { existing: true }: vale um pedido que já existe, e a página dele explica: estava pago, ou outra aba o fez ou cancelou
  // { waiting: true }: o pagamento do pedido anterior está em andamento (um Pix, por exemplo), e nada foi reservado
  // box: onde a conferência contra robôs aparece, se precisar de um clique
  async function start(items, delivery, box) {
    const same = o => o.open && JSON.stringify([o.items, o.delivery]) === JSON.stringify([items, delivery]);
    // Este clique só pode renovar o pedido que existia agora. As respostas demoram, e outra aba pode andar na frente:
    // se ela fez outro pedido, vale o dela, mesmo que já esteja pago ou cancelado.
    const before = last();
    let code = before.code || newCode(); // sem código, o navegador não deixa guardar nada
    if (before.items) {
      if (same(before)) {
        const res = await send(before, box);
        if (res) return res; // null: ele venceu ou foi cancelado
      } else if (before.open) {
        // A sacola mudou: o pedido anterior devolve os livros antes de o novo ser feito.
        // Se ele ainda não chegou ao banco, porque outra aba o está enviando, o banco vai recusá-lo quando chegar.
        const { status } = await ask("cancel", before);
        if (isPaid(status)) return { existing: true };
        if (status !== "cancelado") return { waiting: true }; // ainda pode ser pago: o código dele continua guardado
      }
      code = await nextCode(code);
    }
    let next = { code, items, delivery, open: true, inCart: items.map(inCart) };
    const now = last();
    if (now.code && now.code !== before.code && (now.items || now.code !== code)) { // outra aba andou na frente enquanto esta esperava
      if (!same(now)) return { existing: true };
      next = now; // a mesma compra: as duas vão para o mesmo pagamento
    } else save(next); // guardado antes do envio: se a resposta se perder, tentar de novo não cria outro pedido
    return await send(next, box) || { existing: true }; // foi cancelado enquanto abria: a página do pedido explica
  }

  // Envia o pedido. Devolve uma das respostas de start, ou null se ele já venceu ou foi cancelado.
  async function send(o, box) {
    const res = await create(o, box);
    if (res.url && !ended(o)) {
      save({ ...o, link: true });
      return res;
    }
    if (res.missing || res.busy) {
      const now = last();
      if (now.code === o.code && !now.link) save({ code: o.code }); // com link, outra aba conseguiu fazer este mesmo pedido
      return res;
    }
    // other: outra aba usou o código com outra sacola
    if (res.existing || res.url || res.other || isPaid(res.closed)) return { existing: true };
    return res.closed === "pendente" ? { waiting: true } : null;
  }

  // Endereço para continuar o pagamento, se ainda der tempo: { url }. Sem ele, { status } diz como o pedido está.
  // Os dois podem responder "pendente": o pagamento está em andamento, e não dá para pagar de novo nem cancelar.
  // Valem para o pedido que está na tela, o que view devolveu. { moved: true }: outra aba já fez outro, e a tela precisa mostrá-lo.
  const act = action => async ({ code }) => {
    const moved = () => last().code !== code;
    const res = moved() ? {} : await ask(action, { code });
    if (moved()) return { moved: true };
    if (res.url) save({ ...last(), link: true });
    return res;
  };

  // Situação do pedido no banco, com o código dele. null: este navegador não tem pedido.
  async function view(timeout = 8000) {
    let o = last();
    if (!o.code) return null;
    const order = await post("rest/v1/rpc/get_order", { p_code: o.code }, { apikey: db.chave }, timeout);
    // Existe no banco, mas aqui consta como não usado: duas abas gravaram no mesmo instante. O código basta para mostrar o pedido.
    if (order && !o.items && last().code === o.code) save(o = saved() || { ...o, items: [], open: true });
    if (order && o.open && order.status !== "pendente") await alone(() => {
      const now = saved(); // enquanto a resposta vinha, outra aba pode ter tratado este pedido ou feito outro
      if (now?.code !== o.code || !now.open) return;
      save({ ...now, open: false });
      if (isPaid(order.status)) removeFromCart(now);
    });
    if (last().code !== o.code) return view(timeout); // outra aba fez outro pedido: é ele que vale
    return order && { ...order, code: o.code };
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
    if (!saved()?.open) return [];
    try { return (await view(4000))?.status === "pendente" ? saved().items : []; }
    catch (e) { return []; }
  }

  return { start, resume: act("resume"), cancel: act("cancel"), view, reserved, exists: () => !!saved() };
})();
