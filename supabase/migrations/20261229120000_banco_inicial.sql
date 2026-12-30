-- =========================================================
-- ATENEU & CIA. — Banco da loja
-- =========================================================
-- Valores sempre em centavos, como número inteiro: R$ 68,90 é 6890.

-- Nada novo nasce liberado para quem usa o site. Cada permissão é dada à mão, no fim deste arquivo.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
-- o Postgres libera toda função nova para todos (PUBLIC), e isso só se desliga sem indicar o schema
alter default privileges for role postgres revoke execute on functions from public;

/* ---------------- Catálogo ---------------- */
create table public.books (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), -- o mesmo código de js/data.js
  position integer not null, -- ordem na vitrine
  title text not null check (title <> ''),
  author text not null check (author <> ''),
  year smallint not null, -- negativo: antes de Cristo
  genres text[] not null check (cardinality(genres) > 0 and genres <@ array[
    'romance', 'poesia', 'epico', 'costumes', 'gotico', 'historico', 'cavalaria',
    'gesta', 'misterio', 'teatro', 'aventura', 'psicologico', 'realismo', 'satira'
  ]), -- as chaves de GENRES, em js/data.js: o primeiro gênero define a capa
  country text not null check (country <> ''),
  pages integer not null check (pages > 0),
  synopsis text not null default '',
  featured boolean not null default false, -- "Mais vendido"
  active boolean not null default true -- livro que sai de linha é desativado, e não apagado: os pedidos antigos apontam para ele
);

create table public.editions (
  book_id text not null references public.books,
  kind text not null check (kind in ('brochura', 'capa-dura', 'colecionador')),
  price_cents integer not null check (price_cents > 0),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  primary key (book_id, kind)
);

-- uma linha só: frete e valor a partir do qual ele é grátis
create table public.settings (
  id boolean primary key default true check (id),
  shipping_cents integer not null check (shipping_cents >= 0),
  free_shipping_cents integer not null check (free_shipping_cents >= 0)
);

/* ---------------- Pedidos ---------------- */
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pendente' check (status in ('pendente', 'pago', 'separado', 'enviado', 'cancelado', 'revisar')),
  delivery text not null check (delivery in ('entrega', 'retirada')),
  shipping_cents integer not null check (shipping_cents >= 0),
  total_cents integer not null check (total_cents > 0), -- itens + frete
  created_at timestamptz not null default now()
);

-- título e preço do momento da compra: mudar o livro depois não muda o pedido
create table public.order_items (
  order_id uuid not null references public.orders on delete cascade,
  book_id text not null,
  kind text not null,
  title text not null,
  price_cents integer not null check (price_cents > 0),
  quantity integer not null check (quantity > 0),
  primary key (order_id, book_id, kind),
  foreign key (book_id, kind) references public.editions
);

-- histórico: por que o estoque mudou, quanto havia e quanto ficou
create table public.stock_moves (
  id bigint generated always as identity primary key,
  book_id text not null,
  kind text not null,
  reason text not null check (reason in ('reserva', 'devolucao', 'ajuste')),
  stock_before integer not null check (stock_before >= 0),
  stock_after integer not null check (stock_after >= 0 and stock_after <> stock_before),
  order_id uuid references public.orders on delete set null,
  created_at timestamptz not null default now(),
  foreign key (book_id, kind) references public.editions
);
create index on public.stock_moves (book_id, kind, created_at desc);
create index on public.stock_moves (order_id);

-- avisos do Stripe já tratados: o mesmo aviso pode chegar mais de uma vez
create table public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

/* ---------------- Permissões ---------------- */
-- Com a segurança por linha ligada e sem regra, a tabela fica fechada.
alter table public.books enable row level security;
alter table public.editions enable row level security;
alter table public.settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.stock_moves enable row level security;
alter table public.stripe_events enable row level security;

-- a loja lê o catálogo com a chave pública (papel anon) e não altera nenhuma tabela
grant select on public.books, public.editions, public.settings to anon;

create policy "visitante lê livros ativos" on public.books
  for select to anon using (active);
create policy "visitante lê edições ativas de livros ativos" on public.editions
  for select to anon using (active and exists (select from public.books b where b.id = book_id and b.active));
create policy "visitante lê o frete" on public.settings
  for select to anon using (true);
