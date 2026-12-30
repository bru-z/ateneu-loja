/* =========================================================
   ATENEU & CIA. — Peças usadas pela loja, pela página do pedido e pelo painel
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

  // quantos há em estoque; sem o banco, a quantidade é desconhecida (null) e nada é mostrado
  const stockLabel = n => n === null ? "" :
    `<small class="edition__stock ${n && n <= 3 ? "is-low" : ""}">${n === 0 ? "Esgotado" : n === 1 ? "Última unidade" : n <= 3 ? `Restam ${n}` : `${n} em estoque`}</small>`;

  function toast(msg, ic = "book") {
    const box = $("#toasts");
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = `${icon(ic)}<span>${esc(msg)}</span>`;
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, 2600);
  }

  // Redesenha um pedaço da página sem tirar o foco do teclado de onde estava.
  function keepFocus(redraw) {
    const a = document.activeElement;
    const box = a.closest("[id]:not(:focus)");
    const same = a.id ? `#${a.id}` : a.name ? `[name="${a.name}"][value="${a.value}"]` : Object.entries(a.dataset).map(([k, v]) => `[data-${k}="${v}"]`).join("");
    redraw();
    if (!a.isConnected && same && box?.isConnected) $(same, box)?.focus({ preventScroll: true });
  }

  // a demonstração volta ao início a cada hora cheia (supabase/agendamento.sql)
  const nextReset = () => new Date(Math.ceil(Date.now() / 36e5) * 36e5).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  const storage = area => ({
    get(k, d) { try { const v = window[area].getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { window[area].setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }
  });
  const store = storage("localStorage"), tabStore = storage("sessionStorage"); // o segundo vale só para esta aba

  // se js/config.js tiver um erro de digitação, o site abre do mesmo jeito, sem o número e sem o banco
  const shop = (typeof LOJA === "object" && LOJA) || {};

  const savedTheme = store.get("ateneu-theme", null);
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;

  return { $, $$, brl, esc, icon, sumsHTML, stockLabel, toast, keepFocus, nextReset, store, tabStore, shop };
})();
