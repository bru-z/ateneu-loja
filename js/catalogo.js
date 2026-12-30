/* =========================================================
   ATENEU & CIA. — De onde vêm os livros
   =========================================================
   O resto do site só conhece Catalog.load().

   Para trocar a planilha por um banco de dados, mude apenas `source`: ela deve
   devolver uma lista de linhas com os nomes de coluna abaixo, por exemplo
     const source = async signal => (await fetch("/api/livros", { signal })).json();
   A conferência das linhas, o tempo limite e o plano B continuam valendo.
   ========================================================= */
const Catalog = (() => {
  "use strict";

  const REQUIRED = { codigo: "código", titulo: "título", autor: "autor", ano: "ano", generos: "gêneros", pais: "país", paginas: "páginas", preco: "preço" };
  // opcionais: sinopse, disponivel (vazio = sim) e destaque (vazio = não)
  const TIMEOUT = 4000; // depois disso, o site abre com os livros de js/data.js

  const shop = (typeof LOJA === "object" && LOJA) || {};
  const link = String(shop.planilha || "").trim();

  const norm = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const clean = v => String(v ?? "").replace(/\s+/g, " ").trim();
  const slug = v => norm(clean(v)).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  /* ---------------- Leitura da planilha ---------------- */
  const source = async signal => {
    const url = new URL(link, location.href);
    // o Google oferece o endereço como página ou como CSV: os dois servem
    if (url.hostname === "docs.google.com") {
      url.pathname = url.pathname.replace(/\/pubhtml$/, "/pub");
      url.searchParams.set("output", "csv");
    }
    const res = await fetch(url, { signal, credentials: "omit" });
    if (!res.ok) throw new Error(`resposta ${res.status}`);
    if (/html/.test(res.headers.get("content-type"))) throw new Error("o endereço abriu uma página, e não a planilha: use o de Publicar na Web, em CSV");
    const [head = [], ...lines] = parseCsv(await res.text());
    const columns = head.map(slug);
    const missing = Object.keys(REQUIRED).filter(c => !columns.includes(c));
    if (missing.length) throw new Error(`faltam as colunas ${missing.map(c => REQUIRED[c]).join(", ")}`);
    return lines.map(cells => Object.fromEntries(columns.map((c, i) => [c, cells[i]])));
  };

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, "");
    const head = text.split(/\r?\n/, 1)[0];
    const sep = head.split(";").length > head.split(",").length ? ";" : ","; // o Excel em português usa ;
    const rows = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += c; i++; }
        else quoted = false;
      }
      else if (c === '"' && !cell) quoted = true;
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n") { rows.push([...row, cell]); row = []; cell = ""; }
      else if (c !== "\r") cell += c;
    }
    if (cell || row.length) rows.push([...row, cell]);
    return rows;
  }

  /* ---------------- Conferência de cada linha ---------------- */
  // 68,90 · 68.90 · R$ 1.234,50 · 1,234.50
  // separador de milhar só com centavos: "68,900" é erro de digitação, e não 68 mil reais
  function toPrice(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
    let s = clean(v).replace(/^R\$\s*/i, "");
    if (/^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) s = s.replace(/,/g, "");
    return /^\d+(\.\d{1,2})?$/.test(s) ? +s : NaN;
  }
  const toInt = v => { const s = clean(v).replace(/^(\d{1,3})\.(\d{3})$/, "$1$2"); return /^\d+$/.test(s) ? +s : NaN; };
  // 1866 · -800 · 800 a.C.
  function toYear(v) {
    const m = norm(clean(v)).replace(/[−–]/g, "-").match(/^(-?)(\d{1,4}|\d\.\d{3})( ?a\.? ?c\.?)?$/);
    return m ? +m[2].replace(".", "") * (m[1] || m[3] ? -1 : 1) : NaN;
  }
  const isYes = v => /^(s|sim|x|1|v|true|verdadeiro)$/.test(norm(clean(v)));
  const isNo = v => /^(n|nao|0|f|false|falso|esgotado)$/.test(norm(clean(v)));

  const genreName = s => norm(clean(s)).replace(/ (e|&) /g, " ");
  const genres = new Map(Object.entries(GENRES).flatMap(([k, g]) => [[k, k], [genreName(g.label), k]]));
  const toGenres = v => [...new Set(clean(v).split(/[,;/|]/).map(g => genres.get(genreName(g))).filter(Boolean))];
  // "russia" vira "Rússia", para o livro não sair da coleção nem repetir o país no filtro
  const countries = new Map(LOCAL_BOOKS.map(b => [norm(b.o), b.o]));

  function toBook(row) {
    const o = clean(row.pais);
    return {
      id: slug(row.codigo), t: clean(row.titulo), a: clean(row.autor), y: toYear(row.ano), g: toGenres(row.generos),
      o: countries.get(norm(o)) || o, p: toInt(row.paginas), price: toPrice(row.preco), s: clean(row.sinopse),
      stock: !clean(row.disponivel) || isYes(row.disponivel), best: isYes(row.destaque)
    };
  }

  function check(rows) {
    const books = new Map(), skipped = [], unsure = [];
    rows.forEach((row, i) => {
      if (!Object.values(row).some(clean)) return; // linha em branco
      const b = toBook(row);
      const wrong = Object.entries({ codigo: b.id, titulo: b.t, autor: b.a, ano: b.y, generos: b.g[0], pais: b.o, paginas: b.p, preco: b.price > 0 })
        .filter(([, v]) => !v).map(([c]) => REQUIRED[c]);
      if (books.has(b.id)) wrong.push("código repetido");
      if (wrong.length) skipped.push(`linha ${i + 2}: ${wrong.join(", ")}`);
      else books.set(b.id, b);
      if (!b.stock && !isNo(row.disponivel)) unsure.push(`linha ${i + 2}: "${clean(row.disponivel)}"`);
    });
    if (skipped.length) console.warn(`Planilha: linhas ignoradas, confira o que está indicado.\n${skipped.join("\n")}`);
    if (unsure.length) console.warn(`Planilha: em "disponível", escreva sim ou não. Estes livros ficaram como esgotados.\n${unsure.join("\n")}`);
    if (!books.size) throw new Error("nenhum livro preenchido corretamente");
    return [...books.values()];
  }

  /* ---------------- O que o site calcula sozinho ---------------- */
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const complete = b => {
    const h = hash(b.t + b.a);
    return {
      ...b, h,
      rating: (4.3 + (h % 7) / 10).toFixed(1),
      era: ERAS.find(e => b.y >= e.min && b.y <= e.max).k,
      vit: ["Inglaterra", "Escócia", "Irlanda"].includes(b.o) && b.y >= 1837 && b.y <= 1901
    };
  };
  const localBooks = () => LOCAL_BOOKS.map(b => complete({ ...b, stock: true, best: BEST.has(b.t) }));

  // failed: havia uma planilha, mas o site abriu com os livros de js/data.js
  async function load() {
    if (!link) return { books: localBooks(), failed: false };
    const stop = new AbortController();
    let timer;
    const late = new Promise((_, reject) => timer = setTimeout(() => { reject(new Error("demorou demais")); stop.abort(); }, TIMEOUT));
    try {
      return { books: check(await Promise.race([source(stop.signal), late])).map(complete), failed: false };
    } catch (e) {
      console.warn(`Planilha indisponível (${e.message}): o site abriu com os livros de js/data.js.`);
      return { books: localBooks(), failed: true };
    } finally {
      clearTimeout(timer);
    }
  }

  return { load, norm, hasSheet: !!link };
})();
