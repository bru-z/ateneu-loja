/* =========================================================
   ATENEU & CIA. — Painel da loja
   =========================================================
   Os livros vêm do mesmo catálogo da vitrine. Pedidos e mudanças passam por quatro funções do banco
   (supabase/migrations, painel), que conferem quem está pedindo e quais mudanças são permitidas.
   ========================================================= */
(() => {
  "use strict";

  const { $, $$, brl, esc, icon, stockLabel, toast, keepFocus, nextReset } = Comum;
  const { norm } = Catalog;
  const PAGE = 24, REFRESH = 10000;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /* ---------------- Chamadas ao banco ---------------- */
  async function call(name, args) {
    const res = await Visitor.run(client => client.rpc(name, args), $("#check"));
    if (!res.error) return res.data;
    const e = new Error(res.error.message || `resposta ${res.status}`);
    if (res.status === 429) e.limit = /minuto/.test(e.message) // private.count_change
      ? "Foram muitas mudanças seguidas. Espere um minuto e tente de novo."
      : `O limite de mudanças desta hora acabou. Tudo volta ao início às ${nextReset()}.`;
    throw e;
  }

  /* ---------------- Datas ---------------- */
  const day = d => d.toLocaleDateString("pt-BR");
  function when(iso) {
    const d = new Date(iso), yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const label = day(d) === day(new Date()) ? "hoje" : day(d) === day(yesterday) ? "ontem" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    return `${label}, ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  }

  /* ---------------- Pedidos ---------------- */
  let orders = [], orderFilter = "pago";
  const ORDER_FILTERS = [
    { k: "pago", n: "A separar" }, { k: "revisar", n: "Conferir" }, { k: "separado", n: "Separados" }, { k: "enviado", n: "Concluídos" }, { k: "", n: "Todos" }
  ];
  const EMPTY = { pago: "Nenhum pedido esperando para ser separado.", separado: "Nenhum pedido separado agora.", enviado: "Nenhum pedido concluído ainda.", "": "Nenhum pedido ainda. Faça uma compra na loja e volte aqui." };
  const matching = k => orders.filter(o => !k || o.status === k);

  const statusName = o => {
    const pickup = o.delivery === "retirada";
    return {
      pendente: "Esperando pagamento", pago: "A separar", separado: pickup ? "Pronto para retirar" : "Separado",
      enviado: pickup ? "Retirado" : "Enviado", cancelado: "Cancelado", revisar: "Conferir pagamento"
    }[o.status];
  };
  // próximo passo e passo anterior de cada situação
  const NEXT = { pago: "separado", separado: "enviado" }, BACK = { separado: "pago", enviado: "separado" };
  const nextName = o => o.status === "pago" ? "Marcar como separado" : o.delivery === "retirada" ? "Marcar como retirado" : "Marcar como enviado";

  function orderHTML(o) {
    return `<li class="order-card" data-id="${o.id}">
      <div class="order-card__head"><h2>Pedido nº ${esc(o.number)}</h2><span class="status status--${o.status}">${statusName(o)}</span></div>
      <p class="order-card__meta">${when(o.created_at)} · ${o.delivery === "retirada" ? "Retirada na livraria" : "Entrega"}</p>
      <ul class="order__list">${o.items.map(i => `<li><span>${i.quantity} × ${esc(i.title)} <small>${EDITIONS.find(e => e.k === i.kind).n}</small></span></li>`).join("")}</ul>
      ${o.status === "revisar" ? `<p class="order-card__meta">O valor pago não confere com o pedido, ou o pagamento chegou depois do cancelamento. Confira no Stripe antes de separar.</p>` : ""}
      <div class="order-card__foot"><span class="price">${brl(o.total_cents)}</span>
        ${BACK[o.status] ? `<button class="order__link" data-move="${o.id}" data-to="${BACK[o.status]}">Voltar um passo</button>` : ""}
        ${NEXT[o.status] ? `<button class="btn btn--gold btn--sm" data-move="${o.id}" data-to="${NEXT[o.status]}">${nextName(o)}</button>` : ""}
      </div>
    </li>`;
  }
  function drawOrders() {
    if (orderFilter === "revisar" && !matching("revisar").length) orderFilter = "pago";
    $("#orderFilters").innerHTML = ORDER_FILTERS.filter(f => f.k !== "revisar" || matching("revisar").length)
      .map(f => `<button class="chip ${f.k === orderFilter ? "is-active" : ""}" data-filter="${f.k}" aria-pressed="${f.k === orderFilter}">${f.n} <small>${matching(f.k).length}</small></button>`).join("");
    const list = matching(orderFilter);
    $("#orderList").innerHTML = list.map(orderHTML).join("") || `<li class="panel__empty">${EMPTY[orderFilter]}</li>`;
  }

  let lastOrders = "", request = 0;
  async function loadOrders() {
    const mine = ++request;
    const data = await call("panel_orders");
    const now = JSON.stringify(data);
    if (mine !== request || now === lastOrders) return; // resposta atrasada ou igual à que já está na tela
    lastOrders = now;
    orders = data.orders;
    $("#sales").textContent = brl(data.sales_today.total_cents);
    $("#salesCount").textContent = plural(data.sales_today.count, "pedido pago", "pedidos pagos");
    $("#toPrepare").textContent = data.to_prepare;
    $("#toPrepareText").textContent = data.to_prepare === 1 ? "pedido pago esperando" : "pedidos pagos esperando";
    keepFocus(drawOrders);
  }

  async function moveOrder(btn) {
    const o = orders.find(x => x.id === btn.dataset.move), to = btn.dataset.to;
    const card = btn.closest(".order-card"), index = $$(".order-card").indexOf(card);
    card.inert = true;
    try {
      const status = await call("panel_move_order", { p_order: o.id, p_from: o.status, p_to: to });
      toast(status === to ? `Pedido ${o.number}: ${statusName({ ...o, status }).toLowerCase()}` : "Outra pessoa já tinha mudado este pedido", "bag");
      await loadOrders();
    } catch (e) {
      failed(e);
    }
    card.inert = false;
    // o pedido pode ter saído da lista: o foco vai para o que ficou no lugar dele
    const cards = $$(".order-card");
    ($("button", cards[Math.min(index, cards.length - 1)] || $("#orderFilters")) || $("#orderFilters button")).focus({ preventScroll: true });
  }

  /* ---------------- Estoque e preços ---------------- */
  let books = [], stockFilter = "", limit = PAGE;
  const isLow = e => e.stock > 0 && e.stock <= 3;
  const STOCK_FILTERS = [{ k: "", n: "Todos", has: () => true }, { k: "low", n: "Acabando", has: isLow }, { k: "out", n: "Esgotados", has: e => e.stock === 0 }];
  const editionsWith = test => books.reduce((n, b) => n + b.eds.filter(test).length, 0);

  const editionHTML = (b, e) => `<button class="edition" data-book="${b.id}" data-kind="${e.k}" aria-label="Mudar ${esc(b.t)}, ${e.n}: ${brl(e.price)}, ${e.stock} em estoque">
      <b>${e.n}</b><small>${brl(e.price)}</small>${stockLabel(e.stock)}</button>`;
  function drawBooks() {
    const words = norm($("#find").value).split(/\s+/).filter(Boolean);
    const has = STOCK_FILTERS.find(f => f.k === stockFilter).has;
    const list = books.filter(b => b.eds.some(has) && words.every(w => b.search.includes(w)));
    $("#stockFilters").innerHTML = STOCK_FILTERS.map(f => `<button class="chip ${f.k === stockFilter ? "is-active" : ""}" data-filter="${f.k}" aria-pressed="${f.k === stockFilter}">${f.n}${f.k ? ` <small>${editionsWith(f.has)}</small>` : ""}</button>`).join("");
    $("#stockCount").textContent = list.length ? plural(list.length, "livro", "livros") : "Nenhum livro encontrado.";
    $("#bookList").innerHTML = list.slice(0, limit).map(b => `<li class="book-row">
        <div><h2>${esc(b.t)}</h2><p>${esc(b.a)}</p></div>
        <div class="editions">${b.eds.map(e => editionHTML(b, e)).join("")}</div>
      </li>`).join("");
    $("#more").hidden = list.length <= limit;
    $("#low").textContent = editionsWith(isLow);
  }

  // mudanças vindas do banco: compras na loja, este painel ou o de outra pessoa
  function updateEditions(rows) {
    const changed = [];
    rows.forEach(r => {
      const e = books.find(b => b.id === r.book_id)?.eds.find(x => x.k === r.kind);
      if (!e || (e.stock === r.stock && e.price === r.price_cents)) return;
      e.stock = r.stock; e.price = r.price_cents;
      changed.push(r);
    });
    if (!changed.length) return;
    keepFocus(drawBooks);
    changed.forEach(r => $(`#bookList [data-book="${r.book_id}"][data-kind="${r.kind}"]`)?.classList.add("is-updated"));
    if (editing && changed.some(r => r.book_id === editing.b.id && r.kind === editing.e.k)) { drawResult(); loadMoves(); }
    refresh(); // o estoque muda quando há compra ou cancelamento
  }

  /* ---------------- Mudar uma edição ---------------- */
  const editor = $("#editor");
  let editing = null; // { b: livro, e: edição, shown: o preço mostrado ao abrir }
  const MAX = 50, PRICE_MIN = 1000, PRICE_MAX = 50000;

  // vazio vale zero; NaN se não for um número inteiro
  const delta = () => { const t = $("#edDelta").value.trim().replace("−", "-"); return t === "" ? 0 : /^[+-]?\d{1,2}$/.test(t) ? Number(t) : NaN; };
  const price = () => { const t = $("#edPrice").value.trim().replace(/^R\$\s*/, ""); return /^\d{1,3}([.,]\d{1,2})?$/.test(t) ? Math.round(Number(t.replace(",", ".")) * 100) : NaN; };
  const signed = n => n > 0 ? `+${n}` : String(n).replace("-", "−");

  function drawResult() {
    const { e } = editing, d = delta(), next = e.stock + d;
    $("#edResult").textContent = !d ? `Em estoque: ${e.stock}` : next < 0 || next > MAX ? `Em estoque: ${e.stock}. O total precisa ficar entre 0 e ${MAX}.` : `Em estoque: ${e.stock} → vai ficar com ${next}`;
  }
  const setError = text => { $("#edError").textContent = text; $("#edError").hidden = !text; };

  function openEditor(btn) {
    const b = books.find(x => x.id === btn.dataset.book), e = b.eds.find(x => x.k === btn.dataset.kind);
    editing = { b, e, shown: e.price };
    $("#edTitle").textContent = b.t;
    $("#edKind").textContent = `${b.a} · ${e.n}`;
    $("#edDelta").value = "";
    $("#edDelta").placeholder = "0";
    $("#edPrice").value = (e.price / 100).toFixed(2).replace(".", ",");
    setError(""); drawResult();
    $("#edMoves").innerHTML = "";
    editor.showModal();
    $("#edDelta").focus();
    loadMoves();
  }
  const REASONS = { reserva: "Compra", devolucao: "Compra cancelada", ajuste: "Mudança no painel", reinicio: "Volta ao início da demonstração" };
  async function loadMoves() {
    const { b, e } = editing;
    let html;
    try {
      const moves = await call("panel_edition_history", { p_book: b.id, p_kind: e.k });
      html = moves.map(m => `<li><span>${REASONS[m.reason]}${m.order ? ` · pedido ${esc(m.order)}` : ""}<small>${when(m.at)}</small></span><b>${m.before} → ${m.after}</b></li>`).join("") || "<li>Nenhuma mudança ainda.</li>";
    } catch (err) { html = "<li>Não foi possível carregar.</li>"; }
    if (editing?.e === e) $("#edMoves").innerHTML = html;
  }

  $("#edForm").addEventListener("submit", async ev => {
    ev.preventDefault();
    const { b, e, shown } = editing, d = delta(), p = price(), next = e.stock + d;
    const wrong = (text, field) => { setError(text); field.focus(); };
    const stillOpen = () => editing?.e === e; // a caixa pode ter sido fechada, ou aberta em outro livro
    if (Number.isNaN(d)) return wrong("Escreva só o número de unidades: 5 para somar, -2 para tirar.", $("#edDelta"));
    if (d && (next < 0 || next > MAX)) return wrong(`Há ${e.stock} em estoque. O total precisa ficar entre 0 e ${MAX}.`, $("#edDelta"));
    if (Number.isNaN(p) || p < PRICE_MIN || p > PRICE_MAX) return wrong("Escreva um preço de 10 a 500 reais, como 49,90.", $("#edPrice"));
    const newPrice = p === shown ? null : p; // campo intocado: não desfaz um preço que outra pessoa acabou de mudar
    if (!d && newPrice === null) { editor.close(); return; }
    setError("");
    $("#edSave").disabled = true;
    try {
      const res = await call("panel_edit_edition", { p_book: b.id, p_kind: e.k, p_delta: d, p_price: newPrice });
      const row = [{ book_id: b.id, kind: e.k, stock: res.stock, price_cents: res.price_cents }];
      if (res.ok) {
        if (stillOpen()) editor.close();
        toast(`${b.t} (${e.n.toLowerCase()}): ${[d ? `${signed(d)}, agora ${res.stock}` : "", newPrice === null ? "" : brl(newPrice)].filter(Boolean).join(" · ")}`);
      }
      updateEditions(row);
      if (!res.ok && stillOpen()) wrong("O estoque mudou enquanto você editava. Confira o número e salve de novo.", $("#edDelta"));
    } catch (err) {
      console.warn(`Painel: ${err.message}`);
      stillOpen() ? setError(err.limit || "Não foi possível salvar. Tente de novo daqui a pouco.") : failed(err);
    }
    $("#edSave").disabled = false;
  });
  $$("[data-step]", editor).forEach(btn => btn.addEventListener("click", () => {
    const next = (delta() || 0) + Number(btn.dataset.step), total = editing.e.stock + next;
    if (total < 0 || total > MAX) return;
    $("#edDelta").value = next ? signed(next) : "";
    drawResult();
  }));
  $("#edDelta").addEventListener("input", drawResult);
  $("#edClose").addEventListener("click", () => editor.close());
  editor.addEventListener("click", e => { if (e.target === editor) editor.close(); }); // clique fora da caixa
  editor.addEventListener("close", () => {
    const { b, e } = editing;
    editing = null;
    $(`#bookList [data-book="${b.id}"][data-kind="${e.k}"]`)?.focus({ preventScroll: true });
  });

  /* ---------------- Navegação e avisos ---------------- */
  function route() {
    const stock = location.hash === "#estoque";
    $("#orders").hidden = stock; $("#stock").hidden = !stock;
    $$(".panel__tabs .tab").forEach(t => {
      const on = (t.hash === "#estoque") === stock;
      t.classList.toggle("is-active", on);
      on ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current");
    });
  }
  addEventListener("hashchange", route);
  $$("[data-show]").forEach(a => a.addEventListener("click", () => {
    if (a.hash === "#estoque") { stockFilter = a.dataset.show; limit = PAGE; $("#find").value = ""; drawBooks(); }
    else { orderFilter = a.dataset.show; drawOrders(); }
  }));
  $("#orderFilters").addEventListener("click", e => { const c = e.target.closest("[data-filter]"); if (c) { orderFilter = c.dataset.filter; keepFocus(drawOrders); } });
  $("#stockFilters").addEventListener("click", e => { const c = e.target.closest("[data-filter]"); if (c) { stockFilter = c.dataset.filter; limit = PAGE; keepFocus(drawBooks); } });
  $("#orderList").addEventListener("click", e => { const b = e.target.closest("[data-move]"); if (b) moveOrder(b); });
  $("#bookList").addEventListener("click", e => { const b = e.target.closest("[data-book]"); if (b) openEditor(b); });
  $("#find").addEventListener("input", () => { limit = PAGE; drawBooks(); });
  $("#more").addEventListener("click", () => {
    const from = limit; limit += PAGE; drawBooks();
    $$(".book-row")[from]?.querySelector("button").focus({ preventScroll: true });
  });

  function failed(e) {
    console.warn(`Painel: ${e.message}`);
    toast(e.limit || "O painel não respondeu. Tente de novo daqui a pouco.", "quill");
  }

  /* ---------------- Início ---------------- */
  let timer;
  // consulta de rotina: se falhar, a tela fica como está até a próxima
  async function refresh() {
    clearTimeout(timer);
    $("#resetAt").textContent = nextReset();
    try { if (!document.hidden) await loadOrders(); } catch (e) { console.warn(`Painel: ${e.message}`); }
    clearTimeout(timer);
    timer = setTimeout(refresh, REFRESH);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("#panel").hidden) refresh(); });

  async function start() {
    const focus = document.activeElement !== document.body; // entrou pelo botão, que vai sair da tela
    $("#gate").hidden = true;
    $("#state").innerHTML = "<p>Abrindo o painel…</p>";
    try {
      const catalog = await Catalog.load();
      if (!catalog.online) throw new Error("banco indisponível");
      books = catalog.books.map(b => ({ id: b.id, t: b.t, a: b.a, eds: b.eds, search: norm(`${b.t} ${b.a}`) }));
      await loadOrders();
      drawBooks(); route();
      $("#state").innerHTML = ""; $("#panel").hidden = false;
      $("#resetAt").textContent = nextReset();
      if (focus) $("#content").focus({ preventScroll: true });
      Live.watchEditions(updateEditions);
      timer = setTimeout(refresh, REFRESH);
    } catch (e) {
      console.warn(`Painel: ${e.message}`);
      $("#state").innerHTML = `${icon("quill")}<p>O painel não respondeu. Confira a internet e tente de novo.</p><button class="btn btn--gold" id="retry">Tentar de novo</button>`;
      $("#retry").addEventListener("click", start);
      if (focus) $("#retry").focus();
    }
  }
  // na primeira vez, a pessoa escolhe entrar; depois, o painel abre direto
  $("#enter").addEventListener("click", start);
  Visitor.known() ? start() : $("#gate").hidden = false;
})();
