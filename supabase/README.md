# Banco e pagamento da loja

| Arquivo | O que é |
|---|---|
| `migrations/` | Tabelas, regras e permissões, na ordem em que foram criadas |
| `seed.sql` | Os 343 livros, com preço e estoque de cada edição. É gerado, não edite à mão |
| `gerar-dados.mjs` | Escreve o `seed.sql` a partir de `js/data.js` |
| `functions/checkout` | Reserva os livros e abre, retoma ou cancela o pagamento no Stripe |
| `functions/stripe-webhook` | Recebe os avisos do Stripe e confirma ou cancela o pedido |
| `functions/expire-orders` | Encerra os pedidos vencidos que ficaram sem aviso |
| `agendamento.sql` | Faz o banco chamar `expire-orders` a cada cinco minutos (só no projeto da internet) |
| `tests/` | Permissões, reserva, disputa pelo estoque e avisos repetidos |
| `config.jsonc` | Configuração do banco de testes e das funções |

## Como uma compra acontece

1. O site manda só os livros, as quantidades e a forma de entrega. Preço, frete e total saem do banco.
2. O banco reserva os livros e cria o pedido, tudo junto. Se faltar um livro, nada é reservado.
3. O Stripe recebe o pedido e mostra a página de pagamento, com cartão ou Pix. O prazo é de 31 minutos.
4. O aviso assinado do Stripe confirma o pedido. A volta do comprador para o site não confirma nada.
5. Sem pagamento, os livros voltam ao estoque uma única vez: por cancelamento, por aviso do Stripe ou pela rotina dos vencidos.

O valor pago é comparado com o do pedido. Se for diferente, ou se o pagamento chegar depois do cancelamento, o pedido fica marcado como `revisar`.

A loja não pede nome, endereço nem e-mail. Cada pedido é aberto por um código secreto, guardado só no navegador de quem comprou; o banco guarda apenas o hash dele.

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
