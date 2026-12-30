/* =========================================================
   DADOS DA LOJA — o WhatsApp e o banco de dados
   ========================================================= */
const LOJA = {
  nome: "Ateneu & Cia.",

  // Número que recebe os pedidos: 55 + DDD + número, só algarismos, entre as aspas.
  // Vazio: o WhatsApp abre com o pedido escrito e pede para escolher o contato.
  whatsapp: "",

  // Projeto no Supabase. A chave é a pública (sb_publishable_), feita para ficar à vista no site:
  // quem decide o que ela pode ler são as permissões em supabase/migrations.
  // A chave secreta (sb_secret_) nunca entra aqui nem em nenhum arquivo do projeto.
  banco: {
    endereco: "https://oulvkqtveiovteinnueo.supabase.co",
    chave: "sb_publishable_n8D-Ng6VT2ANZi6sArkoWg_cWm9IAr4",

    // Chave do site (sitekey) no Turnstile, da Cloudflare: também é pública. A secreta fica só no painel do Supabase.
    // Vazia: a compra e o painel não fazem a conferência contra robôs.
    turnstile: "0x4AAAAAAHJdttIIihBdMVxg"
  }
};
