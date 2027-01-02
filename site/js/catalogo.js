/* =========================================================
   ATENEU & CIA. — De onde vêm os livros
   =========================================================
   O resto do site só conhece Catalog.load(). Os livros vêm do banco,
   com o preço e o estoque de cada edição. Se o banco falhar ou demorar,
   valem os de js/data.js, com o estoque desconhecido.
   Preços sempre em centavos: R$ 68,90 é 6890.
   ========================================================= */
const Catalog = (() => {
  "use strict";

  const TIMEOUT = 4000; // depois disso, o site abre com os livros de js/data.js
  const FREE_SHIPPING = 20000; // só para quando o banco não responde: o valor certo está na tabela settings
  const db = Comum.shop.banco || {};

  const norm = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  /* ---------------- Leitura do banco ---------------- */
  async function read(path, signal) {
    const res = await fetch(`${db.endereco}/rest/v1/${path}`, { signal, headers: { apikey: db.chave } });
    if (!res.ok) throw new Error(`resposta ${res.status}`);
    return res.json();
  }
  async function source(signal) {
    // o Supabase devolve no máximo 1.000 livros por vez; !inner deixa de fora o livro sem nenhuma edição à venda
    const [rows, [settings]] = await Promise.all([
      read("books?select=id,title,author,year,genres,country,pages,synopsis,featured,editions!inner(kind,price_cents,stock)&order=position", signal),
      read("settings?select=free_shipping_cents,shipping_cents,max_per_item", signal)
    ]);
    if (!rows.length) throw new Error("nenhum livro cadastrado");
    return { books: rows.map(toBook), freeShipping: settings.free_shipping_cents, shipping: settings.shipping_cents, maxPerItem: settings.max_per_item };
  }
  const toBook = r => complete({
    id: r.id, t: r.title, a: r.author, y: r.year, g: r.genres, o: r.country, p: r.pages, s: r.synopsis, best: r.featured, top: r.featured && TOP.has(r.title),
    eds: EDITIONS.flatMap(({ k, n, d }) => r.editions.filter(e => e.kind === k).map(e => ({ k, n, d, price: e.price_cents, stock: e.stock })))
  });

  // só preço e estoque: { book_id, kind, price_cents, stock } de cada edição
  async function editions() {
    const rows = await read("books?select=id,editions!inner(kind,price_cents,stock)");
    return rows.flatMap(b => b.editions.map(e => ({ book_id: b.id, ...e })));
  }

  /* ---------------- Plano B ---------------- */
  // stock: null quer dizer "não se sabe": o livro pode ser pedido, e a loja confirma na conversa
  const local = () => ({
    freeShipping: FREE_SHIPPING,
    maxPerItem: Infinity, // sem limite: na conversa, é a loja que decide
    books: LOCAL_BOOKS.map(b => complete({
      ...b, best: BEST.has(b.t), top: TOP.has(b.t),
      eds: EDITIONS.map(({ k, n, d, add }) => ({ k, n, d, price: Math.round((b.price + add) * 100), stock: null }))
    }))
  });

  /* ---------------- O que o site calcula sozinho ---------------- */
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  function complete(b) {
    const h = hash(b.t + b.a);
    return {
      ...b, h,
      // calculados na hora: o estoque pode mudar com o site aberto
      get main() { return this.eds.find(e => e.stock !== 0) || this.eds[0]; }, // a edição do cartão: a primeira que ainda tem estoque
      get price() { return this.main.price; },
      get stock() { return this.main.stock !== 0; },
      rating: (4.3 + (h % 7) / 10).toFixed(1),
      era: ERAS.find(e => b.y >= e.min && b.y <= e.max).k,
      vit: ["Inglaterra", "Escócia", "Irlanda"].includes(b.o) && b.y >= 1837 && b.y <= 1901
    };
  }

  // online: os livros vieram do banco
  async function load() {
    const stop = new AbortController();
    let timer;
    const late = new Promise((_, reject) => timer = setTimeout(() => { reject(new Error("demorou demais")); stop.abort(); }, TIMEOUT));
    try {
      return { ...await Promise.race([source(stop.signal), late]), online: true };
    } catch (e) {
      console.warn(`Banco indisponível (${e.message}): o site abriu com os livros de js/data.js.`);
      return { ...local(), online: false };
    } finally {
      clearTimeout(timer);
    }
  }

  return { load, editions, norm };
})();
