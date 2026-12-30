/* =========================================================
   ATENEU & CIA. — Peças usadas pela loja e pela página do pedido
   ========================================================= */
const Comum = (() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const brl = cents => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = id => `<svg class="ic"><use href="#i-${id}"/></svg>`;
  const sumsHTML = (subtotal, way, shipping) => `<div><dt>Subtotal</dt><dd>${brl(subtotal)}</dd></div>
    <div><dt>${way === "retirada" ? "Retirada" : "Entrega"}</dt><dd>${shipping ? brl(shipping) : "grátis"}</dd></div>
    <div class="subtotal"><dt>Total</dt><dd class="price">${brl(subtotal + shipping)}</dd></div>`;

  const storage = area => ({
    get(k, d) { try { const v = window[area].getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { window[area].setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }
  });
  const store = storage("localStorage"), tabStore = storage("sessionStorage"); // o segundo vale só para esta aba

  // se js/config.js tiver um erro de digitação, o site abre do mesmo jeito, sem o número e sem o banco
  const shop = (typeof LOJA === "object" && LOJA) || {};

  const savedTheme = store.get("ateneu-theme", null);
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;

  return { $, $$, brl, esc, icon, sumsHTML, store, tabStore, shop };
})();
