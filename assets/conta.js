/* Theus Systems — página da conta: entrar (e-mail+senha) / cadastrar
   (nome+e-mail+senha). A sessão fica em cookie HttpOnly do servidor. */
(function () {
  "use strict";

  function $(sel) { return document.querySelector(sel); }

  function showTab(tab) {
    var isLogin = tab !== "register";
    $("#tab-login").setAttribute("aria-selected", String(isLogin));
    $("#tab-register").setAttribute("aria-selected", String(!isLogin));
    $("#tab-login").classList.toggle("is-active", isLogin);
    $("#tab-register").classList.toggle("is-active", !isLogin);
    $("#panel-login").hidden = !isLogin;
    $("#panel-register").hidden = isLogin;
  }

  var currentUser = null;
  var TICKET_LABELS = { awaiting_bot: "Aguardando abertura do ticket", open: "Ticket aberto no Discord", closed: "Ticket fechado" };
  var ORDER_LABELS = { pending: "Aguardando atendimento/pagamento", approved: "Aprovado", in_process: "Em processamento", rejected: "Pagamento recusado", cancelled: "Cancelado", refunded: "Reembolsado", charged_back: "Contestado" };
  function money(cents) {
    if (cents == null) return "sob consulta";
    return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  function fmtDate(v) {
    var d = v ? new Date(v) : null;
    return d && !isNaN(d.getTime()) ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
  }
  function loadHistory() {
    fetch("/api/auth?action=orders", { headers: { Accept: "application/json" } })
      .then(function (res) { return res.json().catch(function(){return{};}).then(function(b){return{ok:res.ok,body:b};}); })
      .then(function (result) {
        $("#history-loading").hidden = true;
        if (!result.ok) throw new Error(result.body.error || "history");
        var orders = result.body.orders || [];
        renderLicenses(result.body.licenses || []);
        $("#history-empty").hidden = orders.length > 0;
        var list = $("#history-list"); list.textContent = "";
        orders.forEach(function (o) {
          var li = document.createElement("li"); li.className = "history-item";
          var head = document.createElement("div"); head.className = "history-head";
          var code = document.createElement("strong"); code.textContent = o.order_code;
          var badge = document.createElement("span"); badge.className = "history-badge";
          badge.textContent = TICKET_LABELS[o.ticket_status] || ORDER_LABELS[o.status] || o.status || "Registrado";
          head.append(code, badge); li.appendChild(head);
          var meta = document.createElement("p"); meta.className = "history-meta";
          meta.textContent = [
            o.ticket_type === "suporte" ? "Suporte" : o.ticket_type === "compra" ? "Compra" : "",
            ORDER_LABELS[o.status] || o.status || "",
            fmtDate(o.created_at)
          ].filter(Boolean).join(" • ");
          li.appendChild(meta);
          if (o.items && o.items.length) {
            var items = document.createElement("p"); items.className = "history-items";
            items.textContent = o.items.map(function(i){ return i.product_name + " x" + i.quantity; }).join(", ");
            li.appendChild(items);
          }
          var foot = document.createElement("div"); foot.className = "history-foot";
          var total = document.createElement("span"); total.textContent = "Total: " + money(o.total_cents);
          var link = document.createElement("a"); link.href = "acompanhar.html?codigo=" + encodeURIComponent(o.order_code);
          link.textContent = "Acompanhar";
          foot.append(total, link); li.appendChild(foot);
          list.appendChild(li);
        });
      })
      .catch(function () {
        $("#history-loading").hidden = true;
        var e = $("#history-error");
        e.textContent = "Não foi possível carregar seu histórico agora. Atualize a página para tentar de novo.";
        e.hidden = false;
      });
  }

  var LICENSE_LABELS = { active: "Licença ativa", expired: "Licença vencida", suspended: "Licença suspensa" };
  function renderLicenses(licenses) {
    var section = $("#licenses-section"), list = $("#licenses-list");
    if (!section || !list) return;
    section.hidden = !licenses.length;
    list.textContent = "";
    licenses.forEach(function (lic) {
      var li = document.createElement("li"); li.className = "history-item";
      var head = document.createElement("div"); head.className = "history-head";
      var title = document.createElement("strong"); title.textContent = "Bot de Ticket";
      var badge = document.createElement("span"); badge.className = "history-badge";
      badge.textContent = LICENSE_LABELS[lic.status] || lic.status || "Licença";
      head.append(title, badge); li.appendChild(head);
      var meta = document.createElement("p"); meta.className = "history-meta";
      meta.textContent = "Servidor (guild): " + lic.guild_id +
        (lic.expires_at ? " • Vence em " + fmtDate(lic.expires_at) : "");
      li.appendChild(meta);
      var foot = document.createElement("div"); foot.className = "history-foot";
      var note = document.createElement("span"); note.textContent = "Renovação por ticket";
      var link = document.createElement("a");
      link.href = "https://discord.gg/EgS3J8KBX3"; link.target = "_blank"; link.rel = "noopener noreferrer";
      link.textContent = "Renovar no Discord";
      foot.append(note, link); li.appendChild(foot);
      list.appendChild(li);
    });
  }

  function showLogged(user) {
    currentUser = user;
    document.querySelector(".account-card").classList.add("is-logged");
    $("#account-loading").hidden = true;
    $("#account-forms").hidden = true;
    $("#account-logged").hidden = false;
    var first = String(user.name || "").trim().split(/\s+/)[0];
    $("#account-welcome").textContent = "Você está conectado" + (first ? ", " + first : "") + ".";
    $("#account-email").textContent = "Conta: " + (user.email || "") +
      ". Ao pedir por ticket na loja, seu nome e e-mail já vêm preenchidos.";
    loadHistory();
  }

  function showForms() {
    currentUser = null;
    document.querySelector(".account-card").classList.remove("is-logged");
    $("#account-loading").hidden = true;
    $("#account-logged").hidden = true;
    $("#account-forms").hidden = false;
    var params = new URLSearchParams(window.location.search);
    showTab(params.get("tab") === "cadastro" || params.get("tab") === "register" ? "register" : "login");
  }

  function postAuth(action, payload) {
    return fetch("/api/auth?action=" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { ok: res.ok, body: body || {} };
      });
    });
  }

  function setError(id, message) {
    var el = $(id);
    el.textContent = message || "";
    el.hidden = !message;
  }

  function submitLogin(ev) {
    ev.preventDefault();
    var form = ev.target;
    var email = form.elements.email.value.trim();
    var password = form.elements.password.value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      setError("#login-error", "Informe seu e-mail e sua senha.");
      return;
    }
    setError("#login-error", "");
    var button = $("#login-submit");
    button.disabled = true;
    button.textContent = "Entrando…";
    postAuth("login", { email: email, password: password }).then(function (result) {
      button.disabled = false;
      button.textContent = "Entrar";
      if (result.ok && result.body.user) {
        form.elements.password.value = "";
        showLogged(result.body.user);
      } else {
        setError("#login-error", result.body.error || "E-mail ou senha incorretos.");
      }
    }).catch(function () {
      button.disabled = false;
      button.textContent = "Entrar";
      setError("#login-error", "Falha de conexão. Confira sua internet e tente de novo.");
    });
  }

  function submitRegister(ev) {
    ev.preventDefault();
    var form = ev.target;
    var name = form.elements.name.value.trim();
    var email = form.elements.email.value.trim();
    var password = form.elements.password.value;
    if (name.length < 2) { setError("#register-error", "Informe seu nome."); form.elements.name.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError("#register-error", "Informe um e-mail válido."); form.elements.email.focus(); return; }
    if (password.length < 8) { setError("#register-error", "A senha precisa ter pelo menos 8 caracteres."); form.elements.password.focus(); return; }
    setError("#register-error", "");
    var button = $("#register-submit");
    button.disabled = true;
    button.textContent = "Criando conta…";
    postAuth("register", { name: name, email: email, password: password }).then(function (result) {
      button.disabled = false;
      button.textContent = "Criar conta";
      if (result.ok && result.body.user) {
        form.elements.password.value = "";
        showLogged(result.body.user);
      } else {
        setError("#register-error", result.body.error || "Não foi possível criar sua conta agora. Tente de novo em instantes.");
      }
    }).catch(function () {
      button.disabled = false;
      button.textContent = "Criar conta";
      setError("#register-error", "Falha de conexão. Confira sua internet e tente de novo.");
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var year = $("#year");
    if (year) year.textContent = String(new Date().getFullYear());
    $("#tab-login").addEventListener("click", function () { showTab("login"); });
    $("#tab-register").addEventListener("click", function () { showTab("register"); });
    document.addEventListener("click", function (ev) {
      var go = ev.target.closest("[data-goto-tab]");
      if (go) showTab(go.getAttribute("data-goto-tab"));
    });
    $("#panel-login").addEventListener("submit", submitLogin);
    $("#panel-register").addEventListener("submit", submitRegister);
    $("#account-track-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var code = ev.target.elements.code.value.trim();
      var err = $("#account-track-error"), out = $("#account-track-result"), btn = $("#account-track-submit");
      err.hidden = true; out.hidden = true;
      if (!/^(TS-)?[0-9A-Fa-f]{6}$/.test(code)) {
        err.textContent = "Código inválido. Ele tem o formato TS-ABC123."; err.hidden = false; return;
      }
      btn.disabled = true; btn.textContent = "Consultando…";
      fetch("/api/order-status", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code, email: currentUser ? currentUser.email : "" }) })
        .then(function(res){ return res.json().catch(function(){return{};}).then(function(b){return{ok:res.ok,body:b};}); })
        .then(function(result){
          if (result.ok && result.body.order_code) {
            out.textContent = result.body.order_code + ": " +
              (TICKET_LABELS[result.body.ticket_status] || ORDER_LABELS[result.body.status] || "Pedido registrado") + ".";
            out.hidden = false;
          } else {
            err.textContent = result.body.error || "Pedido não encontrado para esta conta."; err.hidden = false;
          }
        }).catch(function(){ err.textContent = "Falha de conexão. Tente de novo."; err.hidden = false; })
        .then(function(){ btn.disabled = false; btn.textContent = "Consultar"; });
    });
    $("#account-logout").addEventListener("click", function () {
      postAuth("logout", {}).then(showForms).catch(showForms);
    });

    fetch("/api/auth?action=me", { headers: { Accept: "application/json" } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (body) {
        if (body && body.authenticated && body.user) showLogged(body.user);
        else showForms();
      })
      .catch(showForms);
  });
})();
