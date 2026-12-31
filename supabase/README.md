# Banco, pagamento e painel da loja

| Arquivo | O que é |
|---|---|
| `migrations/` | Tabelas, regras e permissões, na ordem em que foram criadas |
| `seed.sql` | Os 343 livros, com preço e estoque de cada edição. É gerado, não edite à mão |
| `gerar-dados.mjs` | Escreve o `seed.sql` a partir de `site/js/data.js` |
| `functions/checkout` | Reserva os livros e abre, retoma ou cancela o pagamento no Stripe |
| `functions/stripe-webhook` | Recebe os avisos do Stripe e confirma ou cancela o pedido |
| `functions/expire-orders` | Encerra os pedidos vencidos que ficaram sem aviso |
| `agendamento.sql` | As rotinas do banco: pedidos vencidos, a cada cinco minutos, e volta ao início, a cada hora (só no projeto da internet) |
| `tests/` | Permissões, reserva, disputa pelo estoque, avisos repetidos, painel, limites e volta ao início |
| `config.jsonc` | Configuração do banco de testes e das funções |

## Como uma compra acontece

1. O site manda só os livros, as quantidades e a forma de entrega. Preço, frete e total saem do banco.
2. O banco reserva os livros e cria o pedido, tudo junto. Se faltar um livro, nada é reservado.
3. O Stripe recebe o pedido e mostra a página de pagamento, com cartão ou Pix. O prazo é de 31 minutos.
4. O aviso assinado do Stripe confirma o pedido. A volta do comprador para o site não confirma nada.
5. Sem pagamento, os livros voltam ao estoque uma única vez: por cancelamento, por aviso do Stripe ou pela rotina dos vencidos.

O link de pagamento só é entregue depois de o banco confirmar que o pedido continua em aberto, e um pedido com pagamento aberto só é cancelado depois de o Stripe encerrar esse pagamento. Assim, dois cliques, duas abas ou uma queda da internet não deixam um link valendo para um pedido cancelado. Se um Pix está em andamento, o pedido espera: não dá para pagar de novo, cancelar nem começar outro.

Cada navegador tem no máximo um pedido em aberto, mesmo com a loja em várias abas. O código de cada pedido sai do código do anterior, e o banco aceita um pedido só por código. O próximo só é usado depois de o anterior ser pago ou cancelado. Se o cancelamento chega ao banco antes do próprio pedido, o código fica anotado como recusado, e o pedido atrasado já entra cancelado.

O valor pago é comparado com o do pedido. Se for diferente, ou se o pagamento chegar depois do cancelamento, o pedido fica marcado como `revisar`.

A loja não pede nome, endereço nem e-mail. Cada pedido é aberto por um código secreto, guardado só no navegador de quem comprou; o banco guarda apenas o hash dele.

## O painel

`site/painel.html` mostra os pedidos e muda estoque e preço. Ele não lê nem altera tabelas: só chama quatro funções do banco.

| Função | O que faz |
|---|---|
| `panel_orders` | Os 100 últimos pedidos, as vendas do dia e quantos faltam separar |
| `panel_move_order` | Leva um pedido um passo adiante ou de volta: pago, separado, enviado |
| `panel_edit_edition` | Soma ou tira estoque (de 0 a 50) e muda o preço (de R$ 10 a R$ 500) |
| `panel_edition_history` | As 20 últimas mudanças de estoque de uma edição |

- **Quem entra:** qualquer visitante, com a entrada anônima do Supabase, porque este é um painel de demonstração. Em uma loja de verdade, `private.check_panel_access` precisa conferir se a pessoa é da equipe.
- **Duas pessoas ao mesmo tempo:** o estoque muda por soma, então uma venda feita com a tela aberta não é apagada. Um pedido só muda se ainda estiver na situação que a pessoa via.
- **Ao vivo:** preço e estoque chegam sozinhos às lojas abertas, pelo Realtime. Os pedidos do painel são consultados a cada 10 segundos.

## A demonstração aberta

Qualquer pessoa pode comprar e mexer no painel. Estes são os limites, todos conferidos no banco:

