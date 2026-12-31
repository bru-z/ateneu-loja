<img src="docs/banner.webp" width="100%" alt="Ateneu &amp; Cia. Projeto-conceito. Livraria de clássicos, com estoque, pagamento e painel. A classics bookshop with stock, payments and a shop panel. Três livros em um arco, cercados por um aviso de pagamento confirmado, um preço com estoque e um resumo do painel da loja.">

<p align="center">
  <b><a href="#português">Português</a></b> &nbsp;·&nbsp; <b><a href="#english">English</a></b>
</p>

<p align="center">
  <b>✨ <a href="https://ateneu-loja.pages.dev/">Ver a loja · See the shop</a></b> &nbsp;·&nbsp; <b>🗝️ <a href="https://ateneu-loja.pages.dev/painel">Abrir o painel · Open the panel</a></b>
</p>

## Português

A **Ateneu & Cia.** é uma livraria de clássicos que não existe. Esta é a **versão completa** do projeto-conceito: uma loja
que controla o estoque, recebe o pagamento no site e tem um painel para a equipe. A cobrança está em modo de teste, e
ninguém paga de verdade.

- 📦 **Estoque de verdade:** cada edição tem a sua quantidade, e duas pessoas não compram a mesma última unidade
- 💳 **Pagamento no site:** cartão ou Pix, na página do Stripe, em modo de teste
- 🗝️ **Painel da loja:** a equipe separa pedidos, muda preços e corrige o estoque
- ⚡ **Ao vivo:** o que muda no painel aparece na loja aberta, sem recarregar
- 🛡️ **Aberta a visitantes:** qualquer pessoa pode mexer, com limites, e tudo volta ao início a cada hora
- 💬 **Plano B:** se o banco sair do ar, os livros continuam à vista e o pedido segue pelo WhatsApp
- 📱 **Bom no celular:** letras legíveis e botões fáceis de tocar, na loja e no painel

### Experimente em três passos

1. **Compre um livro.** Na página de pagamento, use o cartão de teste `4242 4242 4242 4242`, com qualquer validade futura
   e qualquer código. Não use dados reais.
