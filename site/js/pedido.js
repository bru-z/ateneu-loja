/* =========================================================
   ATENEU & CIA. — Página do pedido
   =========================================================
   Mostra o último pedido feito neste navegador. Quem diz se ele foi pago é o banco,
   depois do aviso do Stripe: voltar do pagamento, sozinho, não confirma nada.
   ========================================================= */
(() => {
  "use strict";

  const { $, brl, esc, icon, sumsHTML } = Comum;
  const params = new URLSearchParams(location.search);
  let confirming = params.has("pago"); // voltou do Stripe com o pagamento feito
  let processing = params.has("andamento"); // o Stripe avisou que o pagamento começou e ainda não terminou
  let priceChanged = params.has("conferir");
  let current; // o pedido que está na tela: os botões agem só sobre ele
  let moved = false; // a pessoa clicou em um botão, mas outra aba já tinha feito outro pedido
  const POLL = 2500, POLL_FOR = 60000;

  const editionName = kind => EDITIONS.find(e => e.k === kind)?.n ?? kind;
  const time = iso => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  const BUTTONS = {
    pay: `<button class="btn btn--gold" data-do="resume">Ir para o pagamento ${icon("arrow")}</button>`,
    cancel: `<button class="order__link" data-do="cancel">Cancelar o pedido</button>`,
    again: `<button class="btn btn--gold" data-do="load">Atualizar</button>`,
    shop: `<a class="btn btn--ghost" href="index.html#acervo">Voltar à loja</a>`,
    panel: `<a class="order__link" href="painel.html">Ver este pedido do lado da livraria</a>`
  };
  // [ícone, título, texto, botões]
  function describe(o) {
    const pickup = o.delivery === "retirada";
    switch (o.status) {
      case "pendente":
        if (confirming) return ["clock", "Confirmando o pagamento…", "Costuma levar poucos segundos.", []];
        if (processing) return ["clock", "Pagamento em andamento", "Por enquanto, não dá para pagar de novo nem cancelar. Esta página muda sozinha quando a confirmação chegar.", ["shop"]];
        if (new Date(o.expires_at) < new Date()) return ["clock", "O prazo para pagar terminou", "Nada foi cobrado, e os livros já vão voltar para a estante. Sua sacola continua guardada.", ["shop"]];
        return ["clock", "Falta o pagamento", `${moved ? "Este é o seu pedido mais recente, feito em outra aba. " : ""}${priceChanged ? "Os preços mudaram enquanto você escolhia: confira o novo total. " : ""}Seus livros estão reservados até as ${time(o.expires_at)}.`, ["pay", "shop", "cancel"]];
      case "pago": return ["check", "Pagamento confirmado", pickup ? "Obrigado! A livraria já vai separar os seus livros." : "Obrigado! A livraria já vai preparar a sua entrega.", ["shop", "panel"]];
      case "separado": return ["book", pickup ? "Pronto para retirar" : "Pedido separado", pickup ? "Seus livros esperam por você na livraria." : "Seus livros já saíram da estante e logo seguem viagem.", ["shop", "panel"]];
      case "enviado": return ["book", pickup ? "Pedido retirado" : "Pedido a caminho", "Boa leitura!", ["shop", "panel"]];
      case "cancelado": return ["back", "Pedido cancelado", "Nada foi cobrado, e os livros voltaram para a estante.", ["shop"]];
      default: return ["quill", "Pagamento em conferência", "A livraria vai conferir este pagamento antes de separar os livros.", ["shop"]];
    }
  }

  let shown = "", shownButtons = "";
  function show([ic, title, text, buttons], order) {
    const now = JSON.stringify([title, text, order]);
    if (now === shown) return; // nada mudou: não repete o aviso para o leitor de tela
    shown = now;
    const focused = document.activeElement;
    $("#status").classList.toggle("is-waiting", !buttons.length);
    $("#status").innerHTML = `<svg class="ic ic--xl"><use href="#i-${ic}"/></svg><h1 tabindex="-1">${title}</h1><p>${text}</p>`;
    if (shownButtons !== String(buttons)) $("#actions").innerHTML = buttons.map(b => BUTTONS[b]).join("");
    shownButtons = String(buttons);
    if (!focused.isConnected) $("#status h1").focus(); // o que estava em foco saiu da tela
    $("#order").hidden = !order;
    if (!order) return;
    const subtotal = order.total_cents - order.shipping_cents;
    $("#order").innerHTML = `<h2>Pedido nº ${esc(order.number)}</h2>
      <ul class="order__list">${order.items.map(i => `<li><span>${i.quantity} × ${esc(i.title)} <small>${editionName(i.kind)}</small></span><span class="price">${brl(i.price_cents * i.quantity)}</span></li>`).join("")}</ul>
      <dl class="sums">${sumsHTML(subtotal, order.delivery, order.shipping_cents)}</dl>`;
  }

  const since = Date.now();
  // quiet: consulta de rotina. Se falhar, a página fica como está
  async function load(quiet) {
    let order;
    try { order = await Checkout.view(); }
    catch (e) {
      if (quiet) return;
      console.warn(`Pedido indisponível (${e.message}).`);
      if (confirming && Date.now() - since < POLL_FOR) { setTimeout(load, POLL); return; }
      return show(["quill", "Não foi possível abrir o pedido", "Confira a internet e tente de novo. O que você já fez está guardado.", ["again", "shop"]]);
    }
    // o que a página sabia era do pedido anterior
    if (current && order?.code !== current.code) processing = priceChanged = false;
    current = order;
    if (order?.status !== "pendente") confirming = processing = moved = false;
    if (!order) return show(Checkout.exists()
      ? ["book", "Este pedido não está mais na loja", "Ele foi cancelado antes de ficar pronto, ou foi apagado quando a loja voltou ao início, o que acontece a cada hora.", ["shop"]]
      : ["book", "Nenhum pedido por aqui", "O último pedido aparece só no navegador em que foi feito.", ["shop"]]);
    if (confirming && order.status === "pendente") {
      if (Date.now() - since > POLL_FOR) {
        return show(["clock", "O pagamento ainda não apareceu", "Às vezes a confirmação demora alguns minutos. Seu pedido está guardado: volte a esta página daqui a pouco.", ["again", "shop"]], order);
      }
      setTimeout(load, POLL);
    }
    show(describe(order), order);
  }

  $("#actions").addEventListener("click", async e => {
    const action = e.target.closest("[data-do]")?.dataset.do;
    if (!action) return;
    const actions = $("#actions");
    actions.inert = true;
    try {
      if (action === "resume" || action === "cancel") {
        const res = await Checkout[action](current);
        if (res.url) { location.href = res.url; return; }
        processing = res.status === "pendente";
        moved = !!res.moved; // nada foi feito com o pedido novo: a página mostra qual é e espera outro clique
      }
      await load();
    } catch (err) {
      console.warn(`Pagamento indisponível (${err.message}).`);
      shown = "";
      show(["quill", "O pagamento não respondeu", "Nada mudou no seu pedido. Tente de novo daqui a pouco.", ["again", "shop"]]);
    }
    actions.inert = false;
    $("#status h1").focus(); // o botão usado pode ter saído da tela
  });

  // de volta a esta aba (ou com o botão do navegador), a situação pode ser outra
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  const check = () => { if (!document.hidden && !confirming && !$("#actions").inert) load(true); };
  document.addEventListener("visibilitychange", check);
  setInterval(check, 15000); // a livraria pode separar ou enviar o pedido com esta página aberta
  load();
})();
