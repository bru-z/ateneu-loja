/* =========================================================
   ATENEU & CIA. — Interações e animações
   ========================================================= */
(async () => {
  "use strict";

  const { $, $$, brl, esc, icon, sumsHTML, stockLabel, toast, keepFocus, store, tabStore, shop } = Comum;
  const { norm } = Catalog;
  setTimeout(() => $("#preloader").classList.add("done"), 6000); // segurança: a abertura sai mesmo se algo falhar
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(pointer: fine)").matches;
  const phone = matchMedia("(max-width: 600px)"); // mesmo limite do CSS
  const yearLabel = y => y < 0 ? `c. ${-y} a.C.` : y < 1500 ? `c. ${y}` : String(y);
  const opens = b => `role="button" tabindex="0" aria-label="Abrir a ficha de ${esc(b.t)}"`;
  const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  /* ---------------- Livros ---------------- */
  // do banco ou, sem ele, de js/data.js; enquanto isso, a tela de abertura continua
  const [{ books: BOOKS, freeShipping: FREE_SHIPPING, shipping: SHIPPING, maxPerItem: MAX_PER_ITEM, online }, reserved] = await Promise.all([Catalog.load(), Checkout.reserved()]);
  const shelf = new Map(BOOKS.map(b => [b.id, b]));
  const byId = id => shelf.get(id);
  const editionOf = i => byId(i.id)?.eds.find(e => e.k === i.ed); // i: item da sacola
  // o que está reservado em um pedido ainda não pago desta pessoa continua disponível para ela
  const mine = new Map(online ? reserved.map(r => [editionOf({ id: r.book, ed: r.ed }), r.qty]).filter(([e]) => e) : []);
  mine.forEach((qty, e) => { e.stock += qty; });
  const works = n => `${n} ${n === 1 ? "obra" : "obras"}`;
  const SOLD_OUT = `<span class="sold-out">Esgotado</span>`;

  /* ---------------- Capa gerada ---------------- */
  function cover(b, cls = "") {
    const g = b.g[0];
    const pals = COVER[g];
    const pal = pals[b.h % pals.length];
    const ink = pal[2] || "#d8b56d";
    const len = b.t.length;
    const longest = Math.max(...b.t.split(/\s+/).map(w => w.length));
    const tcls = (len > 26 || longest >= 12) ? "xl" : (len > 15 || longest >= 10) ? "l" : len < 9 ? "s" : "";
    return `<div class="book3d ${cls}" style="--c1:${pal[0]};--c2:${pal[1]};--ink:${ink}">
      <div class="book3d__cover pat-${(b.h >> 3) % 4} ${pal[2] ? "is-light" : ""}">
        <div class="cv-frame">
          <svg class="cv-emblem" viewBox="0 0 24 24" aria-hidden="true">${ICONS[GENRES[g].icon]}</svg>
          <span class="cv-title ${tcls}">${esc(b.t)}</span>
          <span class="cv-rule"></span>
          <span class="cv-author">${esc(b.a)}</span>
        </div>
        <span class="cv-house">Ateneu</span>
      </div>
    </div>`;
  }

  /* ---------------- Estado ---------------- */
  const state = { q: "", genre: "", origin: "", era: "", collection: "", author: "", sort: "rel", limit: 20 };
  // o que está salvo pode ser antigo ou estar danificado: só entra o que faz sentido
  const savedList = k => { const v = store.get(k, []); return Array.isArray(v) ? v : []; };
  let cart, wish = new Set(savedList("ateneu-wish").filter(Boolean));
  // livro ou edição que saiu de linha é descartado; se foi o banco que falhou, fica guardado para a próxima visita
  const waiting = { cart: [], wish: online ? [] : [...wish].filter(id => !byId(id)) };
  wish = new Set([...wish].filter(byId));
  function readCart() {
    const all = savedList("ateneu-cart").map(i => ({ id: i?.id, ed: i?.ed, qty: i?.qty }))
      .filter(i => i.id && EDITIONS.some(e => e.k === i.ed) && Number.isInteger(i.qty) && i.qty > 0);
    cart = all.filter(editionOf);
    waiting.cart = online ? [] : all.filter(i => !editionOf(i));
  }
  readCart();
  const storeCart = () => store.set("ateneu-cart", [...cart, ...waiting.cart]);
  const storeWish = () => store.set("ateneu-wish", [...wish, ...waiting.wish]);
  storeCart(); storeWish();

  /* ---------------- Tema ---------------- */
  const root = document.documentElement;

  // no celular, o botão de tema fica no menu e a busca ocupa o lugar dele no topo
  [$("#themeBtn"), $("#themeBtnMenu")].forEach(btn => btn.addEventListener("click", e => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => { root.dataset.theme = next; store.set("ateneu-theme", next); };
    if (!document.startViewTransition || reduceMotion) { apply(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(apply).ready.then(() => {
      root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] },
        { duration: 900, easing: "cubic-bezier(.22,.8,.24,1)", pseudoElement: "::view-transition-new(root)" });
    });
    toast(next === "dark" ? "Velas acesas — Dark Academia" : "Janelas abertas — Light Academia", next === "dark" ? "candle" : "sun");
  }));

  /* ---------------- Ordem das seções ---------------- */
  // no celular, o livro do mês vem depois do acervo, para os livros aparecerem mais cedo
  const featuredSection = $("#destaque");
  const placeFeatured = () => { if (featuredSection.isConnected) $("#acervo")[phone.matches ? "after" : "before"](featuredSection); };
  if (phone.matches) placeFeatured();
  phone.addEventListener("change", placeFeatured);

  /* ---------------- Preloader ---------------- */
  const hidePreloader = () => setTimeout(() => $("#preloader").classList.add("done"), reduceMotion ? 0 : 900);
  if (document.readyState === "complete") hidePreloader(); else addEventListener("load", hidePreloader);

  /* ---------------- Numerais das seções ---------------- */
  $$(".sec-num").forEach(el => { el.innerHTML = `<span>${el.textContent}</span>`; });

  /* ---------------- Hero ---------------- */
  (function heroTitle() {
    const h = $("#heroTitle");
    let i = 0;
    const wrap = node => node.textContent.split(/(\s+)/).filter(Boolean).map(w => /^\s+$/.test(w) ? w : `<span class="w"><span style="--i:${i++}">${w}</span></span>`).join("");
    const em = h.querySelector("em");
    const first = h.firstChild.textContent;
    h.innerHTML = wrap({ textContent: first }) + `<em>${wrap(em)}</em>`;
  })();

  const authorsCount = new Set(BOOKS.map(b => b.a).filter(a => a !== "Anônimo")).size;
  const nationsCount = new Set(BOOKS.map(b => b.o)).size;
  $("#statBooks").dataset.count = BOOKS.length;
  $("#statAuthors").dataset.count = authorsCount;
  $("#statNations").dataset.count = nationsCount;

  /* Livros do hero: sorteados a cada visita e trocados de tempos em tempos */
  const HERO_SLOTS = [
    { x: 6, y: 30, ry: 24, rz: -8 },
    { x: 58, y: 18, ry: -22, rz: 7 },
    { x: 33, y: 40, ry: -8, rz: -2 },
    { x: 8, y: 2, ry: 18, rz: 10 },
    { x: 60, y: 54, ry: -16, rz: -9 }
  ].slice(0, BOOKS.length);
  const heroShown = [];
  let heroAvoid = savedList("ateneu-hero"); // não repete a estante da última visita
  // sorteia um livro fora da estante, de preferência de outro gênero e de outra nação
  function heroPick(slot = -1) {
    const others = heroShown.filter((id, i) => id != null && i !== slot).map(byId);
    const free = BOOKS.filter(b => !heroShown.includes(b.id)), fresh = free.filter(b => !heroAvoid.includes(b.id));
    const pool = shuffle(fresh.length ? fresh : free);
    return pool.find(b => !others.some(o => o.g[0] === b.g[0] || o.o === b.o))
      || pool.find(b => !others.some(o => o.g[0] === b.g[0]))
      || pool[0];
  }
  HERO_SLOTS.forEach((_, i) => { heroShown[i] = heroPick().id; });
  heroAvoid = [];
  store.set("ateneu-hero", heroShown);

  $("#heroBooks").innerHTML = HERO_SLOTS.map((p, i) => {
    const b = byId(heroShown[i]);
    return `<div class="hero__book" ${opens(b)} data-id="${b.id}" style="left:${p.x}%;top:${p.y}%;--i:${i};--ry:${p.ry}deg;--rz:${p.rz}deg;z-index:${i === 2 ? 5 : i}">${cover(b)}</div>`;
  }).join("");
  $$(".hero__book").forEach(el => el.addEventListener("click", () => openBook(el.dataset.id)));

  // de tempos em tempos (a cada 20 s), um livro gira para fora e outro clássico entra no lugar
  (function heroRotate() {
    if (reduceMotion || BOOKS.length <= HERO_SLOTS.length) return;
    let visible = true, order = [], busy = false;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe($(".hero"));
    setInterval(() => {
      if (!visible || document.hidden || busy) return;
      if (!order.length) order = shuffle(HERO_SLOTS.map((_, i) => i));
      const i = order.pop();
      const el = $$(".hero__book")[i];
      if (el.matches(":hover, :focus-visible")) return;
      const b = heroPick(i);
      busy = true;
      el.classList.add("is-out");
      setTimeout(() => {
        heroShown[i] = b.id;
        store.set("ateneu-hero", heroShown);
        el.dataset.id = b.id;
        el.setAttribute("aria-label", `Abrir a ficha de ${b.t}`);
        const parallax = el.querySelector(".book3d").style.cssText;
        el.innerHTML = cover(b);
        el.querySelector(".book3d").style.cssText = parallax;
        void el.offsetWidth; // fixa o estado "fechado" antes de abrir o novo livro
        el.classList.remove("is-out");
        setTimeout(() => { busy = false; }, 900);
      }, 750);
    }, 20000);
  })();

  // parallax suave dos livros do hero
  if (finePointer && !reduceMotion) {
    const art = $("#heroArt");
    $(".hero").addEventListener("pointermove", e => {
      const r = art.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / r.width;
      const dy = (e.clientY - (r.top + r.height / 2)) / r.height;
      $$(".hero__book .book3d").forEach((b, i) => {
        const f = (i + 1) * 6;
        b.style.setProperty("--px", `${dx * f}px`);
        b.style.setProperty("--py", `${dy * f}px`);
      });
    });
  }

  /* ---------------- Partículas (poeira / brasas) ---------------- */
  (function dust() {
    const c = $("#dust");
    if (!c || reduceMotion) return;
    const ctx = c.getContext("2d");
    let W, H, parts = [], running = true, dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
      W = c.clientWidth; H = c.clientHeight;
      c.width = W * dpr; c.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(90, W * H / 14000));
      parts = Array.from({ length: n }, () => spawn(true));
    };
    const spawn = (anywhere) => ({
      x: Math.random() * W, y: anywhere ? Math.random() * H : H + 10,
      r: Math.random() * 1.8 + .4, vy: -(Math.random() * .35 + .08), vx: (Math.random() - .5) * .2,
      a: Math.random() * .6 + .2, ph: Math.random() * Math.PI * 2
    });
    const tick = t => {
      if (!running) return;
      ctx.clearRect(0, 0, W, H);
      const dark = root.dataset.theme === "dark";
      const col = dark ? "231,190,120" : "120,85,45";
      for (const p of parts) {
        p.x += p.vx + Math.sin(t / 2000 + p.ph) * .15; p.y += p.vy;
        if (p.y < -10) Object.assign(p, spawn(false));
        const fl = dark ? (.6 + .4 * Math.sin(t / 300 + p.ph)) : 1;
        ctx.beginPath();
        ctx.fillStyle = `rgba(${col},${p.a * fl * (dark ? 1 : .55)})`;
        if (dark) { ctx.shadowBlur = 8; ctx.shadowColor = `rgba(${col},.8)`; } else ctx.shadowBlur = 0;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      requestAnimationFrame(tick);
    };
    resize(); addEventListener("resize", resize);
    new IntersectionObserver(([e]) => { const was = running; running = e.isIntersecting; if (running && !was) requestAnimationFrame(tick); }).observe(c);
    requestAnimationFrame(tick);
  })();

  /* ---------------- Brilho de vela que segue o cursor ---------------- */
  if (finePointer && !reduceMotion) {
    const g = $("#glow");
    let gx = innerWidth / 2, gy = innerHeight / 2, tx = gx, ty = gy;
    addEventListener("pointermove", e => { tx = e.clientX; ty = e.clientY; });
    (function loop() { gx += (tx - gx) * .12; gy += (ty - gy) * .12; g.style.transform = `translate(${gx}px,${gy}px)`; requestAnimationFrame(loop); })();
  }

  /* ---------------- Marquee ---------------- */
  const mq = QUOTES.map(([q, a]) => `<span class="marquee__item">“${esc(q)}” <cite>${esc(a)}</cite></span>`).join("");
  $("#marquee").innerHTML = mq + mq;

  /* ---------------- Coleções ---------------- */
  $("#collections").innerHTML = COLLECTIONS.filter(c => BOOKS.some(c.test)).map((c, i) => {
    const books = BOOKS.filter(c.test);
    const picks = [books[1] || books[0], books[0], books[2] || books[0]];
    return `<button class="coll reveal" style="--d:${(i % 4) * .08}s" data-col="${c.k}">
      <span class="coll__num">${c.num}</span>
      <h3>${c.n}</h3>
      <p>${c.desc}</p>
      <span class="coll__count">${works(books.length)} ${icon("arrow")}</span>
      <div class="coll__books">${picks.map(b => `<div class="mini">${cover(b)}</div>`).join("")}</div>
    </button>`;
  }).join("");
  $$("[data-col]").forEach(el => el.addEventListener("click", e => {
    e.preventDefault();
    resetFilters(false);
    state.collection = el.dataset.col;
    applyAndScroll();
  }));

  // carrossel do celular: pelo teclado, o encaixe da rolagem deixaria o cartão focado cortado
  $("#collections").addEventListener("focusin", e => {
    if (phone.matches && e.target.matches(":focus-visible")) e.target.scrollIntoView({ block: "nearest", inline: "start" });
  });

  // inclinação 3D nos cartões de coleção
  if (finePointer && !reduceMotion) {
    $$(".coll").forEach(card => {
      card.addEventListener("pointermove", e => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        card.style.transform = `perspective(900px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg) translateY(-6px)`;
      });
      card.addEventListener("pointerleave", () => { card.style.transform = ""; });
    });
  }

  /* ---------------- Livro do mês ---------------- */
  // o texto da seção fala deste livro: se ele sair da lista, a seção sai junto
  (function bookOfTheMonth() {
    const b = byId("o-morro-dos-ventos-uivantes");
    if (!b) { featuredSection.remove(); return; }
    $("#featuredArt").innerHTML = cover(b);
    $("#featuredTitle").textContent = b.t;
    $("#featuredAuthor").textContent = `${b.a} · ${yearLabel(b.y)}`;
    drawFeatured();
    $("#featuredAdd").addEventListener("click", e => addToCart(b.id, b.main.k, e.currentTarget));
    $("#featuredMore").addEventListener("click", () => openBook(b.id));
    dragBook();
  })();
  function drawFeatured() {
    const b = byId("o-morro-dos-ventos-uivantes");
    $("#featuredPrice").textContent = brl(b.price);
    $("#featuredAdd").hidden = !b.stock;
    $("#featuredSoldOut").hidden = b.stock;
  }
  function dragBook() {
    const art = $("#featuredArt"), bk = art.querySelector(".book3d");
    let rx = 6, ry = -24, drag = false, sx = 0, sy = 0, bx = 0, by = 0;
    const set = () => { bk.style.transform = `rotateY(${ry}deg) rotateX(${rx}deg)`; };
    bk.addEventListener("pointerdown", e => { drag = true; sx = e.clientX; sy = e.clientY; bx = ry; by = rx; bk.setPointerCapture(e.pointerId); bk.style.transition = "none"; bk.style.cursor = "grabbing"; });
    bk.addEventListener("pointermove", e => { if (!drag) return; ry = bx + (e.clientX - sx) * .5; rx = Math.max(-25, Math.min(25, by - (e.clientY - sy) * .3)); set(); });
    const end = () => { if (!drag) return; drag = false; bk.style.transition = ""; bk.style.cursor = ""; ry = -24; rx = 6; set(); };
    bk.addEventListener("pointerup", end); bk.addEventListener("pointercancel", end);
  }

  /* ---------------- Filtros ---------------- */
  const genreCounts = {};
  BOOKS.forEach(b => b.g.forEach(g => genreCounts[g] = (genreCounts[g] || 0) + 1));
  $("#chips").innerHTML = `<button class="chip is-active" data-genre="">Todos <small>${BOOKS.length}</small></button>` +
    Object.entries(GENRES).filter(([k]) => genreCounts[k]).map(([k, g]) =>
      `<button class="chip" data-genre="${k}"><svg viewBox="0 0 24 24">${ICONS[g.icon]}</svg>${g.label} <small>${genreCounts[k]}</small></button>`).join("");
  $$("#chips .chip").forEach(ch => ch.addEventListener("click", () => { state.genre = ch.dataset.genre; state.limit = 20; render(); }));

  const origins = {};
  BOOKS.forEach(b => origins[b.o] = (origins[b.o] || 0) + 1);
  $("#fOrigin").insertAdjacentHTML("beforeend", Object.entries(origins).sort((a, b) => b[1] - a[1]).map(([o, n]) => `<option value="${esc(o)}">${esc(o)} (${n})</option>`).join(""));
  const eras = ERAS.filter(e => BOOKS.some(b => b.era === e.k));
  $("#fEra").insertAdjacentHTML("beforeend", eras.map(e => `<option value="${e.k}">${e.n}</option>`).join(""));

  let qTimer;
  $("#q").addEventListener("input", e => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value.trim(); state.limit = 20; render(); }, 160); });
  $("#fOrigin").addEventListener("change", e => { state.origin = e.target.value; state.limit = 20; render(); });
  $("#fEra").addEventListener("change", e => { state.era = e.target.value; state.limit = 20; render(); });
  $("#fSort").addEventListener("change", e => { state.sort = e.target.value; render(); });
  $("#loadMore").addEventListener("click", () => { const prev = state.limit; state.limit += 20; render(prev); });
  $("#clearAll").addEventListener("click", () => resetFilters(true));
  $("#surprise").addEventListener("click", () => { const list = filtered(); const pool = list.length ? list : BOOKS; openBook(pool[Math.floor(Math.random() * pool.length)].id); });

  function resetFilters(doRender) {
    Object.assign(state, { q: "", genre: "", origin: "", era: "", collection: "", author: "", limit: 20 });
    $("#q").value = ""; $("#fOrigin").value = ""; $("#fEra").value = "";
    if (doRender) render();
  }
  function applyAndScroll() {
    state.limit = 20; render();
    $("#resultCount").focus({ preventScroll: true }); // o Tab continua a partir dos livros filtrados
    $("#acervo").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  }

  function filtered() {
    const q = norm(state.q);
    const col = COLLECTIONS.find(c => c.k === state.collection);
    let list = BOOKS.filter(b =>
      (!state.genre || b.g.includes(state.genre)) &&
      (!state.origin || b.o === state.origin) &&
      (!state.era || b.era === state.era) &&
      (!col || col.test(b)) &&
      (!state.author || b.a === state.author) &&
      (!q || norm(`${b.t} ${b.a} ${b.o} ${b.g.map(g => GENRES[g].label).join(" ")}`).includes(q))
    );
    const s = {
      rel: (a, b) => b.best - a.best, // no empate, vale a ordem da lista
      az: (a, b) => a.t.localeCompare(b.t, "pt"),
      old: (a, b) => a.y - b.y,
      new: (a, b) => b.y - a.y,
      cheap: (a, b) => a.price - b.price,
      exp: (a, b) => b.price - a.price
    }[state.sort];
    return list.sort(s);
  }

  // sem brochura em estoque, o preço e o botão são os da próxima edição: o cartão precisa dizer qual
  const mainLabel = b => b.stock && b.main.k !== EDITIONS[0].k ? `<small>${b.main.n}</small>` : "";
  const cardName = b => `${b.t}, de ${b.a}${b.stock ? "" : ", esgotado"}`;
  const cardFoot = b => `<span class="price">${brl(b.price)}${mainLabel(b)}</span>
          ${b.stock ? `<button class="add-mini" data-add="${b.id}">${icon("plus")} Sacola</button>` : SOLD_OUT}`;
  function cardHTML(b, k) {
    const badge = b.best ? "Mais vendido" : b.y < 1500 ? "Medieval" : b.p >= 900 ? "Edição integral" : "";
    return `<article class="bcard" data-id="${b.id}" style="--k:${k}" tabindex="0" aria-label="${esc(cardName(b))}">
      <div class="bcard__cover">
        ${badge ? `<span class="bcard__badge">${badge}</span>` : ""}
        <button class="bcard__wish ${wish.has(b.id) ? "on" : ""}" data-wish="${b.id}" aria-label="Favoritar">${icon("heart")}</button>
        ${cover(b)}
      </div>
      <div class="bcard__body">
        <p class="bcard__meta">${yearLabel(b.y)} · ${esc(b.o)}</p>
        <h3 class="bcard__title">${esc(b.t)}</h3>
        <p class="bcard__author">${esc(b.a)}</p>
        <div class="bcard__foot">${cardFoot(b)}</div>
      </div>
    </article>`;
  }

  function render(prevLimit = 0) {
    const list = filtered();
    const shown = list.slice(0, state.limit);
    const grid = $("#grid");
    if (prevLimit) {
      grid.insertAdjacentHTML("beforeend", list.slice(prevLimit, state.limit).map((b, i) => cardHTML(b, i)).join(""));
    } else {
      grid.innerHTML = shown.map((b, i) => cardHTML(b, Math.min(i, 12))).join("");
    }
    $("#empty").hidden = list.length > 0;
    $(".more-wrap").hidden = list.length <= state.limit;
    $("#resultCount").innerHTML = list.length
      ? `Exibindo <strong>${Math.min(state.limit, list.length)}</strong> de <strong>${list.length}</strong> obras`
      : "";
    $$("#chips .chip").forEach(c => c.classList.toggle("is-active", c.dataset.genre === state.genre));

    // filtros ativos
    const af = [];
    const col = COLLECTIONS.find(c => c.k === state.collection);
    if (col) af.push(["collection", `Coleção: ${col.n}`]);
    if (state.author) af.push(["author", `Autor: ${state.author}`]);
    if (state.genre) af.push(["genre", GENRES[state.genre].label]);
    if (state.origin) af.push(["origin", state.origin]);
    if (state.era) af.push(["era", ERAS.find(e => e.k === state.era).n]);
    if (state.q) af.push(["q", `“${state.q}”`]);
    $("#activeFilters").innerHTML = af.map(([k, l]) => `<span class="af">${esc(l)}<button data-rm="${k}" aria-label="Remover filtro">${icon("close")}</button></span>`).join("");
    $$("#activeFilters [data-rm]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.rm; state[k] = "";
      if (k === "q") $("#q").value = ""; if (k === "origin") $("#fOrigin").value = ""; if (k === "era") $("#fEra").value = "";
      state.limit = 20; render();
    }));
  }

  // delegação de eventos na grade
  $("#grid").addEventListener("click", e => {
    const w = e.target.closest("[data-wish]");
    if (w) { e.stopPropagation(); toggleWish(w.dataset.wish); return; }
    const a = e.target.closest("[data-add]");
    if (a) { e.stopPropagation(); addToCart(a.dataset.add, byId(a.dataset.add).main.k, a); return; }
    const card = e.target.closest(".bcard");
    if (card) openBook(card.dataset.id);
  });
  $("#grid").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("bcard")) { e.preventDefault(); openBook(e.target.dataset.id); }
  });

  /* ---------------- Autores ---------------- */
  $("#authors").innerHTML = AUTHORS.filter(a => BOOKS.some(b => b.a === a.n)).map((a, i) => {
    const parts = a.n.split(" ");
    const ini = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0][0];
    const n = BOOKS.filter(b => b.a === a.n).length;
    const ring = `${a.n} · ${a.d} · ${a.o} · `;
    return `<article class="author reveal" style="--d:${Math.min(i, 4) * .08}s">
      <div class="medal" data-author="${esc(a.n)}" title="Ver obras de ${esc(a.n)}">
        <svg class="medal__ring" viewBox="0 0 150 150" aria-hidden="true">
          <defs><path id="ring${i}" d="M75 75m-62 0a62 62 0 1 1 124 0a62 62 0 1 1-124 0"/></defs>
          <text><textPath href="#ring${i}" textLength="385">${esc(ring.toUpperCase())}</textPath></text>
        </svg>
        <div class="medal__face">${ini}</div>
      </div>
      <h3>${esc(a.n)}</h3>
      <p class="author__dates">${a.d} · ${a.o}</p>
      <blockquote>“${esc(a.q)}”<small>${esc(a.src)}</small></blockquote>
      <button class="btn btn--ghost btn--sm" data-author="${esc(a.n)}">${works(n)} no acervo</button>
    </article>`;
  }).join("");
  $$("#authors [data-author]").forEach(el => el.addEventListener("click", () => {
    if (authorsDragged) return;
    resetFilters(false); state.author = el.dataset.author; applyAndScroll();
  }));
  // arrastar para rolar
  let authorsDragged = false;
  (function dragScroll() {
    const tr = $("#authors");
    let down = false, sx = 0, sl = 0;
    tr.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") return; down = true; authorsDragged = false; sx = e.clientX; sl = tr.scrollLeft; });
    addEventListener("pointermove", e => {
      if (!down) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 5) { authorsDragged = true; tr.classList.add("dragging"); }
      tr.scrollLeft = sl - dx;
    });
    addEventListener("pointerup", () => { down = false; tr.classList.remove("dragging"); setTimeout(() => authorsDragged = false, 0); });
  })();

  /* ---------------- Linha do tempo ---------------- */
  $("#timeline").insertAdjacentHTML("beforeend", eras.map(e => {
    const list = BOOKS.filter(b => b.era === e.k);
    const sample = shuffle(list.filter(b => b.best || b.p > 100)).slice(0, 4);
    return `<div class="tl-item reveal">
      <p class="tl-date">${e.d}</p>
      <h3>${e.n}</h3>
      <p>${e.txt}</p>
      <div class="tl-works">${sample.map(b => `<button data-open="${b.id}">${esc(b.t)}</button>`).join("")}</div>
      <button class="tl-more" data-era="${e.k}">${list.length === 1 ? "Ver a obra" : `Ver as ${list.length} obras`} da época ${icon("arrow")}</button>
    </div>`;
  }).join(""));
  $$("#timeline [data-open]").forEach(b => b.addEventListener("click", () => openBook(b.dataset.open)));
  $$("#timeline [data-era]").forEach(b => b.addEventListener("click", () => {
    resetFilters(false); state.era = b.dataset.era; $("#fEra").value = state.era; applyAndScroll();
  }));

  /* ---------------- Oráculo ---------------- */
  const oracle = $("#oracle");
  let answers = [];
  function oracleIntro() {
    answers = [];
    oracle.innerHTML = `<div class="or-stage or-intro">
      <div class="or-orb"></div>
      <p>Sente-se. Acenda uma vela. O Oráculo do Ateneu conhece cada volume destas estantes — e talvez conheça você também.</p>
      <button class="btn btn--gold" id="orStart">Consultar o Oráculo ${icon("arrow")}</button>
    </div>`;
    $("#orStart").addEventListener("click", () => oracleStep(0));
  }
  function oracleStep(i) {
    const q = QUIZ[i];
    oracle.innerHTML = `<div class="or-stage">
      <div class="or-steps">${QUIZ.map((_, j) => `<i class="${j <= i ? "on" : ""}"></i>`).join("")}</div>
      <p class="eyebrow">Pergunta ${["I", "II", "III", "IV"][i]} de IV</p>
      <h3 class="or-q" tabindex="-1">${q.q}</h3>
      <div class="or-opts">${q.a.map((a, j) => `<button class="or-opt" data-j="${j}">${a.t}</button>`).join("")}</div>
    </div>`;
    $$(".or-opt", oracle).forEach(b => b.addEventListener("click", () => {
      answers[i] = q.a[+b.dataset.j];
      i + 1 < QUIZ.length ? oracleStep(i + 1) : oracleResult();
    }));
    $(".or-q", oracle).focus({ preventScroll: true });
  }
  function oracleResult() {
    const w = {}; let origin = null;
    answers.forEach(a => { if (a.w) for (const k in a.w) w[k] = (w[k] || 0) + a.w[k]; if ("o" in a) origin = a.o; });
    const inStock = BOOKS.filter(b => b.stock);
    const scored = (inStock.length ? inStock : BOOKS).map(b => ({
      b, s: b.g.reduce((s, g, idx) => s + (w[g] || 0) * (idx === 0 ? 1.2 : 1), 0) + (origin && b.o === origin ? 4 : 0) + Math.random() * 1.5
    })).sort((a, b) => b.s - a.s);
    const picks = [];
    for (const { b } of scored) { if (!picks.some(p => p.a === b.a)) picks.push(b); if (picks.length === 3) break; }
    const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
    const mood = top ? GENRES[top[0]].label.toLowerCase() : "clássicos";
    oracle.innerHTML = `<div class="or-stage or-result">
      <p class="eyebrow">O Oráculo revelou</p>
      <h3 class="or-mood" tabindex="-1">Sua alma pede ${mood}</h3>
      <p>Três volumes foram separados para você nas estantes do Ateneu.</p>
      <div class="or-picks">${picks.map((b, i) => `<div class="or-pick" ${opens(b)} style="--i:${i}" data-open="${b.id}">${cover(b)}<h4>${esc(b.t)}</h4><p>${esc(b.a)}</p></div>`).join("")}</div>
      <button class="btn btn--ghost" id="orAgain">Consultar novamente</button>
    </div>`;
    $$(".or-pick", oracle).forEach(p => p.addEventListener("click", () => openBook(p.dataset.open)));
    $("#orAgain").addEventListener("click", () => { oracleIntro(); $("#orStart").focus({ preventScroll: true }); });
    $(".or-mood", oracle).focus({ preventScroll: true });
  }
  oracleIntro();

  /* ---------------- Eventos ---------------- */
  const roman = n => [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]
    .reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, "");
  // um evento por vez, com pelo menos três dias entre eles
  const day = new Date();
  const nextDay = wd => { day.setDate(day.getDate() + 3); while (day.getDay() !== wd) day.setDate(day.getDate() + 1); };
  $("#events").innerHTML = EVENTS.map((e, i) => { nextDay(e.wd); return `<article class="event reveal" style="--d:${i * .1}s">
    <div class="event__date"><b>${String(day.getDate()).padStart(2, "0")}</b><span>${day.toLocaleDateString("pt-BR", { month: "short" }).slice(0, 3)} · ${roman(day.getFullYear())}</span></div>
    <h3>${e.t}</h3>
    <p>${e.desc}</p>
    <span class="event__time">${icon("clock")} ${e.h}</span>
    <button class="btn btn--ghost btn--sm" data-event="${esc(e.t)}">Reservar lugar</button>
  </article>`; }).join("");
  $$("[data-event]").forEach(b => b.addEventListener("click", () => {
    b.textContent = "Lugar reservado ✓"; b.disabled = true;
    toast(`Reserva simulada: ${b.dataset.event}`, "quill");
  }));

  /* ---------------- Gazeta ---------------- */
  $("#gazette").addEventListener("submit", e => {
    e.preventDefault();
    const seal = $(".seal");
    seal.classList.remove("stamped"); void seal.offsetWidth; seal.classList.add("stamped");
    const nome = e.target.nome.value.trim().split(" ")[0];
    toast(`Carta selada, ${nome}! (envio fictício)`, "quill");
    e.target.reset();
  });

  /* ---------------- Camadas: ficha, sacola e menu ---------------- */
  // a camada aberta prende o teclado e, ao fechar, devolve o foco a quem a abriu
  const openers = new Map();
  function setLayer(layer, open) {
    if (layer.classList.contains("open") === open) return;
    if (open) openers.set(layer, document.activeElement);
    layer.classList.toggle("open", open); layer.setAttribute("aria-hidden", String(!open));
    const front = [modal, drawer, mm].find(l => l.classList.contains("open")); // a ficha abre por cima da sacola
    [$(".skip"), nav, $("main"), $(".footer"), top, modal, drawer, mm].forEach(el => { el.inert = !!front && el !== front; });
    document.body.classList.toggle("locked", !!front);
    if (open) return;
    const back = openers.get(layer);
    (back && back.isConnected ? back : front ? $("button", front) : $("#cartBtn")).focus({ preventScroll: true });
  }
  // Enter e espaço nos livros que abrem a ficha
  addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[role=button]")) { e.preventDefault(); e.target.click(); }
  });

  /* ---------------- Modal do livro ---------------- */
  const modal = $("#modal");
  let shownBook = null; // o livro da ficha
  // edições, preço e botões. chosen: a edição marcada
  function drawOffer(b, chosen = b.main) {
    if (chosen.stock === 0) chosen = b.main;
    $("#mOffer").innerHTML = `${b.stock ? `<div class="editions" role="radiogroup" aria-label="Edição">
          ${b.eds.map(e => `<label class="edition"><input type="radio" name="ed" value="${e.k}" ${e === chosen ? "checked" : ""} ${e.stock === 0 ? "disabled" : ""}/><b>${e.n}</b><small>${e.d ? `${e.d} · ` : ""}${brl(e.price)}</small>${stockLabel(e.stock)}</label>`).join("")}
        </div>` : ""}
        <div class="mb__buy">
          <span class="price price--big" id="mPrice">${brl(chosen.price)}</span>
          ${b.stock ? `<button class="btn btn--gold" id="mAdd">${icon("bag")} Adicionar à sacola</button>` : SOLD_OUT}
          <button class="wish-toggle ${wish.has(b.id) ? "on" : ""}" id="mWish" aria-label="Favoritar">${icon("heart")}</button>
        </div>`;
    $$("input[name=ed]", modal).forEach(r => r.addEventListener("change", () => { $("#mPrice").textContent = brl(editionOf({ id: b.id, ed: r.value }).price); }));
    if (b.stock) $("#mAdd").addEventListener("click", e => addToCart(b.id, $("input[name=ed]:checked", modal).value, e.currentTarget));
    $("#mWish").addEventListener("click", e => { toggleWish(b.id); e.currentTarget.classList.toggle("on", wish.has(b.id)); });
  }
  function openBook(id) {
    const b = byId(id);
    if (!b) return;
    shownBook = b;
    const similar = BOOKS.filter(x => x.id !== b.id)
      .map(x => ({ x, s: x.g.filter(g => b.g.includes(g)).length * 2 + (x.o === b.o ? 1 : 0) + (x.era === b.era ? 1 : 0) + Math.random() }))
      .sort((p, q) => q.s - p.s).slice(0, 5).map(p => p.x);
    const stars = Math.round(+b.rating);
    $("#modalBody").innerHTML = `<div class="mb">
      <div class="mb__art">
        ${cover(b)}
        <div class="mb__rating">${Array.from({ length: 5 }, (_, i) => `<svg class="ic" style="opacity:${i < stars ? 1 : .25}"><use href="#i-star"/></svg>`).join("")}<span>${b.rating} · ${120 + (b.h % 900)} leitores</span></div>
      </div>
      <div class="mb__info">
        <div class="mb__tags">${b.g.map(g => `<button class="tag" data-g="${g}">${GENRES[g].label}</button>`).join("")}${b.vit ? `<button class="tag" data-c="vitorianos">Vitoriano</button>` : ""}</div>
        <h2 class="mb__title" id="mTitle">${esc(b.t)}</h2>
        <p class="mb__author">por <button data-a="${esc(b.a)}">${esc(b.a)}</button></p>
        <dl class="mb__facts">
          <div><dt>Publicação</dt><dd>${yearLabel(b.y)}</dd></div>
          <div><dt>Origem</dt><dd>${esc(b.o)}</dd></div>
          <div><dt>Páginas</dt><dd>${b.p}</dd></div>
        </dl>
        <p class="mb__syn">${esc(b.s)}</p>
        <div class="mb__offer" id="mOffer"></div>
      </div>
      <div class="mb__similar">
        <h4>Leitores desta obra também levaram</h4>
        <div class="sim-grid">${similar.map(s => `<div class="sim" ${opens(s)} data-open="${s.id}">${cover(s)}<p>${esc(s.t)}<br><small>${esc(s.a)}</small></p></div>`).join("")}</div>
      </div>
    </div>`;
    drawOffer(b);
    $$("[data-open]", modal).forEach(s => s.addEventListener("click", () => { $(".modal__panel").scrollTop = 0; openBook(s.dataset.open); }));
    // a ficha pode ter sido aberta pela sacola: fecha as duas para mostrar os livros
    const showOnly = (filter, value) => { closeModal(); closeDrawer(); resetFilters(false); state[filter] = value; applyAndScroll(); };
    $$("[data-g]", modal).forEach(t => t.addEventListener("click", () => showOnly("genre", t.dataset.g)));
    $$("[data-c]", modal).forEach(t => t.addEventListener("click", () => showOnly("collection", t.dataset.c)));
    $$("[data-a]", modal).forEach(t => t.addEventListener("click", () => showOnly("author", t.dataset.a)));
    setLayer(modal, true);
    $(".modal__close").focus({ preventScroll: true });
  }
  const closeModal = () => setLayer(modal, false);
  $$("[data-close]", modal).forEach(el => el.addEventListener("click", closeModal));

  /* ---------------- Sacola & favoritos ---------------- */
  const drawer = $("#drawer");
  let tab = "cart";
  let step = "cart"; // etapas da sacola: "cart" → "order" (entrega ou retirada) → pagamento online ou "sent" (WhatsApp aberto)
  let notice = ""; // aviso no alto da sacola
  let payDown = !online; // sem pagamento online, o pedido segue pelo WhatsApp
  const busyWithWhats = () => step === "sent" || (step === "order" && payDown); // a pessoa pode estar escrevendo a observação
  const order = { way: "entrega", note: "" };
  const WAYS = [
    { k: "entrega", n: "Entrega", d: "endereço combinado na conversa" },
    { k: "retirada", n: "Retirada", d: "na livraria" }
  ];
  // o estoque pode ter baixado depois que o livro foi guardado: vale o que ainda há,
  // e a edição que esgotou continua à vista na sacola, mas fora da conta e do pedido
  const left = i => Math.min(editionOf(i).stock ?? Infinity, MAX_PER_ITEM);
  const limited = i => editionOf(i).stock > MAX_PER_ITEM; // há mais em estoque do que se pode levar
  const qtyOf = i => Math.min(i.qty, left(i));
  const buying = () => cart.filter(qtyOf);
  const cartQty = () => buying().reduce((s, i) => s + qtyOf(i), 0);
  const itemPrice = i => editionOf(i).price;
  const subtotal = () => buying().reduce((s, i) => s + itemPrice(i) * qtyOf(i), 0);

  function saveCart() { step = "cart"; notice = ""; storeCart(); updateCounts(); if (drawer.classList.contains("open")) renderDrawer(); }
  function saveWish() { storeWish(); updateCounts(); if (drawer.classList.contains("open")) renderDrawer(); }
  function updateCounts() {
    const c = cartQty(), w = wish.size;
    $("#cartCount").textContent = c; $("#cartCount").classList.toggle("on", c > 0);
    $("#wishCount").textContent = w; $("#wishCount").classList.toggle("on", w > 0);
    $("#tabCartN").textContent = c; $("#tabWishN").textContent = w;
  }

  function addToCart(id, ed, fromEl) {
    const item = cart.find(i => i.id === id && i.ed === ed) || { id, ed, qty: 0 };
    if (qtyOf(item) >= left(item)) {
      const n = left(item);
      toast(limited(item) ? `O limite é de ${n} unidades de cada edição` : n === 0 ? "Esta edição acabou de esgotar" : n === 1 ? "A última unidade já está na sua sacola" : `As ${n} unidades em estoque já estão na sua sacola`, "bag");
      return;
    }
    item.qty = qtyOf(item) + 1;
    if (!cart.includes(item)) cart.push(item);
    saveCart();
    fly(fromEl, byId(id), $("#cartBtn"));
    if (fromEl && fromEl.classList.contains("add-mini")) {
      fromEl.classList.add("done"); fromEl.innerHTML = `${icon("bag")} Na sacola`;
      setTimeout(() => { fromEl.classList.remove("done"); fromEl.innerHTML = `${icon("plus")} Sacola`; }, 1600);
    }
    toast(`“${byId(id).t}” (${editionOf(item).n.toLowerCase()}) foi para a sacola`, "bag");
  }
  function toggleWish(id) {
    const on = !wish.has(id);
    on ? wish.add(id) : wish.delete(id);
    saveWish();
    $$(`[data-wish="${id}"]`).forEach(b => b.classList.toggle("on", on));
    const wb = $("#wishBtn"); wb.classList.remove("bump"); void wb.offsetWidth; wb.classList.add("bump");
    toast(on ? `“${byId(id).t}” guardado nos favoritos` : "Removido dos favoritos", "heart");
  }

  function fly(fromEl, b, toEl) {
    const cb = $("#cartBtn");
    const bump = () => { cb.classList.remove("bump"); void cb.offsetWidth; cb.classList.add("bump"); };
    if (!fromEl || reduceMotion) { bump(); return; }
    const a = fromEl.getBoundingClientRect(), t = toEl.getBoundingClientRect();
    const pal = COVER[b.g[0]][b.h % COVER[b.g[0]].length];
    const f = document.createElement("div");
    f.className = "flyer";
    f.style.background = `linear-gradient(160deg, ${pal[0]}, ${pal[1]})`;
    f.style.left = `${a.left + a.width / 2 - 17}px`; f.style.top = `${a.top + a.height / 2 - 25}px`;
    document.body.appendChild(f);
    const dx = t.left + t.width / 2 - (a.left + a.width / 2), dy = t.top + t.height / 2 - (a.top + a.height / 2);
    f.animate([
      { transform: "translate(0,0) rotate(0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * .5}px, ${dy * .5 - 120}px) rotate(200deg) scale(1.2)`, opacity: 1, offset: .5 },
      { transform: `translate(${dx}px, ${dy}px) rotate(380deg) scale(.25)`, opacity: .3 }
    ], { duration: 900, easing: "cubic-bezier(.5,0,.4,1)" }).onfinish = () => { f.remove(); bump(); };
  }

  /* Pedido pelo WhatsApp */
  const shopName = shop.nome || "Ateneu & Cia.";
  const whatsDigits = String(shop.whatsapp || "").replace(/\D/g, "");
  // só aceita 55 + DDD + número: incompleto, o pedido poderia ir para um desconhecido
  const whatsNumber = /^55\d{10,11}$/.test(whatsDigits) ? whatsDigits : "";
  if (whatsDigits && !whatsNumber) console.warn("js/config.js: o número do WhatsApp precisa ter 55 + DDD + número.");

  const wayText = () => {
    const gift = subtotal() >= FREE_SHIPPING;
    if (order.way === "retirada") return gift ? "Retirada, com marcador de página de brinde" : "Retirada";
    return gift ? "Entrega, com frete grátis e marcador de página de brinde" : "Entrega, com frete a combinar";
  };
  function orderText() {
    const money = n => brl(n).replace(/\s/g, " ");
    const items = buying().map((i, idx) => {
      const b = byId(i.id), unit = itemPrice(i), qty = qtyOf(i);
      return [
        `${idx + 1}. *${b.t}*, de ${b.a}`,
        `Edição: ${editionOf(i).n}`,
        `Quantidade: ${qty}`,
        `Preço: ${money(unit)}${qty > 1 ? ` cada (${money(unit * qty)} no total)` : ""}`
      ].join("\n");
    });
    const note = order.note.trim();
    return [
      `Olá! Gostaria de fazer um pedido na ${shopName}`,
      ...items,
      [`*Subtotal: ${money(subtotal())}*`, `Recebimento: ${wayText()}`, ...(note ? [`Observação: ${note}`] : [])].join("\n"),
      "_Pedido de demonstração: a loja é fictícia._"
    ].join("\n\n");
  }
  const orderUrl = () => `https://wa.me/${whatsNumber}?text=${encodeURIComponent(orderText())}`;

  // plano B: para quem está sem WhatsApp neste aparelho ou se o link falhar
  async function copyOrder() {
    const text = orderText();
    let ok = true;
    try { await navigator.clipboard.writeText(text); }
    catch (e) { // navegador antigo ou página fora de https
      const back = document.activeElement, ta = document.createElement("textarea");
      ta.value = text; ta.readOnly = true; // só leitura: o iPhone não abre o teclado
      ta.style.cssText = "position:fixed;opacity:0";
      drawer.appendChild(ta); ta.focus({ preventScroll: true }); ta.setSelectionRange(0, text.length);
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      ta.remove(); back.focus({ preventScroll: true });
    }
    toast(ok ? "Pedido copiado: é só colar na conversa" : "Não foi possível copiar o pedido", "quill");
  }

  function goToStep(s) {
    step = s; renderDrawer();
    $("#drawerBody").scrollTop = 0;
    const target = $("#stepTitle") || $("#checkout");
    if (target) target.focus({ preventScroll: true });
  }
  const orderList = () => `<h4>Seu pedido</h4>
      <ul class="order__list">${buying().map(i => `<li><span>${qtyOf(i)} × ${esc(byId(i.id).t)} <small>${editionOf(i).n}</small></span><span class="price">${brl(itemPrice(i) * qtyOf(i))}</span></li>`).join("")}</ul>`;

  /* Pagamento online */
  let leaving = false;
  function renderPay(body, foot) {
    const gift = subtotal() >= FREE_SHIPPING;
    const shipping = () => order.way === "retirada" || gift ? 0 : SHIPPING;
    const ways = [{ ...WAYS[0], d: gift ? "frete grátis" : `frete de ${brl(SHIPPING)}` }, { ...WAYS[1], d: "na livraria, sem frete" }];
    body.innerHTML = `<div class="order">
      <button class="order__link" data-step="cart">Voltar à sacola</button>
      <h3 id="stepTitle" tabindex="-1">Como prefere receber?</h3>
      ${wayPicker(ways)}
      ${orderList()}
      ${gift ? `<p class="order__way">Um marcador de página vai de brinde.</p>` : ""}
    </div>`;
    foot.innerHTML = `<dl class="sums" id="sums" aria-live="polite"></dl>
      <div class="check" id="payCheck"></div>
      <button class="btn btn--gold" id="pay">Ir para o pagamento ${icon("arrow")}</button>
      <p class="order__demo">Demonstração: nada é cobrado, e não pedimos endereço. No pagamento, não use dados reais.</p>`;
    const refresh = () => { $("#sums").innerHTML = sumsHTML(subtotal(), order.way, shipping()); };
    refresh();
    $$("input[name=way]", body).forEach(r => r.addEventListener("change", () => { order.way = r.value; refresh(); }));
    $("#pay").addEventListener("click", () => pay(subtotal() + shipping()));
  }
  async function pay(shownTotal) {
    const btn = $("#pay"), body = $("#drawerBody");
    if (leaving) return;
    leaving = body.inert = true;
    btn.setAttribute("aria-disabled", "true");
    btn.textContent = "Reservando os livros…";
    try {
      // a sacola guarda o que a pessoa está vendo, já limitado pelo estoque: é isso que sai dela depois do pagamento
      buying().forEach(i => { i.qty = qtyOf(i); });
      storeCart();
      const res = await Checkout.start(buying().map(i => ({ book: i.id, ed: i.ed, qty: qtyOf(i) })), order.way, $("#payCheck"));
      if (res.missing) {
        mine.clear(); // o pedido anterior, se havia um, foi cancelado
        res.missing.forEach(m => { const e = editionOf({ id: m.book, ed: m.ed }); if (e) e.stock = m.left; });
        notice = "O estoque mudou enquanto você escolhia. Confira a sua sacola antes de continuar.";
        updateCounts(); render();
      } else if (res.busy) {
        mine.clear();
        notice = res.busy === "store"
          ? "Há muitas compras abertas na loja agora. Sua sacola continua guardada: tente de novo em alguns minutos."
          : "Você chegou ao limite de pedidos desta demonstração. Sua sacola continua guardada: tente de novo mais tarde.";
      } else if (res.waiting) {
        notice = `O pagamento do seu pedido anterior ainda está em andamento. Espere a confirmação para fazer outro: sua sacola continua guardada.<br><a class="order__link" href="pedido.html?andamento">Acompanhar o pedido</a>`;
      } else {
        // preço mudado com o site aberto: a página do pedido mostra o novo total antes do pagamento
        location.href = res.paid ? "pedido.html" : res.total === shownTotal ? res.url : "pedido.html?conferir";
        return;
      }
    } catch (e) {
      console.warn(`Pagamento indisponível (${e.message}).`);
      payDown = true;
    }
    leaving = body.inert = false;
    tab = "cart"; // a pessoa pode ter ido aos favoritos enquanto esperava
    goToStep(payDown ? "order" : "cart");
  }
  // a sacola mudou fora desta tela: em outra aba ou na página do pedido, depois do pagamento
  function rereadCart() {
    readCart();
    keepFocus(() => {
      updateCounts();
      if (drawer.classList.contains("open") && !busyWithWhats()) renderDrawer();
    });
  }
  addEventListener("storage", e => { if (e.key === "ateneu-cart") rereadCart(); });
  // quem volta com o botão do navegador encontra a sacola como ela está agora
  addEventListener("pageshow", e => { if (e.persisted) leaving ? location.reload() : rereadCart(); });

  const wayPicker = ways => `<div class="order__ways" role="radiogroup" aria-labelledby="stepTitle">
        ${ways.map(w => `<label class="edition"><input type="radio" name="way" value="${w.k}" ${w.k === order.way ? "checked" : ""}/><b>${w.n}</b><small>${w.d}</small></label>`).join("")}
      </div>`;
  function renderOrder(body, foot) {
    body.innerHTML = `<div class="order">
      <button class="order__link" data-step="cart">Voltar à sacola</button>
      ${online ? `<div class="notice"><p>O pagamento online não respondeu, e nada foi cobrado. Tente de novo ou envie o pedido pelo WhatsApp.</p><button class="order__link" data-retry>Tentar o pagamento de novo</button></div>` : ""}
      <h3 id="stepTitle" tabindex="-1">Como prefere receber?</h3>
      ${wayPicker(WAYS)}
      <label class="order__note"><span>Observação (opcional)</span><textarea id="orderNote" rows="3" maxlength="300" placeholder="Ex.: é para presente">${esc(order.note)}</textarea></label>
      ${orderList()}
    </div>`;
    foot.innerHTML = `<div class="subtotal"><span>Subtotal</span><span class="price">${brl(subtotal())}</span></div>
      <p class="order__way" id="orderWay" aria-live="polite"></p>
      <a class="btn btn--gold" id="sendOrder" target="_blank" rel="noopener">Abrir no WhatsApp ${icon("arrow")}</a>
      <p class="order__demo">Demonstração: a loja é fictícia e nada é cobrado.${online ? "" : " A loja confirma o estoque na conversa."}${whatsNumber ? "" : " O WhatsApp vai pedir para você escolher um contato."}</p>`;
    const send = $("#sendOrder");
    const refresh = () => { send.href = orderUrl(); $("#orderWay").textContent = wayText(); };
    refresh();
    $$("input[name=way]", body).forEach(r => r.addEventListener("change", () => { order.way = r.value; refresh(); }));
    $("#orderNote").addEventListener("input", e => { order.note = e.target.value; refresh(); });
    // a sacola só é esvaziada se a pessoa pedir: ela pode desistir dentro do WhatsApp
    send.addEventListener("click", () => setTimeout(() => goToStep("sent"), 0));
  }
  function renderSent(body, foot) {
    body.innerHTML = `<div class="order order--sent">
      <svg class="ic ic--xl"><use href="#i-quill"/></svg>
      <h3 id="stepTitle" tabindex="-1">Seu pedido está escrito</h3>
      <p>Confira a mensagem no WhatsApp e envie por lá. Sua sacola continua guardada, caso queira mudar algo.</p>
      <button class="btn btn--gold" data-empty>Esvaziar sacola</button>
      <button class="btn btn--ghost" data-step="cart">Manter a sacola</button>
      <a class="order__link" href="${esc(orderUrl())}" target="_blank" rel="noopener">O WhatsApp não abriu? Tentar de novo</a>
      <button class="order__link" data-copy>Copiar o texto do pedido</button>
    </div>`;
    foot.innerHTML = "";
  }

  const lastOrder = () => online && Checkout.exists() ? `<a class="order__link" href="pedido.html">Ver meu último pedido</a>` : "";
  function renderDrawer() {
    if (leaving) return; // a conferência contra robôs pode estar aqui: a sacola fica como está até o pagamento abrir
    $$(".tab", drawer).forEach(t => t.classList.toggle("is-active", t.dataset.tab === tab));
    const body = $("#drawerBody"), foot = $("#drawerFoot");
    if (tab === "cart") {
      if (!cart.length) {
        body.innerHTML = `<div class="drawer__empty"><svg class="ic ic--xl"><use href="#i-bag"/></svg><p>Sua sacola ainda está vazia.<br>As estantes aguardam.</p><button class="btn btn--ghost btn--sm" data-go>Explorar o acervo</button>${lastOrder()}</div>`;
        foot.innerHTML = "";
      } else if (step === "order") {
        (payDown ? renderOrder : renderPay)(body, foot);
      } else if (step === "sent") {
        renderSent(body, foot);
      } else {
        body.innerHTML = (notice ? `<p class="notice" id="stepTitle" tabindex="-1">${notice}</p>` : "") + cart.map((i, idx) => {
          const b = byId(i.id), qty = qtyOf(i), full = qty >= left(i);
          return `<div class="ditem">
            <div data-open="${b.id}">${cover(b)}</div>
            <div><h5><button class="ditem__title" data-open="${b.id}">${esc(b.t)}</button></h5><small>${esc(b.a)} · ${editionOf(i).n}</small>
              ${qty ? `<div class="qty"><button data-dec="${idx}" aria-label="Diminuir">${icon("minus")}</button><span>${qty}</span><button data-inc="${idx}" aria-label="Aumentar" ${full ? `aria-disabled="true"` : ""}>${icon("plus")}</button></div>${full ? `<small>${limited(i) ? `Até ${qty} de cada edição` : `Só há ${qty} em estoque`}</small>` : ""}` : SOLD_OUT}</div>
            <div class="ditem__side">${qty ? `<span class="price">${brl(itemPrice(i) * qty)}</span>` : ""}<button class="ditem__rm" data-rm="${idx}" aria-label="Remover">${icon("trash")}</button></div>
          </div>`;
        }).join("") + lastOrder();
        if (!buying().length) { foot.innerHTML = `<p class="ship">Os livros da sua sacola esgotaram. Quando voltarem, estarão aqui.</p>`; return; }
        const st = subtotal(), goal = FREE_SHIPPING, pct = Math.min(100, st / goal * 100);
        foot.innerHTML = `<div class="ship">${st >= goal ? "Frete grátis garantido — e um marcador de página de brinde." : `Faltam <b>${brl(goal - st)}</b> para o frete grátis.`}<div class="ship__bar"><i style="width:${pct}%"></i></div></div>
          <div class="subtotal"><span>Subtotal</span><span class="price">${brl(st)}</span></div>
          <button class="btn btn--gold" id="checkout">Finalizar pedido ${icon("arrow")}</button>`;
        $("#checkout").addEventListener("click", () => goToStep("order"));
      }
    } else {
      const items = [...wish].map(byId).filter(Boolean);
      foot.innerHTML = "";
      body.innerHTML = items.length ? items.map(b => `<div class="ditem">
          <div data-open="${b.id}">${cover(b)}</div>
          <div><h5><button class="ditem__title" data-open="${b.id}">${esc(b.t)}</button></h5><small>${esc(b.a)} · ${yearLabel(b.y)}</small><span class="price">${brl(b.price)}${mainLabel(b)}</span></div>
          <div class="ditem__side">${b.stock ? `<button class="add-mini" data-addw="${b.id}">${icon("plus")} Sacola</button>` : SOLD_OUT}<button class="ditem__rm" data-unwish="${b.id}" aria-label="Remover">${icon("trash")}</button></div>
        </div>`).join("")
        : `<div class="drawer__empty"><svg class="ic ic--xl"><use href="#i-heart"/></svg><p>Nenhum favorito ainda.<br>Toque no coração de uma capa para guardá-la aqui.</p><button class="btn btn--ghost btn--sm" data-go>Explorar o acervo</button></div>`;
    }
  }
  $("#drawerBody").addEventListener("click", e => {
    const t = e.target.closest("button, [data-open]");
    if (!t) return;
    const key = ["inc", "dec", "rm", "unwish", "addw"].find(k => t.dataset[k] !== undefined);
    const rows = $$(".ditem", drawer), row = rows.indexOf(t.closest(".ditem"));
    if (t.dataset.inc !== undefined) { const i = cart[+t.dataset.inc]; if (qtyOf(i) < left(i)) { i.qty++; saveCart(); } }
    else if (t.dataset.dec !== undefined) { const i = cart[+t.dataset.dec]; i.qty = qtyOf(i) - 1; if (i.qty <= 0) cart.splice(+t.dataset.dec, 1); saveCart(); }
    else if (t.dataset.rm !== undefined) { cart.splice(+t.dataset.rm, 1); saveCart(); }
    else if (t.dataset.unwish !== undefined) { toggleWish(t.dataset.unwish); }
    else if (t.dataset.addw !== undefined) { addToCart(t.dataset.addw, byId(t.dataset.addw).main.k, t); }
    else if (t.dataset.open !== undefined) { openBook(t.dataset.open); }
    else if (t.dataset.step !== undefined) { goToStep(t.dataset.step); }
    else if (t.hasAttribute("data-retry")) { payDown = false; goToStep("order"); }
    else if (t.hasAttribute("data-copy")) { copyOrder(); }
    else if (t.hasAttribute("data-empty")) { cart = []; waiting.cart = []; order.note = ""; saveCart(); toast("Sacola esvaziada", "bag"); $("[data-go]", drawer).focus(); }
    else if (t.hasAttribute("data-go")) { closeDrawer(); $("#acervo").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }); }
    // a lista é redesenhada a cada mudança: devolve o foco ao mesmo botão ou, se o livro saiu, ao vizinho
    if (key) {
      const titles = $$(".ditem__title", drawer);
      const same = titles.length === rows.length && $(`[data-${key}="${t.dataset[key]}"]`, drawer);
      (same || titles[Math.min(row, titles.length - 1)] || $("[data-go]", drawer)).focus({ preventScroll: true });
    }
  });
  $$(".tab", drawer).forEach(t => t.addEventListener("click", () => { tab = t.dataset.tab; renderDrawer(); }));
  function openDrawer(which) {
    if (step === "order" && !leaving) step = "cart";
    $("#toasts").innerHTML = ""; // os avisos cobririam os botões da sacola
    tab = which; renderDrawer();
    setLayer(drawer, true);
    $(".tab.is-active", drawer).focus({ preventScroll: true });
  }
  const closeDrawer = () => setLayer(drawer, false);
  $("#cartBtn").addEventListener("click", () => openDrawer("cart"));
  $("#wishBtn").addEventListener("click", () => openDrawer("wish"));
  $$("[data-dclose]", drawer).forEach(el => el.addEventListener("click", closeDrawer));

  /* ---------------- Atualização ao vivo ---------------- */
  function updateEditions(rows) {
    if (leaving) return; // o que muda agora é a reserva desta própria compra
    const changed = new Set();
    rows.forEach(r => {
      const e = editionOf({ id: r.book_id, ed: r.kind }), stock = r.stock + (mine.get(e) || 0);
      if (!e || (e.stock === stock && e.price === r.price_cents)) return;
      e.stock = stock; e.price = r.price_cents;
      changed.add(byId(r.book_id));
    });
    if (!changed.size) return;
    keepFocus(() => {
      changed.forEach(b => {
        const card = $(`#grid .bcard[data-id="${b.id}"]`);
        if (card) {
          $(".bcard__foot", card).innerHTML = cardFoot(b);
          card.setAttribute("aria-label", cardName(b));
          card.classList.add("is-updated"); setTimeout(() => card.classList.remove("is-updated"), 1600);
        }
        if (b === shownBook && modal.classList.contains("open")) {
          const marked = $("input[name=ed]:checked", modal)?.value;
          drawOffer(b, b.eds.find(e => e.k === marked));
        }
      });
      if (featuredSection.isConnected) drawFeatured();
      updateCounts();
      if (drawer.classList.contains("open") && !busyWithWhats()) renderDrawer();
    });
  }
  if (online) (window.requestIdleCallback || setTimeout)(() => Live.watchEditions(updateEditions));

  /* ---------------- Menu mobile ---------------- */
  const mm = $("#mobileMenu");
  $("#burger").addEventListener("click", () => { setLayer(mm, true); $("#menuClose").focus({ preventScroll: true }); });
  const closeMenu = () => setLayer(mm, false);
  $("#menuClose").addEventListener("click", closeMenu);
  $$("a", mm).forEach(a => a.addEventListener("click", closeMenu));

  /* ---------------- Busca rápida ---------------- */
  const focusSearch = () => {
    $("#q").focus({ preventScroll: true }); // dentro do toque: depois dele, o iPhone não abre o teclado
    $(phone.matches ? "#acervo .toolbar" : "#acervo").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  };
  $("#searchBtn").addEventListener("click", focusSearch);
  addEventListener("keydown", e => {
    if (e.key === "Escape") { if (modal.classList.contains("open")) closeModal(); else if (drawer.classList.contains("open")) closeDrawer(); else if (mm.classList.contains("open")) closeMenu(); }
    if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); focusSearch(); }
  });

  /* ---------------- Rolagem: nav, progresso, topo, timeline ---------------- */
  const nav = $("#nav"), prog = $("#progress"), top = $("#toTop"), tl = $("#timeline"), fill = $("#tlFill");
  const links = $$(".nav__links a");
  const sections = links.map(a => $(a.getAttribute("href")));
  let ticking = false;
  function onScroll() {
    const y = scrollY, h = document.documentElement.scrollHeight - innerHeight;
    nav.classList.toggle("scrolled", y > 40);
    prog.style.transform = `scaleX(${h > 0 ? y / h : 0})`;
    top.classList.toggle("on", y > innerHeight * 1.2);
    // linha do tempo
    const r = tl.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight * .6 - r.top) / r.height));
    fill.style.height = `${p * 100}%`;
    $$(".tl-item", tl).forEach(it => it.classList.toggle("lit", it.getBoundingClientRect().top < innerHeight * .6));
    // link ativo
    let cur = -1;
    sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * .4) cur = i; });
    links.forEach((a, i) => a.classList.toggle("active", i === cur));
    ticking = false;
  }
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  top.addEventListener("click", () => scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }));

  /* ---------------- Revelações e contadores ---------------- */
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    en.target.classList.add("in"); io.unobserve(en.target);
  }), { threshold: .12, rootMargin: "0px 0px -40px 0px" });
  $$(".reveal").forEach(el => io.observe(el));

  const countIO = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    const el = en.target, end = +el.dataset.count, t0 = performance.now(), dur = 2000;
    countIO.unobserve(el);
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), v = Math.round(end * (1 - Math.pow(1 - k, 4)));
      el.textContent = v.toLocaleString("pt-BR");
      if (k < 1) requestAnimationFrame(step);
    };
    setTimeout(() => requestAnimationFrame(step), reduceMotion ? 0 : 1400);
  }), { threshold: .5 });
  $$("[data-count]").forEach(el => countIO.observe(el));

  /* ---------------- Inicialização ---------------- */
  updateCounts();
  render();
  // os livros chegam depois que o navegador rolou a página, e as seções crescem: refaz a posição, ainda com a tela de abertura
  addEventListener("pagehide", () => tabStore.set("ateneu-scroll", scrollY));
  const restoreScroll = () => {
    const target = document.getElementById(location.hash.slice(1));
    const returning = ["reload", "back_forward"].includes(performance.getEntriesByType("navigation")[0]?.type);
    if (returning) scrollTo({ top: tabStore.get("ateneu-scroll", 0), behavior: "instant" });
    else if (target) target.scrollIntoView({ behavior: "instant" });
  };
  document.readyState === "complete" ? restoreScroll() : addEventListener("load", restoreScroll);
  onScroll();
})();