| O quê | Limite |
|---|---|
| Unidades de cada edição por pedido | 3 (`settings.max_per_item`) |
| Pedidos sem pagar | 2 por visitante e 25 na loja |
| Pedidos por visitante | 10 até a próxima limpeza |
| Mudanças no painel | 15 por minuto e 60 por hora para cada visitante; 400 por hora somando todos |

- **Entrada:** na primeira compra, ou ao abrir o painel, o visitante recebe uma entrada anônima do Supabase (`site/js/visita.js`). Antes dela, o Turnstile, da Cloudflare, confere se é uma pessoa. Quem só olha a loja não passa por isso.
- **Volta ao início:** a cada hora cheia, `private.reset_demo` devolve preços e estoque aos valores de `private.start_editions` e recria os pedidos de exemplo. Ficam os pedidos à espera de pagamento e os da última hora, com os livros deles fora do estoque. O código de um pedido apagado continua recusado por pelo menos 10 minutos, para uma aba atrasada não fazer o pedido de novo. Se eles somarem mais do que o estoque de partida (o painel pode ter aumentado), a diferença fica anotada em `start_editions.owed` e é descontada quando essas reservas voltarem. A compra feita depois da volta ao início não entra nessa conta: cancelada, devolve tudo.
- **Limpeza:** entradas anônimas com mais de um dia são apagadas na mesma rotina.

Para voltar ao início na hora: `select private.reset_demo();` no SQL Editor.

## Chaves secretas

Ficam só no painel do Supabase, em **Edge Functions > Secrets**. Nunca no código nem em arquivos.

| Nome | Valor |
|---|---|
| `STRIPE_KEY` | Chave de teste do Stripe. Uma chave real é recusada |
| `STRIPE_WEBHOOK_SECRET` | Segredo do endereço que recebe os avisos (`whsec_…`) |
| `SITE_URL` | Endereço do site. Só ele pode iniciar pagamentos |

A chave secreta do Turnstile fica em outro lugar do mesmo painel: **Authentication > Attack Protection**. A chave do site (`sitekey`) é pública e vai em `site/js/config.js`. No Turnstile, cada endereço em que o site abre precisa estar na lista de *hostnames*.

No projeto da internet, em **Authentication > Sign In / Providers**, a entrada anônima precisa estar ligada, e o cadastro por e-mail, desligado.

## Testar neste computador

Precisa do Docker aberto e do Node instalado. Na pasta do projeto:

```
npx supabase start            liga o banco local
npx supabase test db          roda os testes
npx supabase db reset         recria o banco do zero
node supabase/gerar-dados.mjs refaz o seed.sql, se site/js/data.js mudar
npx supabase stop             desliga
```

Nada disso toca no banco da internet. O Turnstile daqui usa uma chave de teste da Cloudflare, que aprova sempre: em `site/js/config.js`, use a chave de site `1x00000000000000000000AA`, sem registrar a troca em um commit. Se for rodar as funções aqui, use chaves inventadas: o Supabase CLI grava as que recebe em `supabase/.temp`.

Para abrir a loja, use um servidor local. Abrir o `index.html` direto não funciona:

```
python -m http.server 4173 --bind localhost --directory site
```

Depois, abra http://localhost:4173. O pagamento só começa no endereço que está em `SITE_URL`. Se ele for o do site publicado, a compra feita no seu computador segue pelo WhatsApp.

## Publicar

O Cloudflare Pages acompanha a branch `main` e põe no ar só a pasta `site/`, sem etapa de montagem.

| Ajuste no Cloudflare Pages | Valor |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Build command | vazio |
| Build output directory | `site` |

- `site/_headers` traz as regras de segurança do navegador: o site só carrega código dele mesmo e do Turnstile e só conversa com o banco da loja. **Ao trocar de projeto no Supabase, troque o endereço ali também.**
- O Cloudflare encurta os endereços: `/painel.html` abre como `/painel`. Os dois funcionam.
- Se o endereço do site mudar, atualize `SITE_URL` no Supabase, a lista de *hostnames* no Turnstile e as linhas `og:url` e `og:image` do `site/index.html`.
