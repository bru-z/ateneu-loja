// Escreve supabase/seed.sql com os livros de site/js/data.js.
// Uso, na pasta do projeto: node supabase/gerar-dados.mjs
// O resultado é sempre o mesmo: o estoque de cada edição sai do código do livro, e não de sorteio.
import { readFileSync, writeFileSync } from "node:fs";

const data = readFileSync(new URL("../site/js/data.js", import.meta.url), "utf8");
const { LOCAL_BOOKS, BEST, EDITIONS } = new Function(`${data}; return { LOCAL_BOOKS, BEST, EDITIONS };`)();

const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; return h >>> 0; };
const text = s => `'${String(s).replaceAll("'", "''")}'`;

// em cada 100 edições: quantas estão esgotadas, quantas estão no fim (1 a 3) e o máximo das outras
const STOCK = {
  "brochura": { none: 6, few: 14, max: 20 },
  "capa-dura": { none: 12, few: 24, max: 12 },
  "colecionador": { none: 25, few: 45, max: 6 }
};
const MONTH = "o-morro-dos-ventos-uivantes"; // o livro do mês não pode estar esgotado
function stock(id, kind) {
  const h = hash(`${id}/${kind}`), { none, few, max } = STOCK[kind], luck = h % 100, n = Math.floor(h / 100);
  if (id === MONTH) return { "brochura": 12, "capa-dura": 5, "colecionador": 2 }[kind];
  if (hash(`${id}/livro`) % 100 < 3 || luck < none) return 0; // 3 em cada 100 livros: todas as edições esgotadas
  return luck < none + few ? 1 + n % 3 : 4 + n % (max - 3);
}

const books = LOCAL_BOOKS.map((b, i) =>
  `(${text(b.id)}, ${i + 1}, ${text(b.t)}, ${text(b.a)}, ${b.y}, '{${b.g.join(",")}}', ${text(b.o)}, ${b.p}, ${text(b.s)}, ${BEST.has(b.t)})`);
const editions = LOCAL_BOOKS.flatMap(b => EDITIONS.map(e =>
  `(${text(b.id)}, ${text(e.k)}, ${Math.round((b.price + e.add) * 100)}, ${stock(b.id, e.k)})`));

writeFileSync(new URL("seed.sql", import.meta.url), `-- Gerado por supabase/gerar-dados.mjs a partir de site/js/data.js. Não edite à mão.
begin;

insert into public.settings (shipping_cents, free_shipping_cents) values (1990, 20000);

insert into public.books (id, position, title, author, year, genres, country, pages, synopsis, featured) values
${books.join(",\n")};

insert into public.editions (book_id, kind, price_cents, stock) values
${editions.join(",\n")};

-- o ponto de partida da demonstração, e os pedidos de exemplo
insert into private.start_editions select book_id, kind, price_cents, stock from public.editions;
select private.reset_demo();

commit;
`);
console.log(`${books.length} livros e ${editions.length} edições em supabase/seed.sql`);
