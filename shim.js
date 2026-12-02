/* Tu Panel · capa que sustituye a Claude.
   Da al panel lo mismo que le daba window.claude dentro de Claude:
   - use("db")   → documentos guardados en tu Supabase (con copia local y cola sin conexión)
   - use("mcp")  → puente de Google Tasks, Google Calendar y Hevy (todo por el mismo puente)
   - use("sample") → asistente con tu clave de Anthropic (fase 3; de momento no disponible)
   Incluye el login (correo + contraseña), la copia de seguridad y el service worker. */
(function () {
  "use strict";
  var CFG = window.TP_CONFIG || {};
  var LS = window.localStorage;
  var SKEY = "tp-session", CKEY = "tp-cache:", DKEY = "tp-dirty:", LKEY = "tp-lastmail";
  var BRIDGE_SERVER = "Puente de Alex";
  var configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && CFG.SUPABASE_ANON_KEY.indexOf("PEGA_") !== 0);

  /* ---------------- helpers ---------------- */
  function jget(k) { try { return JSON.parse(LS.getItem(k) || "null"); } catch (e) { return null; } }
  function jset(k, v) { try { LS.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function canon(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
  }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  var base = function () { return String(CFG.SUPABASE_URL || "").replace(/\/$/, ""); };
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function netErr(e) { return !(e && e.http); }

  /* ---------------- sesión ---------------- */
  var session = jget(SKEY); // {access, refresh, exp, uid, email}
  var refreshing = null;

  function saveSession(j) {
    session = {
      access: j.access_token, refresh: j.refresh_token,
      exp: Date.now() + (j.expires_in || 3600) * 1000,
      uid: j.user && j.user.id, email: j.user && j.user.email
    };
    jset(SKEY, session);
  }
  async function authCall(path, body) {
    var r = await fetch(base() + "/auth/v1/" + path, {
      method: "POST",
      headers: { apikey: CFG.SUPABASE_ANON_KEY, "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) { var e = new Error(j.error_description || j.msg || j.message || "auth"); e.http = r.status; e.code = j.error_code || j.error; throw e; }
    return j;
  }
  async function signIn(email, pass) {
    var j = await authCall("token?grant_type=password", { email: email, password: pass });
    saveSession(j);
    jset(LKEY, email);
  }
  function refreshSession() {
    if (refreshing) return refreshing;
    refreshing = (async function () {
      try {
        var j = await authCall("token?grant_type=refresh_token", { refresh_token: session.refresh });
        saveSession(j);
      } catch (e) {
        if (e.http && e.http >= 400 && e.http < 500) { clearSession(false); throw Object.assign(e, { expired: true }); }
        throw e; // sin red: seguimos con lo que hay
      } finally { refreshing = null; }
    })();
    return refreshing;
  }
  function clearSession(wipe) {
    var uid = session && session.uid;
    session = null;
    try { LS.removeItem(SKEY); } catch (e) {}
    if (wipe && uid) {
      Object.keys(LS).forEach(function (k) { if (k.indexOf(CKEY + uid) === 0 || k.indexOf(DKEY + uid) === 0) LS.removeItem(k); });
    }
  }
  async function token() {
    if (!session) throw Object.assign(new Error("sin sesión"), { expired: true });
    if (session.exp - 60000 < Date.now()) { try { await refreshSession(); } catch (e) { if (e.expired) { askLogin(); throw e; } } }
    return session && session.access;
  }

  /* ---------------- login ---------------- */
  var readyResolve, readyP = new Promise(function (r) { readyResolve = r; });
  var overlay = null;
  var CSS = ".tp-login{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:#1b1040 radial-gradient(120% 60% at 100% 0%,#3a1e7a 0%,transparent 60%);color:#fff6ec;font-family:Manrope,system-ui,sans-serif}" +
    ".tp-login form{width:100%;max-width:340px;text-align:center}" +
    ".tp-login img{width:104px;height:104px;border-radius:26px;box-shadow:0 10px 40px #ff9a2a40}" +
    ".tp-login h1{font:800 28px 'Bricolage Grotesque',system-ui,sans-serif;margin:16px 0 4px}" +
    ".tp-login p{margin:0 0 18px;color:#b8acd9;font-size:14px}" +
    ".tp-login input{display:block;width:100%;margin:0 0 10px;padding:14px;border-radius:14px;border:2px solid #433282;background:#2b1c5c;color:#fff6ec;font:600 16px Manrope,system-ui,sans-serif}" +
    ".tp-login input:focus{outline:none;border-color:#ffd23f}" +
    ".tp-login button{width:100%;min-height:50px;margin-top:4px;border-radius:14px;background:#ffd23f;color:#2a1a00;font:800 16px Manrope,system-ui,sans-serif;border:0;cursor:pointer}" +
    ".tp-login button[disabled]{opacity:.6}" +
    ".tp-login .err{min-height:20px;margin:10px 0 0;color:#ff9aa8;font-size:13px}" +
        ".tp-sheetx small{color:#b8acd9}" +
    ".tp-sheetx .row{display:flex;gap:8px}.tp-sheetx .row .btn{flex:1}";
  function injectCss() {
    if (document.getElementById("tp-css")) return;
    var s = document.createElement("style"); s.id = "tp-css"; s.textContent = CSS; document.head.appendChild(s);
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  var ERR = {
    400: "Correo o contraseña incorrectos.", 401: "Correo o contraseña incorrectos.", 422: "Revisa el correo y la contraseña.",
    429: "Demasiados intentos. Espera un minuto y vuelve a probar."
  };
  function askLogin(note) {
    injectCss();
    if (overlay) return;
    var email = el("input", { type: "email", name: "email", autocomplete: "username", placeholder: "Correo", inputmode: "email", required: "" });
    var pass = el("input", { type: "password", name: "password", autocomplete: "current-password", placeholder: "Contraseña", required: "" });
    var err = el("div", { class: "err", role: "alert", text: !configured ? "Falta pegar la clave pública de Supabase en config.js (mira la guía)." : (note || "") });
    var btn = el("button", { type: "submit", text: "Entrar" });
    email.value = jget(LKEY) || "";
    var form = el("form", { onsubmit: async function (ev) {
      ev.preventDefault();
      if (!configured) return;
      btn.disabled = true; err.textContent = "";
      try {
        await signIn(email.value.trim(), pass.value);
        overlay.remove(); overlay = null; readyResolve();
      } catch (e) {
        err.textContent = netErr(e) ? "Sin conexión. Inténtalo cuando tengas internet." : (ERR[e.http] || "No se ha podido entrar (" + e.http + ").");
      }
      btn.disabled = false;
    } }, [
      el("img", { src: "icons/icon-192.png", alt: "", width: "104", height: "104" }),
      el("h1", { text: "Tu Panel" }),
      el("p", { text: "Entra con tu cuenta para ver tus datos." }),
      email, pass, btn, err
    ]);
    overlay = el("div", { class: "tp-login" }, [form]);
    document.body.appendChild(overlay);
    setTimeout(function () { (email.value ? pass : email).focus(); }, 50);
  }
  function boot() {
    if (!configured) { askLogin(); return; }
    if (session) { readyResolve(); return; }
    askLogin();
  }

  /* ---------------- REST con reintento de sesión ---------------- */
  async function rest(path, init, tries) {
    var tk = await token();
    init = init || {};
    init.headers = Object.assign({ apikey: CFG.SUPABASE_ANON_KEY, authorization: "Bearer " + tk, "content-type": "application/json" }, init.headers || {});
    var r = await fetch(base() + "/rest/v1/" + path, init);
    if (r.status === 401 && !tries) {
      try { await refreshSession(); } catch (e) { if (e.expired) { askLogin("Tu sesión ha caducado. Vuelve a entrar."); } throw e; }
      return rest(path, init, 1);
    }
    if (!r.ok) {
      var txt = await r.text().catch(function () { return ""; });
      var e = new Error("HTTP " + r.status + " " + txt.slice(0, 200)); e.http = r.status; throw e;
    }
    return r;
  }

  /* ---------------- base de datos de documentos ---------------- */
  var subs = {};      // path -> [{cb, err}]
  var known = {};     // path -> canon del último dato emitido
  var forced = {};    // path -> ya se emitió algo desde el servidor
  var wrote = {};     // path -> instante de la última escritura confirmada
  var maxSeen = null; // updated_at más alto recibido del servidor
  var syncing = null, syncAgain = false;
  var flushing = null;
  var status = { ok: null, err: "", at: 0 };

  function uid() { return session && session.uid; }
  function cKey(p) { return CKEY + uid() + ":" + p; }
  function dKey() { return DKEY + uid(); }
  function dirty() { return jget(dKey()) || {}; }
  function setDirty(p, on) { var d = dirty(); if (on) d[p] = 1; else delete d[p]; jset(dKey(), d); }
  function cacheGet(p) { return jget(cKey(p)); }          // {data, at} | null
  function cachePut(p, data) { jset(cKey(p), { data: data, at: Date.now() }); }

  function snapOf(row, fromCache) {
    return { exists: !!row, data: function () { return row ? row.data : undefined; }, metadata: { fromCache: !!fromCache } };
  }
  function emit(p, row, fromCache) {
    var list = subs[p]; if (!list) return;
    var s = snapOf(row, fromCache);
    list.forEach(function (x) { try { x.cb(s); } catch (e) { console.error(e); } });
  }
  function emitErr(code) { Object.keys(subs).forEach(function (p) { subs[p].forEach(function (x) { try { x.err && x.err({ code: code }); } catch (e) {} }); }); }

  async function pushDoc(p) {
    var c = cacheGet(p); if (!c) { setDirty(p, false); return; }
    var stamp = c.at;
    await rest("app_docs?on_conflict=user_id,path", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: uid(), path: p, data: c.data })
    });
    var now = cacheGet(p);
    if (!now || now.at === stamp) setDirty(p, false);
    wrote[p] = Date.now();
  }
  function flush() {
    if (flushing) return flushing;
    var p = (async function () {
      var paths = Object.keys(dirty());
      for (var i = 0; i < paths.length; i++) { try { await pushDoc(paths[i]); } catch (e) { if (!netErr(e)) throw e; break; } }
    })();
    flushing = p;
    var done = function () { if (flushing === p) flushing = null; };
    p.then(done, done);
    return p;
  }

  async function syncOnce() {
    var t0 = Date.now();
    var q = "app_docs?select=path,data,updated_at&order=updated_at.asc";
    if (maxSeen) q += "&updated_at=gt." + encodeURIComponent(maxSeen);
    var rows = await (await rest(q)).json();
    var d = dirty();
    var seen = {};
    rows.forEach(function (row) {
      seen[row.path] = 1;
      if (!maxSeen || row.updated_at > maxSeen) maxSeen = row.updated_at;
      if (d[row.path] || (wrote[row.path] && wrote[row.path] >= t0)) return; // hay una escritura mía más nueva
      var cn = canon(row.data);
      if (known[row.path] === cn && forced[row.path]) return;
      known[row.path] = cn; forced[row.path] = 1;
      cachePut(row.path, row.data);
      emit(row.path, row, false);
    });
    // primera carga: los documentos que no existen en el servidor también deben avisar
    Object.keys(subs).forEach(function (p) {
      if (!forced[p] && !seen[p] && !d[p]) { forced[p] = 1; known[p] = "null"; emit(p, null, false); }
    });
  }
  function sync() {
    if (syncing) { syncAgain = true; return syncing; }
    var p = (async function () {
      try {
        await flush();
        await syncOnce();
        status = { ok: true, err: "", at: Date.now() };
      } catch (e) {
        status = { ok: false, err: (e && (e.message || e.code)) || "error", at: Date.now() };
        if (e && e.expired) return;
        if (!netErr(e) && e.http !== 401) { emitErr("error"); }
      }
    })();
    syncing = p;
    var done = function () { if (syncing === p) syncing = null; if (syncAgain) { syncAgain = false; setTimeout(sync, 300); } };
    p.then(done, done);
    return p;
  }
  setInterval(function () { if (session && !document.hidden) sync(); }, 30000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && session) sync(); });
  window.addEventListener("online", function () { if (session) sync(); });

  var db = {
    doc: function (path) {
      return {
        set: async function (data) {
          var v = clone(data);
          cachePut(path, v); known[path] = canon(v); forced[path] = 1;
          setDirty(path, true);
          try { await pushDoc(path); }
          catch (e) { if (!netErr(e)) throw e; /* sin conexión: queda en la cola */ }
        },
        onSnapshot: function (cb, err) {
          var item = { cb: cb, err: err };
          (subs[path] = subs[path] || []).push(item);
          var c = cacheGet(path);
          if (c) { known[path] = canon(c.data); setTimeout(function () { emit(path, { data: clone(c.data) }, true); }, 0); }
          sync();
          return function () { subs[path] = (subs[path] || []).filter(function (x) { return x !== item; }); };
        }
      };
    }
  };

  /* ---------------- puente de Google Tasks ---------------- */
  async function bridge(tool, args) {
    if (!CFG.BRIDGE_URL) throw { code: "server_not_connected" };
    var tk;
    try { tk = await token(); } catch (e) { throw { code: "needs_reauth" }; }
    var r;
    try {
      r = await fetch(CFG.BRIDGE_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + tk, apikey: CFG.SUPABASE_ANON_KEY },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args || {} } })
      });
    } catch (e) { throw { code: "error" }; }
    if (r.status === 401 || r.status === 403) throw { code: "needs_reauth" };
    if (r.status === 404) throw { code: "server_not_connected" };
    var j = await r.json().catch(function () { return null; });
    if (!r.ok || !j || j.error || !j.result || j.result.isError) throw { code: "error" };
    return j.result;
  }
  // El panel habla con "servidores" (Google Calendar, Hevy, Puente de Alex); aquí todos viajan por el mismo puente.
  var ROUTES = {
    "Puente de Alex": function (tool) { return { tool: tool, parse: false }; },
    "Google Calendar": function (tool) { return { tool: "calendar_" + tool, parse: true }; },
    "Hevy": function (tool) { return { tool: tool === "get_user_workouts" ? "hevy_workouts" : tool, parse: true }; }
  };
  function unwrap(res, parse) {
    if (!parse) return res;
    try { return JSON.parse(res.content[0].text); } catch (e) { throw { code: "error" }; }
  }
  async function mcpCall(server, tool, args) {
    var route = ROUTES[server];
    if (!route) throw { code: "server_not_connected" };
    var r = route(tool);
    return unwrap(await bridge(r.tool, args), r.parse);
  }
  var mcp = {
    callTool: async function (server, tool, args) { return { payload: await mcpCall(server, tool, args) }; },
    watchTool: function (server, tool, input, cb, opts) {
      if (!ROUTES[server]) { setTimeout(function () { cb({ type: "error", error: { code: "server_not_connected" } }); }, 0); return function () {}; }
      var stop = false, timer = null, every = (opts && opts.refetchInterval) || 0;
      var run = async function () {
        if (stop) return;
        if (document.hidden) { timer = setTimeout(run, 20000); return; }
        try { var r = await mcpCall(server, tool, input); if (!stop) cb({ type: "data", result: { payload: r } }); }
        catch (e) { if (!stop) cb({ type: "error", error: { code: (e && e.code) || "error" } }); }
        if (!stop && every) timer = setTimeout(run, every);
      };
      run();
      return function () { stop = true; clearTimeout(timer); };
    }
  };

  /* ---------------- API que ve el panel ---------------- */
  window.claude = {
    use: async function (name) {
      await readyP;
      if (name === "db") return db;
      if (name === "mcp") return mcp;
      return null; // "sample": asistente con tu clave, fase 3
    }
  };

  /* ---------------- ajustes y copia de datos ---------------- */
  var DOC_NAMES = ["habits", "log", "projects", "goals", "books", "tasks", "labs", "ideas", "decisions", "proto", "brief", "freeze", "hevy", "tgsync", "birthdays"];
  function download(name, text) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function exportAll() {
    var docs = {};
    DOC_NAMES.forEach(function (n) { var c = cacheGet("app/" + n); if (c) docs[n] = c.data; });
    var day = new Date().toISOString().slice(0, 10);
    download("tu-panel-copia-" + day + ".json", JSON.stringify({ app: "tu-panel", v: 1, docs: docs }));
  }
  async function importFile(file, say) {
    var txt = await file.text(), j;
    try { j = JSON.parse(txt); } catch (e) { say("Ese archivo no es una copia válida."); return; }
    var docs = j && j.docs;
    if (!docs || typeof docs !== "object") { say("Ese archivo no es una copia de Tu Panel."); return; }
    var names = Object.keys(docs).filter(function (n) { return DOC_NAMES.indexOf(n) >= 0; });
    if (!names.length) { say("La copia no trae datos reconocibles."); return; }
    say("Importando " + names.length + " documentos…");
    for (var i = 0; i < names.length; i++) { await db.doc("app/" + names[i]).set(docs[names[i]]); }
    await flush();
    say("Listo. Recargando…");
    setTimeout(function () { location.reload(); }, 600);
  }
  function tools() {
    injectCss();
    var sheet = document.getElementById("sheet"); if (!sheet) return;
    var msg = el("small", { text: "" });
    var say = function (t) { msg.textContent = t; };
    var pending = Object.keys(dirty()).length;
    var file = el("input", { type: "file", accept: "application/json,.json", style: "display:none", onchange: function () { if (file.files[0]) importFile(file.files[0], say).catch(function (e) { say("No se ha podido importar: " + ((e && (e.message || e.code)) || "error")); }); } });
    var wrap = el("form", { class: "tp-sheetx", onsubmit: function (ev) { ev.preventDefault(); } }, [
      el("div", { class: "grab" }),
      el("h3", { text: "Tu cuenta y tus datos" }),
      el("small", { id: "tp-status", text: "" }),
      el("small", { text: (session && session.email ? "Sesión: " + session.email + ". " : "") + (pending ? pending + " cambio(s) esperando a tener conexión." : "Todo guardado.") }),
      el("div", { class: "row" }, [
        el("button", { type: "button", class: "btn soft", text: "Exportar copia", onclick: function () { exportAll(); say("Copia descargada."); } }),
        el("button", { type: "button", class: "btn soft", text: "Importar copia", onclick: function () { file.click(); } })
      ]),
      file,
      el("div", { class: "row" }, [
        el("button", { type: "button", class: "btn soft", text: "Actualizar ahora", onclick: function () { say("Sincronizando…"); sync().then(function () { say("Sincronizado."); }); } }),
        el("button", { type: "button", class: "btn soft", text: "Cerrar sesión", onclick: function () {
          if (Object.keys(dirty()).length && !confirm("Hay cambios sin enviar. Si cierras sesión se perderán. ¿Cerrar igualmente?")) return;
          fetch(base() + "/auth/v1/logout", { method: "POST", headers: { apikey: CFG.SUPABASE_ANON_KEY, authorization: "Bearer " + (session && session.access) } }).catch(function () {});
          clearSession(true); location.reload();
        } })
      ]),
      msg,
      el("div", { class: "sbtns" }, [el("button", { type: "button", class: "btn soft", text: "Cerrar", onclick: function () { sheet.classList.remove("open"); sheet.replaceChildren(); } })])
    ]);
    sheet.replaceChildren(wrap); sheet.classList.add("open");
    var paint = function () {
      var n = DOC_NAMES.filter(function (k) { return cacheGet("app/" + k); }).length;
      var st = document.getElementById("tp-status"); if (!st) return;
      st.textContent = "Estado: " + (status.ok === null ? "comprobando…" : status.ok ? "conectado con tu base de datos" : "ERROR: " + status.err) + " · documentos guardados en este móvil: " + n;
    };
    paint(); sync().then(paint, paint);
  }

  /* ---------------- avisos push (cumpleaños) ---------------- */
  var PUSH_URL = function () { return String(CFG.SUPABASE_URL || "").replace(/\/$/, "") + "/functions/v1/birthday-push"; };
  function b64u(s) { var p = "=".repeat((4 - s.length % 4) % 4), b = (s + p).replace(/-/g, "+").replace(/_/g, "/"), r = atob(b), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  async function pushCall(body) {
    var tk = await token();
    var r = await fetch(PUSH_URL(), { method: "POST", headers: { "content-type": "application/json", apikey: CFG.SUPABASE_ANON_KEY, authorization: "Bearer " + tk }, body: JSON.stringify(body) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
    return j;
  }
  async function pushReg() { return navigator.serviceWorker && (await navigator.serviceWorker.getRegistration()); }
  window.TP_PUSH = {
    status: async function () {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "nosupport";
      if (Notification.permission === "denied") return "denied";
      var reg = await pushReg(); if (!reg) return "off";
      var sub = await reg.pushManager.getSubscription();
      return sub && Notification.permission === "granted" ? "on" : "off";
    },
    enable: async function () {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) { var e0 = new Error("este navegador no admite avisos"); e0.state = "nosupport"; throw e0; }
      var perm = await Notification.requestPermission();
      if (perm !== "granted") { var e1 = new Error("permiso no concedido"); e1.state = perm === "denied" ? "denied" : "off"; throw e1; }
      var reg = (await pushReg()) || (await navigator.serviceWorker.ready);
      var k = await (await fetch(PUSH_URL(), { headers: { apikey: CFG.SUPABASE_ANON_KEY } })).json();
      if (!k.publicKey) throw new Error("la función de avisos no está desplegada");
      var sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(k.publicKey) });
      await pushCall({ action: "subscribe", sub: sub.toJSON() });
      return true;
    },
    test: async function () { var r = await pushCall({ action: "test" }); if (!r.sent) throw new Error("no hay ningún móvil registrado"); return r; },
    disable: async function () {
      var reg = await pushReg(); var sub = reg && await reg.pushManager.getSubscription();
      if (sub) { await pushCall({ action: "unsubscribe", endpoint: sub.endpoint }).catch(function () {}); await sub.unsubscribe(); }
    }
  };
  window.TP = { tools: tools, sync: sync, version: "1.2-cumples", hasCalendar: true, push: window.TP_PUSH };

  /* ---------------- arranque ---------------- */
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
