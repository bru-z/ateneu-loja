/* =========================================================
   ATENEU & CIA. — Ligação ao vivo com o banco
   =========================================================
   Quando alguém compra ou muda o estoque no painel, as lojas abertas recebem a mudança na hora.
   Se a ligação falhar, o site continua funcionando com os dados de quando foi aberto.
   ========================================================= */
const Live = (() => {
  "use strict";

  const db = Comum.shop.banco || {};

  // a biblioteca do Supabase é grande para a primeira tela: só é baixada quando alguém precisa dela
  let lib;
  const library = () => lib ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "js/vendor/supabase-2.121.0.js";
    s.onload = () => resolve(supabase);
    s.onerror = () => { lib = null; s.remove(); reject(new Error("a biblioteca não carregou")); };
    document.head.append(s);
  });

  // onChange recebe uma lista de { book_id, kind, price_cents, stock }
  async function watchEditions(onChange) {
    try {
      const { createClient } = await library();
      const client = createClient(db.endereco, db.chave, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "ateneu-live" } });
      client.channel("edicoes")
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "editions" }, change => onChange([change.new]))
        // O banco avisa quando começa a mandar as mudanças, na primeira ligação e sempre que ela cai e volta.
        // O que mudou antes disso não chega sozinho: é buscado aqui.
        .on("system", {}, notice => { if (notice.status === "ok") Catalog.editions().then(onChange, () => {}); })
        .subscribe();
    } catch (e) {
      console.warn(`Sem atualização ao vivo (${e.message}).`);
    }
  }

  return { library, watchEditions };
})();
