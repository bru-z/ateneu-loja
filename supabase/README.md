# Banco, pagamento e painel da loja

| Arquivo | O que é |
|---|---|
| `migrations/` | Tabelas, regras e permissões, na ordem em que foram criadas |
| `seed.sql` | Os 343 livros, com preço e estoque de cada edição. É gerado, não edite à mão |
| `gerar-dados.mjs` | Escreve o `seed.sql` a partir de `js/data.js` |
| `functions/checkout` | Reserva os livros e abre, retoma ou cancela o pagamento no Stripe |
| `functions/stripe-webhook` | Recebe os avisos do Stripe e confirma ou cancela o pedido |
| `functions/expire-orders` | Encerra os pedidos vencidos que ficaram sem aviso |
| `agendamento.sql` | Faz o banco chamar `expire-orders` a cada cinco minutos (só no projeto da internet) |
| `tests/` | Permissões, reserva, disputa pelo estoque, avisos repetidos e painel |
| `config.jsonc` | Configuração do banco de testes e das funções |

## Como uma compra acontece

1. O site manda só os livros, as quantidades e a forma de entrega. Preço, frete e total saem do banco.
2. O banco reserva os livros e cria o pedido, tudo junto. Se faltar um livro, nada é reservado.
3. O Stripe recebe o pedido e mostra a página de pagamento, com cartão ou Pix. O prazo é de 31 minutos.
4. O aviso assinado do Stripe confirma o pedido. A volta do comprador para o site não confirma nada.
5. Sem pagamento, os livros voltam ao estoque uma única vez: por cancelamento, por aviso do Stripe ou pela rotina dos vencidos.

O valor pago é comparado com o do pedido. Se for diferente, ou se o pagamento chegar depois do cancelamento, o pedido fica marcado como `revisar`.

A loja não pede nome, endereço nem e-mail. Cada pedido é aberto por um código secreto, guardado só no navegador de quem comprou; o banco guarda apenas o hash dele.

## O painel

`painel.html` mostra os pedidos e muda estoque e preço. Ele não lê nem altera tabelas: só chama quatro funções do banco.

| Função | O que faz |
|---|---|
| `panel_orders` | Os 100 últimos pedidos, as vendas do dia e quantos faltam separar |
| `panel_move_order` | Leva um pedido um passo adiante ou de volta: pago, separado, enviado |
| `panel_edit_edition` | Soma ou tira estoque (de 0 a 50) e muda o preço (de R$ 10 a R$ 500) |
| `panel_edition_history` | As 20 últimas mudanças de estoque de uma edição |

- **Quem entra:** qualquer visitante, com a entrada anônima do Supabase, porque este é um painel de demonstração. Em uma loja de verdade, `private.check_panel_access` precisa conferir se a pessoa é da equipe.
- **Duas pessoas ao mesmo tempo:** o estoque muda por soma, então uma venda feita com a tela aberta não é apagada. Um pedido só muda se ainda estiver na situação que a pessoa via.
- **Ao vivo:** preço e estoque chegam sozinhos às lojas abertas, pelo Realtime. Os pedidos do painel são consultados a cada 10 segundos.

**Antes de aplicar o painel na internet:** faltam o limite de uso por visitante e a volta automática ao estado inicial. Sem eles, qualquer pessoa pode esvaziar o estoque.

## Chaves secretas

Ficam só no painel do Supabase, em **Edge Functions > Secrets**. Nunca no código nem em arquivos.

| Nome | Valor |
|---|---|
| `STRIPE_KEY` | Chave de teste do Stripe. Uma chave real é recusada |
| `STRIPE_WEBHOOK_SECRET` | Segredo do endereço que recebe os avisos (`whsec_…`) |
| `SITE_URL` | Endereço do site. Só ele pode iniciar pagamentos |

## Testar neste computador

Precisa do Docker aberto e do Node instalado. Na pasta do projeto:

```
npx supabase start            liga o banco local
npx supabase test db          roda os testes
npx supabase db reset         recria o banco do zero
node supabase/gerar-dados.mjs refaz o seed.sql, se js/data.js mudar
npx supabase stop             desliga
```

Nada disso toca no banco da internet. Se for rodar as funções aqui, use chaves inventadas: o Supabase CLI grava as que recebe em `supabase/.temp`.

Para abrir a loja com pagamento, use um servidor local (abrir o `index.html` direto não funciona, porque o endereço precisa ser o de `SITE_URL`):

```
python -m http.server 4173 --bind localhost
```

Depois, abra http://localhost:4173.
