// ---------- instalar como app (computador e celular) ----------
(() => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const sozinho = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (sozinho) return;
  let prompt = null;
  const ICO = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" style="vertical-align:-2px"><rect x="1.5" y="2" width="13" height="9" rx="1.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M5.5 14h5M8 11v3M8 4v4.2M6.2 6.6 8 8.4l1.8-1.8" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function botoes() {
    let h = document.getElementById("inst");
    if (!h) {
      h = document.createElement("button"); h.id = "inst"; h.className = "btn"; h.type = "button";
      h.title = "Instalar o Cronograma GQ como aplicativo neste computador"; h.setAttribute("aria-label", "Instalar app");
      h.innerHTML = ICO + '<span class="lbl"> Instalar app</span>';
      const a = document.querySelector(".actions"); if (a) a.insertBefore(h, a.firstChild);
      h.onclick = instalar;
    }
    let l = document.getElementById("a-inst");
    if (!l) {
      l = document.createElement("button"); l.id = "a-inst"; l.className = "btn"; l.type = "button";
      l.innerHTML = ICO + " Instalar o app neste computador";
      l.style.cssText = "justify-self:center;font-size:13px";
      const c = document.querySelector(".auth-card"); if (c) c.appendChild(l);
      l.onclick = instalar;
    }
    return [h, l];
  }
  async function instalar() {
    if (!prompt) return;
    prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") esconder();
    prompt = null;
  }
  const esconder = () => ["inst", "a-inst"].forEach(id => { const e = document.getElementById(id); if (e) e.hidden = true; });
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; botoes().forEach(b => b.hidden = false); });
  addEventListener("appinstalled", esconder);
})();
