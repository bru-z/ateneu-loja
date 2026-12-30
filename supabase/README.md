# Banco da loja

| Arquivo | O que é |
|---|---|
| `migrations/` | Tabelas, regras e permissões, na ordem em que foram criadas |
| `seed.sql` | Os 343 livros, com preço e estoque de cada edição. É gerado, não edite à mão |
| `gerar-dados.mjs` | Escreve o `seed.sql` a partir de `js/data.js` |
| `tests/` | O que a chave pública pode ler e o que ela não pode mudar |
| `config.jsonc` | Configuração do banco de testes, neste computador |

## Testar neste computador

Precisa do Docker aberto e do Node instalado. Na pasta do projeto:

```
npx supabase start            liga o banco local
npx supabase test db          roda os testes
npx supabase db reset         recria o banco do zero
node supabase/gerar-dados.mjs refaz o seed.sql, se js/data.js mudar
npx supabase stop             desliga
```

Nada disso toca no banco da internet.
