// ---------- backend: Supabase (login próprio + banco com regras no servidor) ----------
(async () => {
  const CFG = { url: "__SUPA_URL__", key: "__SUPA_KEY__", slack: __SLACK__ };
  const SITE = location.origin + location.pathname;
  let started = false, recovering = /type=recovery/.test(location.hash);
  const A = id => document.getElementById(id);
  const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" } });
  const PT = {
    "Invalid login credentials": "E-mail ou senha incorretos. Se nunca criou senha, use o link por e-mail.",
    "Email not confirmed": "Confirme o e-mail pelo link que enviamos.",
    "Email rate limit exceeded": "Muitos e-mails enviados em pouco tempo. Espere alguns minutos e tente de novo.",
    "For security purposes, you can only request this after": "Espere um minuto antes de pedir outro link.",
    "Password should be at least": "A senha precisa ter pelo menos 8 caracteres.",
    "New password should be different": "A nova senha precisa ser diferente da atual.",
    "Signups not allowed": "Este e-mail não está cadastrado.",
  };
  const pt = e => { const m = String(e?.message || e || ""); const k = Object.keys(PT).find(k => m.includes(k)); return k ? PT[k] : "Não foi possível concluir. Tente de novo em instantes."; };
  const aErr = m => { A("a-err").textContent = m || ""; };
  function showAuth(step, msg) {
    A("app").hidden = true; A("auth").hidden = false; A("a-loading").hidden = true;
    ["a-login", "a-sent", "a-newpw", "a-wait"].forEach(id => A(id).hidden = id !== "a-" + step);
    if (step === "sent") A("a-sent-msg").innerHTML = msg;
    if (step === "wait") A("a-wait-msg").innerHTML = msg;
    aErr("");
  }
  A("a-slack").hidden = !CFG.slack;
  try { A("a-email").value = localStorage.getItem("gq27mail") || ""; } catch (e) {}
  const mail = () => A("a-email").value.trim().toLowerCase();
  const remember = () => { try { localStorage.setItem("gq27mail", mail()); } catch (e) {} };

  A("a-form-link").addEventListener("submit", async ev => {
    ev.preventDefault(); if (!mail()) return aErr("Digite seu e-mail."); remember();
    const b = ev.submitter; b.disabled = true;
    const { error } = await sb.auth.signInWithOtp({ email: mail(), options: { emailRedirectTo: SITE, shouldCreateUser: true } });
    b.disabled = false;
    if (error) return aErr(pt(error));
    showAuth("sent", `Enviamos um link de acesso para <b>${esc(mail())}</b>.`);
  });
  A("a-form-pw").addEventListener("submit", async ev => {
    ev.preventDefault(); if (!mail()) return aErr("Digite seu e-mail no campo acima."); remember();
    const { error } = await sb.auth.signInWithPassword({ email: mail(), password: A("a-pass").value });
    if (error) aErr(pt(error));
  });
  A("a-forgot").onclick = async () => {
    if (!mail()) return aErr("Digite seu e-mail no campo acima e toque de novo em “Esqueci minha senha”."); remember();
    const { error } = await sb.auth.resetPasswordForEmail(mail(), { redirectTo: SITE });
    if (error) return aErr(pt(error));
    showAuth("sent", `Enviamos um link para <b>${esc(mail())}</b> criar uma nova senha.`);
  };
  A("a-slack").onclick = () => sb.auth.signInWithOAuth({ provider: "slack_oidc", options: { redirectTo: SITE } });
  A("a-back").onclick = () => showAuth("login");
  A("a-out").onclick = A("acct-out").onclick = async () => { await sb.auth.signOut(); location.replace(SITE); };
  A("a-newpw").addEventListener("submit", async ev => {
    ev.preventDefault();
    if (A("a-pw1").value.length < 8) return aErr("A senha precisa ter pelo menos 8 caracteres.");
    if (A("a-pw1").value !== A("a-pw2").value) return aErr("As duas senhas não são iguais.");
    const { error } = await sb.auth.updateUser({ password: A("a-pw1").value });
    if (error) return aErr(pt(error));
    recovering = false; toast("Senha salva");
    const { data } = await sb.auth.getSession(); start(data.session);
  });
  A("a-form-ask").addEventListener("submit", async ev => {
    ev.preventDefault();
    const { data } = await sb.auth.getUser();
    const { error } = await sb.from("access_requests").upsert({ email: (data.user?.email || "").toLowerCase(), name: A("a-name").value.trim() });
    if (error) return aErr(pt(error));
    A("a-form-ask").hidden = true;
    A("a-wait-msg").innerHTML = "Pedido enviado. Quando o responsável liberar, é só abrir este link de novo.";
  });

  // ---------- adaptador: mesma interface usada pelo calendário ----------
  const mapErr = e => (e?.code === "42501" || /row-level security|permission/i.test(e?.message || "")) ? { code: "invalid_argument", message: "o banco recusou a gravação (" + (e?.message || e?.code) + ")" } : e;
  const subs = { events: [], all: [], mine: [] };
  let busy = null, again = false;
  async function refresh() {
    if (busy) { again = true; return busy; }
    busy = (async () => {
      try {
        if (subs.events.length) {
          const tp = await sb.from("meta").select("value").eq("key", "topics").maybeSingle();
          if (!tp.error) setTopics(tp.data?.value || {});
          const { data, error } = await sb.from("events").select("id,data");
          if (error) throw error;
          const snap = { docs: data.map(r => ({ id: r.id, data: () => r.data })), metadata: { fromCache: false } };
          for (const s of subs.events) await s.cb(snap);
        }
        if (subs.all.length) {
          const { data, error } = await sb.from("requests").select("uid,items");
          if (!error) { const snap = { docs: data.map(r => ({ id: r.uid, data: () => ({ items: r.items }) })) }; for (const s of subs.all) await s.cb(snap); }
        }
        for (const s of subs.mine) {
          const { data } = await sb.from("requests").select("items").eq("uid", s.uid).maybeSingle();
          s.cb({ exists: !!data, data: () => ({ items: data?.items || [] }) });
        }
      } catch (e) { subs.events.forEach(s => s.err && s.err(e)); }
      finally { busy = null; if (again) { again = false; setTimeout(refresh, 0); } }
    })();
    return busy;
  }
  const newId = () => "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  db = {
    collection(name) {
      if (name === "events") return {
        doc(id) {
          id = id || newId();
          return {
            async set(body) { const { error } = await sb.from("events").upsert({ id, data: body, updated_at: new Date().toISOString() }); if (error) throw mapErr(error); refresh(); },
            async delete() { const { error } = await sb.from("events").delete().eq("id", id); if (error) throw mapErr(error); refresh(); },
          };
        },
        onSnapshot(cb, err) { subs.events.push({ cb, err }); refresh(); return () => {}; },
      };
      if (name === "requests") return { onSnapshot(cb, err) { subs.all.push({ cb, err }); refresh(); return () => {}; } };
    },
    doc(path) {
      const uid = path.split("/")[1];
      return {
        async set(v) {
          const row = { uid, items: v.items, updated_at: new Date().toISOString() };
          if (me && uid !== me.id) {
            const { data, error } = await sb.from("requests").update(row).eq("uid", uid).select("uid");
            if (error) throw mapErr(error);
            if (!data?.length) throw new Error("pedido não encontrado");
          } else { const { error } = await sb.from("requests").upsert(row); if (error) throw mapErr(error); }
          refresh();
        },
        onSnapshot(cb) { subs.mine.push({ cb, uid }); refresh(); return () => {}; },
      };
    },
  };
  topicSetter = async (id, t) => { const { error } = await sb.rpc("set_event_topic", { p_id: id, p_t: t }); if (error) throw error; refresh(); };
  topicStore = { save: async v => { const { error } = await sb.from("meta").upsert({ key: "topics", value: v }); if (error) throw mapErr(error); } };
  user = { profiles: async ids => { const { data } = await sb.rpc("member_names", { ids }); return Object.fromEntries((data || []).map(r => [r.user_id, { name: r.name }])); } };
  saveFile = async (filename, data, mime) => {
    const url = URL.createObjectURL(new Blob([data], { type: mime || "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  setInterval(() => { if (started && document.visibilityState === "visible") refresh(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (started && document.visibilityState === "visible") refresh(); });

  // ---------- conta e usuários ----------
  let me = null, ALL_UN = {};
  const unitChips = (sel, key) => `<div class="uchips" data-uk="${esc(key)}"><button type="button" class="chipf all" data-u="*" aria-pressed="${!sel}">Todas</button>` +
    Object.entries(ALL_UN).map(([u, x]) => `<button type="button" class="chipf" data-u="${u}" aria-pressed="${!sel || sel.includes(u)}" style="color:var(--u-${u})" title="${esc(x.n)}"><span class="sw" style="background:var(--u-${u})"></span>${esc(SIG[u])}</button>`).join("") + `</div>`;
  const topicChips = (sel, key) => `<div class="tchips" data-tk="${esc(key)}"><button type="button" class="chipf all" data-u="*" aria-pressed="${!sel}">Todos</button>` +
    Object.entries(TIPOS).filter(([t]) => t !== "VIA").map(([t, n]) => `<button type="button" class="chipf t-${t}" data-u="${t}" aria-pressed="${!sel || sel.includes(t)}" style="color:var(--c)"><span class="sw" style="background:var(--c)"></span>${esc(n)}</button>`).join("") + `</div>`;
  function readChips(box) {
    const on = [...box.querySelectorAll("[data-u]:not([data-u='*'])")].filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.u);
    return on.length === box.querySelectorAll("[data-u]:not([data-u='*'])").length ? null : on;
  }
  function wireChips(box, onChange) {
    box.querySelectorAll("[data-u]").forEach(b => b.onclick = () => {
      const all = box.querySelector("[data-u='*']"), items = [...box.querySelectorAll("[data-u]:not([data-u='*'])")];
      if (b.dataset.u === "*") items.forEach(x => x.setAttribute("aria-pressed", "true"));
      else {
        const allOn = items.every(x => x.getAttribute("aria-pressed") === "true");
        if (allOn) items.forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
        else b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
        if (!items.some(x => x.getAttribute("aria-pressed") === "true")) b.setAttribute("aria-pressed", "true");
      }
      all.setAttribute("aria-pressed", items.every(x => x.getAttribute("aria-pressed") === "true"));
      onChange && onChange(readChips(box));
    });
  }
  // listas de múltipla escolha: o que cada usuário vê (a regra fica no banco)
  const TOP_ALL = () => Object.keys(TIPOS).filter(t => t !== "VIA");
  function filtroSets(m) {
    const t = new Set(Array.isArray(m?.topics) && m.topics.length ? m.topics.filter(x => TIPOS[x]) : TOP_ALL());
    if (m ? m.trips : true) t.add("VIA");
    const u = new Set(Array.isArray(m?.units) && m.units.length ? m.units : Object.keys(ALL_UN));
    const s = new Set(Array.isArray(m?.statuses) && m.statuses.length ? m.statuses : STATUS);
    return { t, u, s };
  }
  function filtroValores(S) {
    const tops = TOP_ALL().filter(x => S.t.has(x));
    return {
      topics: tops.length === TOP_ALL().length ? null : (tops.length ? tops : ["__nenhum"]),
      trips: S.t.has("VIA"),
      units: S.u.size === Object.keys(ALL_UN).length ? null : [...S.u],
      statuses: S.s.size === STATUS.length ? null : [...S.s],
    };
  }
  function userFilters(box, m, onSave) {
    const S = filtroSets(m); box._S = S;
    const salvar = async (qual) => {
      draw();
      if (!onSave) {
        const v = filtroValores(S), row = qual === "t" ? { topics: v.topics, trips: v.trips } : qual === "u" ? { units: v.units } : { statuses: v.statuses };
        const { error } = await sb.from("members").update(row).eq("email", box.dataset.mf);
        toast(error ? "Não foi possível salvar: " + (error.message || "") : "Salvo: " + (m?.name || box.dataset.mf));
      }
    };
    function draw() {
      ddBuild(box.querySelector('[data-dd="t"]'), { label: "Eventos", allLabel: "Todos", sel: S.t, allowNone: false, onChange: () => salvar("t"),
        items: Object.keys(TIPOS).map(t => ({ k: t, n: t === "VIA" ? "Viagens" : TIPOS[t], cls: "t-" + t, sw: "var(--c)" })) });
      empBuild(box.querySelector('[data-dd="e"]'), S.u, Object.keys(ALL_UN), () => salvar("u"));
      ddBuild(box.querySelector('[data-dd="u"]'), { label: "Unidades", allLabel: "Todas", sel: S.u, onChange: () => salvar("u"),
        items: Object.keys(ALL_UN).map(u => ({ k: u, n: ALL_UN[u]?.n || u, sub: SIG[u], sw: `var(--u-${u})` })) });
      ddBuild(box.querySelector('[data-dd="s"]'), { label: "Status", allLabel: "Todos", sel: S.s, onChange: () => salvar("s"),
        items: STATUS.map(x => ({ k: x, n: x })) });
    }
    draw();
  }
  function acctButton() {
    let b = A("acct");
    if (!b) {
      b = document.createElement("button"); b.id = "acct"; b.className = "acct"; b.type = "button";
      document.querySelector(".actions").appendChild(b);
      b.onclick = openAcct;
    }
    const ini = (me.name || me.email).split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("");
    b.innerHTML = `<span class="av">${esc(ini)}</span><span class="nm">${esc(me.name || me.email)}</span><span class="dot" id="acct-dot" hidden></span>`;
    b.setAttribute("aria-label", "Minha conta");
  }
  const ROLE = { owner: "Responsável (dono)", requester: "Colaborador · vê e pede alterações", viewer: "Leitor · só vê" };
  async function openAcct() {
    A("acct-err").textContent = ""; A("acct-pw1").value = A("acct-pw2").value = "";
    A("acct-me").innerHTML = `<b>${esc(me.name || "")}</b> · ${esc(me.email)}<br>${esc(ROLE[me.role] || "")}` + (me.role !== "owner" ? `<br>Unidades: ${esc(Array.isArray(me.units) && me.units.length ? me.units.map(u => ALL_UN[u]?.n || u).join(", ") : "todas")}<br>Tópicos: ${esc(Array.isArray(me.topics) && me.topics.length ? me.topics.map(t => TIPOS[t] || t).join(", ") : "todos")}<br>Status: ${esc(Array.isArray(me.statuses) && me.statuses.length ? me.statuses.join(", ") : "todos")}` : "");
    A("acct-users").hidden = me.role !== "owner";
    if (me.role === "owner") { userFilters(A("nu-flt"), { trips: false }, true); await loadUsers(); }
    A("acctdlg").showModal();
  }
  A("acct-pw-save").onclick = async () => {
    const p1 = A("acct-pw1").value, p2 = A("acct-pw2").value;
    if (p1.length < 8) return A("acct-err").textContent = "A senha precisa ter pelo menos 8 caracteres.";
    if (p1 !== p2) return A("acct-err").textContent = "As duas senhas não são iguais.";
    const { error } = await sb.auth.updateUser({ password: p1 });
    if (error) return A("acct-err").textContent = pt(error);
    A("acct-pw1").value = A("acct-pw2").value = ""; toast("Senha salva");
  };
  async function invite(email, name) {
    return sb.auth.signInWithOtp({ email, options: { emailRedirectTo: SITE, shouldCreateUser: true, data: { name } } });
  }
  async function loadUsers() {
    const [{ data: mem }, { data: asks }] = await Promise.all([
      sb.from("members").select("email,name,role,units,topics,statuses,trips,topic_edit,last_seen,invited_at").order("role").order("name"),
      sb.from("access_requests").select("email,name,at").order("at"),
    ]);
    A("acct-asks").innerHTML = (asks || []).length ? `<p class="note" style="margin:0 0 4px"><b>Pedidos de acesso</b></p>` + asks.map(a => `<div class="mrow"><div><b>${esc(a.name || "")}</b><div class="e">${esc(a.email)}</div></div><button class="btn primary" type="button" data-ok="${esc(a.email)}" data-nm="${esc(a.name || "")}">Liberar</button><button class="btn" type="button" data-ign="${esc(a.email)}">Ignorar</button></div>`).join("") : "";
    A("acct-list").innerHTML = (mem || []).map(m => `<div class="mrow"><div><b>${esc(m.name || "—")}</b><div class="e">${esc(m.email)} · ${m.last_seen ? "último acesso " + new Date(m.last_seen).toLocaleDateString("pt-BR") : "ainda não entrou"}</div></div>` +
      (m.role === "owner" ? `<span class="note">Dono</span><span></span>` :
        `<select data-role="${esc(m.email)}" aria-label="Acesso de ${esc(m.name || m.email)}"><option value="requester"${m.role === "requester" ? " selected" : ""}>Colaborador</option><option value="viewer"${m.role === "viewer" ? " selected" : ""}>Leitor</option></select><button class="btn danger" type="button" data-del="${esc(m.email)}" aria-label="Remover">✕</button>`) + `</div>` +
      (m.role !== "owner" ? `<div class="mun"><span class="note">O que esta pessoa vê:</span><div class="mflt" data-mf="${esc(m.email)}"><div class="fdd" data-dd="t"></div><div class="fdd" data-dd="e"></div><div class="fdd" data-dd="u"></div><div class="fdd" data-dd="s"></div></div></div><label class="mtrip note"><input type="checkbox" data-tedit="${esc(m.email)}"${m.topic_edit ? " checked" : ""}> Pode mudar o tópico</label>` : "") +
      (m.role !== "owner" && !m.last_seen ? `<button class="linkbtn" type="button" data-resend="${esc(m.email)}" data-nm="${esc(m.name || "")}">Reenviar link para ${esc(m.email)}</button>` : "")).join("");
    const dot = A("acct-dot"); if (dot) { dot.hidden = !(asks || []).length; dot.textContent = (asks || []).length; }
    A("acct-asks").querySelectorAll("[data-ok]").forEach(b => b.onclick = async () => {
      const { error } = await sb.from("members").upsert({ email: b.dataset.ok, name: b.dataset.nm, role: "requester" });
      if (error) return A("acct-err").textContent = pt(error);
      await sb.from("access_requests").delete().eq("email", b.dataset.ok);
      toast("Acesso liberado"); loadUsers();
    });
    A("acct-asks").querySelectorAll("[data-ign]").forEach(b => b.onclick = async () => { await sb.from("access_requests").delete().eq("email", b.dataset.ign); loadUsers(); });
    A("acct-list").querySelectorAll("[data-role]").forEach(s => s.onchange = async () => {
      const { error } = await sb.from("members").update({ role: s.value }).eq("email", s.dataset.role);
      toast(error ? "Não foi possível mudar o acesso" : "Acesso atualizado");
    });
    const MEM = Object.fromEntries((mem || []).map(m => [m.email, m]));
    A("acct-list").querySelectorAll("[data-mf]").forEach(box => userFilters(box, MEM[box.dataset.mf]));
    A("acct-list").querySelectorAll(".uchips").forEach(box => wireChips(box, async units => {
      const { error } = await sb.from("members").update({ units }).eq("email", box.dataset.uk);
      toast(error ? "Não foi possível salvar as unidades" : (units ? `Unidades: ${units.map(u => SIG[u]).join(", ")}` : "Todas as unidades"));
    }));
    A("acct-list").querySelectorAll(".tchips").forEach(box => wireChips(box, async topics => {
      const { error } = await sb.from("members").update({ topics }).eq("email", box.dataset.tk);
      toast(error ? "Não foi possível salvar os tópicos" : (topics ? `Tópicos: ${topics.map(t => TIPOS[t] || t).join(", ")}` : "Todos os tópicos"));
    }));
    A("acct-list").querySelectorAll("[data-trips]").forEach(c => c.onchange = async () => {
      const { error } = await sb.from("members").update({ trips: c.checked }).eq("email", c.dataset.trips);
      toast(error ? "Não foi possível salvar" : (c.checked ? "Agora vê as viagens" : "Viagens ocultas para esta pessoa"));
    });
    A("acct-list").querySelectorAll("[data-tedit]").forEach(c => c.onchange = async () => {
      const { error } = await sb.from("members").update({ topic_edit: c.checked }).eq("email", c.dataset.tedit);
      toast(error ? "Não foi possível salvar" : (c.checked ? "Pode mudar o tópico dos eventos" : "Mudança de tópico só por pedido"));
    });
    A("acct-list").querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Remover?"; return; }
      const { error } = await sb.from("members").delete().eq("email", b.dataset.del);
      toast(error ? "Não foi possível remover" : "Acesso removido"); loadUsers();
    });
    A("acct-list").querySelectorAll("[data-resend]").forEach(b => b.onclick = async () => {
      const { error } = await invite(b.dataset.resend, b.dataset.nm);
      toast(error ? pt(error) : "Link reenviado");
    });
  }
  A("nu-add").onclick = async () => {
    const email = A("nu-email").value.trim().toLowerCase(), name = A("nu-name").value.trim(), role = A("nu-role").value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return A("acct-err").textContent = "Digite um e-mail válido.";
    A("nu-add").disabled = true;
    const fv = filtroValores(A("nu-flt")._S);
    const { error } = await sb.from("members").upsert({ email, name: name || null, role, ...fv });
    if (error) { A("nu-add").disabled = false; return A("acct-err").textContent = pt(error); }
    await sb.from("access_requests").delete().eq("email", email);
    const r = await invite(email, name);
    A("nu-add").disabled = false;
    A("nu-email").value = A("nu-name").value = ""; userFilters(A("nu-flt"), { trips: false }, true);
    A("acct-err").textContent = r.error ? `Cadastrado, mas o e-mail não saiu agora (${pt(r.error)}). Use “Reenviar link” depois.` : "";
    toast(r.error ? "Cadastrado" : "Cadastrado e link enviado");
    loadUsers();
  };

  // ---------- início ----------
  let starting = null;
  function start(session) {
    if (!session || recovering || started) return;
    return starting || (starting = start0(session).finally(() => { starting = null; }));
  }
  async function start0(session) {
    if (started) return;
    const { data: role, error } = await sb.rpc("claim_member");
    if (error) { showAuth("login"); return aErr("Não foi possível verificar seu acesso. Tente de novo."); }
    if (!role) {
      const email = session.user.email || "";
      showAuth("wait", `Você entrou como <b>${esc(email)}</b>, mas este e-mail ainda não tem acesso ao cronograma.`);
      const { data: ask } = await sb.from("access_requests").select("email").eq("email", email.toLowerCase()).maybeSingle();
      if (ask) { A("a-form-ask").hidden = true; A("a-wait-msg").innerHTML += "<br><br>Seu pedido de acesso já foi enviado. Aguarde a liberação."; }
      return;
    }
    started = true;
    me = { ...role, id: session.user.id };
    const { data: meta } = await sb.from("meta").select("value").eq("key", "static").maybeSingle();
    STATIC = meta?.value || { un: {}, fer: {} };
    ALL_UN = { ...STATIC.un };
    if (me.role !== "owner" && Array.isArray(me.units) && me.units.length)
      STATIC.un = Object.fromEntries(Object.entries(STATIC.un).filter(([u]) => me.units.includes(u)));
    if (me.role !== "owner" && Array.isArray(me.statuses) && me.statuses.length) { const ok = STATUS.filter(x => me.statuses.includes(x)); STATUS.splice(0, STATUS.length, ...ok); state.st = new Set(STATUS); }
    if (me.role !== "owner" && Array.isArray(me.topics) && me.topics.length) { topicAllow = me.topics; applyTopicAllow(); }
    if (me.role !== "owner" && !me.trips) { // viagens só para quem o dono liberar
      delete TIPOS.VIA; state.types.delete("VIA");
      const v = A("i-via"); if (v) { v.checked = false; v.closest("label").style.display = "none"; }
    }
    loadPrefs(); unitColors();
    $("f-u").innerHTML = Object.entries(STATIC.un).map(([u, x]) => `<option value="${u}">${esc(x.n)}</option>`).join("");
    renderFilters();
    A("auth").hidden = true; A("app").hidden = false;
    $("csv").hidden = false; ICS_OK = true; $("ics").hidden = false;
    myId = me.id; isOwner = me.role === "owner"; canRequest = me.role === "requester"; canTopic = isOwner || !!me.topic_edit;
    acctButton();
    applyPerm();
    if (isOwner) {
      db.collection("requests").onSnapshot(async snap => { REQ = snap.docs.flatMap(d => (d.data().items || []).map(x => ({ ...x, uid: d.id }))); await refreshProfiles(); renderRequests(); });
      loadUsers();
    } else if (canRequest) {
      db.doc("requests/" + myId).onSnapshot(snap => { MYREQ = (snap.exists && snap.data().items) || []; renderRequests(); });
    }
    db.collection("events").onSnapshot(async snap => {
      rebuild(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setStatus("", `Sincronizado · ${EV.length} eventos`);
      loaded = true;
      if (!EV.length) loadMsg = `<div class="empty">Nenhum evento cadastrado ainda.</div>`;
      await refreshProfiles();
      renderAll();
    }, () => { setStatus("err", "Sem conexão. A página tenta de novo sozinha."); });
  }
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { recovering = true; showAuth("newpw"); return; }
    if (event === "SIGNED_IN" || event === "INITIAL_SESSION") setTimeout(() => start(session), 0);
    if (event === "SIGNED_OUT") { started = false; showAuth("login"); }
  });
  if (recovering) showAuth("newpw");
  const { data } = await sb.auth.getSession();
  if (!data.session) { const h = location.hash; if (/error_description=/.test(h)) { showAuth("login"); aErr("O link expirou ou já foi usado. Peça um novo."); history.replaceState(null, "", SITE); } else if (!/access_token=/.test(h)) showAuth("login"); }
})();