2. **Abra o [painel](https://ateneu-loja.pages.dev/painel).** O seu pedido está lá, pronto para ser separado.
3. **Mude um preço** com a loja aberta em outra aba, e veja o valor mudar sozinho.

### A loja e o painel

<img src="docs/telas.webp" width="100%" alt="Quatro telas no computador: a página inicial no tema escuro, a ficha de Dom Casmurro com o estoque de cada edição no tema claro, os pedidos no painel no tema escuro e a mudança de preço e estoque no tema claro.">

### No celular

<img src="docs/celular.webp" width="100%" alt="Quatro telas no celular: a ficha de Dom Casmurro com o estoque e a escolha da entrega com o total no tema escuro, o pagamento confirmado e o painel da loja no tema claro.">

### Como funciona

<img src="docs/como-funciona.webp" width="100%" alt="Quem visita escolhe os livros na loja. A equipe separa pedidos e muda preços no painel. Loja e painel conversam com o banco de dados, que guarda preço, estoque e reservas e troca avisos com o Stripe, onde acontece o pagamento de teste.">

> **O banco decide, não a tela.** O preço e o total saem do banco. Os livros ficam reservados por cerca de 30 minutos, e só
> o aviso assinado do Stripe confirma o pagamento. Se ele não vier, os livros voltam para a estante.

### Qual versão combina com cada negócio

| | [Essencial](https://github.com/bru-z/ateneu-e-cia) | Completa (esta) |
|---|---|---|
| **Pedido** | Vai escrito para o WhatsApp | Fechado no site |
| **Pagamento** | Combinado na conversa | Cartão ou Pix, no site |
| **Preços e estoque** | Planilha, com o que esgotou marcado à mão | Banco de dados, com baixa automática |
| **Dia a dia da loja** | Pela conversa | Pelo painel |
| **Boa para** | Começar rápido, com poucos pedidos | Vender todo dia, com estoque para controlar |

### Onde mudar cada coisa

| O quê | Onde |
|---|---|
| **Preços e estoque** | No painel da loja |
| **Endereço do banco e WhatsApp** | `site/js/config.js`. Ao trocar o banco, mude também `site/_headers` |
| **Livros** | `site/js/data.js` e, depois, `supabase/gerar-dados.mjs` |
| **Frete e limite por pedido** | Tabela `settings`, no banco |
| **Regras de compra, limites e volta ao início** | `supabase/`, com um [guia próprio](supabase/README.md) |
| **Imagem que aparece ao compartilhar o link** | `site/img/compartilhar.jpg` e as linhas `og:url` e `og:image` do `site/index.html` |

Só a pasta `site/` vai para o ar. Para rodar tudo no seu computador, siga o [guia do banco](supabase/README.md).

### Como foi feito

| Parte | Tecnologia |
|---|---|
| Loja, painel e página do pedido | HTML, CSS e JavaScript puro |
| Banco de dados | Supabase (Postgres). As permissões e os limites ficam no próprio banco |
| Pedido e avisos de pagamento | Funções em TypeScript, no Supabase |
| Pagamento | Stripe Checkout, em modo de teste. Nenhum dado de cartão passa pelo site |
| Atualização ao vivo | Supabase Realtime |
| Proteção contra robôs | Cloudflare Turnstile |
| Hospedagem | Cloudflare Pages |

🤖 **Feito com auxílio de IA.** O código foi escrito e revisado com ferramentas de inteligência artificial, sob a minha
direção. Defini o que a loja deveria fazer, para quem e como deveria parecer, e aprovei cada etapa antes da seguinte.
É assim que eu trabalho, e prefiro deixar isso claro desde o começo.

O banco tem 238 testes automáticos, que cobrem permissões, disputa pela última unidade, pagamentos repetidos e limites. As
telas foram testadas no Chrome, no computador e em celulares a partir de 320 px, também só com o teclado e com a opção de
reduzir movimento ligada. Ainda falta testar no Safari, no Firefox e com um leitor de tela.

**Para uma loja de verdade**, ainda entrariam: acesso da equipe com senha, conta verificada no meio de pagamento,
devoluções, nota fiscal, frete por CEP, política de troca e de privacidade.

<p align="center"><img src="docs/divisoria.svg" width="420" alt=""></p>

## English

**Ateneu & Cia.** is a classics bookshop that does not exist. This is the **full version** of the concept project: a shop
that tracks stock, takes payment on the site and has a panel for the staff. Payments are in test mode, so nobody is
really charged. The site itself is in Portuguese.

- 📦 **Real stock:** each edition has its own quantity, and two people cannot buy the same last copy
- 💳 **Payment on the site:** card or Pix (Brazil's instant payment), on Stripe's page, in test mode
- 🗝️ **Shop panel:** the staff packs orders, changes prices and corrects stock
- ⚡ **Live:** what changes in the panel shows up in an open shop, with no reload
- 🛡️ **Open to visitors:** anyone can try it, within limits, and everything goes back to the start every hour
- 💬 **Plan B:** if the database is down, the books stay visible and the order goes through WhatsApp
- 📱 **Good on phones:** readable text and buttons that are easy to tap, in the shop and in the panel

### Try it in three steps

1. **Buy a book.** On the payment page, use the test card `4242 4242 4242 4242`, with any future date and any code. Do not
   use real data.
2. **Open the [panel](https://ateneu-loja.pages.dev/painel).** Your order is there, ready to be packed.
3. **Change a price** with the shop open in another tab, and watch it update by itself.

### The shop and the panel

<img src="docs/telas.webp" width="100%" alt="Four desktop screens: the home page in the dark theme, the Dom Casmurro page with the stock of each edition in the light theme, the orders in the panel in the dark theme and a price and stock change in the light theme.">

### On your phone

<img src="docs/celular.webp" width="100%" alt="Four phone screens: the Dom Casmurro page with its stock and the delivery choice with the total in the dark theme, the confirmed payment and the shop panel in the light theme.">

### How it works

<img src="docs/how-it-works.webp" width="100%" alt="The visitor picks books in the shop. The staff packs orders and sets prices in the panel. Shop and panel talk to the database, which keeps prices, stock and holds and exchanges notices with Stripe, where the test payment happens.">

> **The database decides, not the screen.** Prices and totals come from the database. Books are held for about 30 minutes,
> and only Stripe's signed notice confirms the payment. If it never comes, the books go back on the shelf.

### Which version fits each business

| | [Essential](https://github.com/bru-z/ateneu-e-cia) | Full (this one) |
|---|---|---|
| **Order** | Sent to WhatsApp, already written | Completed on the site |
| **Payment** | Arranged in the chat | Card or Pix, on the site |
| **Prices and stock** | Spreadsheet, with sold-out books marked by hand | Database, updated automatically |
| **Daily work** | In the chat | In the panel |
| **Good for** | Starting quickly, with few orders | Selling every day, with stock to track |

### Where to change each thing

| What | Where |
|---|---|
| **Prices and stock** | In the shop panel |
| **Database address and WhatsApp** | `site/js/config.js`. If you change the database, change `site/_headers` too |
| **Books** | `site/js/data.js` and then `supabase/gerar-dados.mjs` |
| **Shipping and limit per order** | The `settings` table, in the database |
| **Buying rules, limits and hourly reset** | `supabase/`, with [its own guide](supabase/README.md), in Portuguese |
| **Image shown when the link is shared** | `site/img/compartilhar.jpg` and the `og:url` and `og:image` lines in `site/index.html` |

Only the `site/` folder goes online. To run everything on your computer, follow the [database guide](supabase/README.md).

### How it was built

| Part | Technology |
|---|---|
| Shop, panel and order page | HTML, CSS and plain JavaScript |
| Database | Supabase (Postgres). Permissions and limits live in the database itself |
| Orders and payment notices | TypeScript functions, on Supabase |
| Payment | Stripe Checkout, in test mode. No card data goes through the site |
| Live updates | Supabase Realtime |
| Protection against bots | Cloudflare Turnstile |
| Hosting | Cloudflare Pages |

🤖 **Made with the help of AI.** The code was written and reviewed with artificial intelligence tools, under my
direction. I decided what the shop should do, who it is for and how it should look, and approved each step before the
next. This is how I work, and I prefer to make that clear from the start.

The database has 238 automated tests, covering permissions, the race for the last copy, repeated payments and limits. The
screens were tested in Chrome, on desktop and on phones from 320 px wide, also with the keyboard only and with the reduce
motion setting on. It has not been tested yet in Safari, in Firefox or with a screen reader.

**A real shop would also need** staff sign-in with a password, a verified payment account, refunds, invoices, shipping by
postcode, and return and privacy policies.

<p align="center"><img src="docs/divisoria.svg" width="420" alt=""></p>

## Créditos e licença · Credits and license

🇧🇷 Projeto criado por **[Bru Z.](https://github.com/bru-z)** com auxílio de IA. Você pode usar, copiar e adaptar para
fins **não comerciais**, como estudar, mantendo o arquivo [LICENSE](LICENSE) e o crédito. **Uso comercial não é
permitido** sem autorização. Vale a [PolyForm Noncommercial 1.0.0](LICENSE). A livraria, os preços, o endereço e os
eventos são inventados.

🇺🇸 Created by **[Bru Z.](https://github.com/bru-z)** with the help of AI. You may use, copy and adapt it for
**noncommercial** purposes, such as studying, as long as you keep the [LICENSE](LICENSE) file and the credit.
**Commercial use is not allowed** without permission. Licensed under [PolyForm Noncommercial 1.0.0](LICENSE). The
bookshop, prices, address and events are made up.

As letras (Cinzel, Cormorant Garamond, IM Fell English e Pinyon Script) vêm do Google Fonts e têm licença própria, a SIL
Open Font License. · The typefaces come from Google Fonts and have their own license, the SIL Open Font License.

<p align="center">Feito por · Made by <a href="https://github.com/bru-z">Bru Z.</a> 🩷</p>
