/* =========================================================
   ATENEU & CIA. — Entrada de visitante
   =========================================================
   Quem compra ou abre o painel recebe uma entrada anônima do Supabase: sem nome, e-mail ou senha.
   Ela só serve para aplicar os limites da demonstração. Quem apenas olha a loja não passa por aqui.
   Antes da entrada, o Turnstile (Cloudflare) confere se é uma pessoa. Quase sempre, sem pedir nada.
   ========================================================= */
const Visitor = (() => {
  "use strict";

  const KEY = "ateneu-visit";
  const db = Comum.shop.banco || {};
  const PATIENCE = 15000; // rede travada: depois disso, a tela oferece outro caminho
  let client;

  /* ---------------- Conferência contra robôs ---------------- */
  let script;
  const turnstileScript = () => script ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    const fail = () => { clearTimeout(timer); script = null; s.remove(); reject(new Error("a conferência contra robôs não carregou")); };
    const timer = setTimeout(fail, PATIENCE);
    s.onload = () => { clearTimeout(timer); resolve(turnstile); };
    s.onerror = fail;
    document.head.append(s);
  });

  // box: onde a conferência aparece, se precisar de um clique
  async function check(box) {
    const api = await turnstileScript();
    let widget, timer;
    box.innerHTML = `<p role="status"></p><div></div>`;
    try {
      return await new Promise((resolve, reject) => {
        const fail = why => () => reject(new Error(`conferência contra robôs: ${why}`));
        timer = setTimeout(fail("demorou demais"), 20000);
        widget = api.render(box.lastElementChild, {
          sitekey: db.turnstile, language: "pt-br", theme: document.documentElement.dataset.theme,
          size: box.clientWidth < 300 ? "compact" : "flexible", // a versão larga não encolhe abaixo de 300px
          appearance: "interaction-only", retry: "never",
          callback: resolve,
          "error-callback": code => { fail(`erro ${code}`)(); return true; },
          "unsupported-callback": fail("navegador sem suporte"),
          // precisa de um clique: a pessoa tem o tempo que quiser
          "before-interactive-callback": () => {
            clearTimeout(timer);
            box.firstElementChild.textContent = "Só uma conferência, para saber que você não é um robô:";
          }
        });
      });
    } finally {
      clearTimeout(timer);
      if (widget) api.remove(widget);
      box.innerHTML = "";
    }
  }

  /* ---------------- Entrada ---------------- */
  // já entrou neste navegador, em outra visita ou em outra página
  const known = () => !!Comum.store.get(KEY, null);

  async function enter(box) {
    const { createClient } = await Live.library();
    client ??= createClient(db.endereco, db.chave, {
      auth: { storageKey: KEY, detectSessionInUrl: false },
      global: { fetch: (url, o) => fetch(url, { ...o, signal: o?.signal || AbortSignal.timeout(PATIENCE) }) }
    });
    const { data } = await client.auth.getSession();
    if (data.session) return data.session;
    const captchaToken = db.turnstile ? await check(box) : undefined;
    const res = await client.auth.signInAnonymously({ options: { captchaToken } });
    if (res.error) throw res.error;
    return res.data.session;
  }

  // Faz uma chamada em nome do visitante. call recebe (cliente, entrada) e devolve algo com status.
  // Se a entrada venceu ou foi apagada, faz outra e tenta mais uma vez.
  async function run(call, box) {
    const session = await enter(box);
    const res = await call(client, session);
    if (res.status !== 401 && res.status !== 403) return res;
    await client.auth.signOut({ scope: "local" });
    return call(client, await enter(box));
  }

  return { known, run };
})();
