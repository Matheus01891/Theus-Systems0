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

  function showLogged(user) {
    $("#account-loading").hidden = true;
    $("#account-forms").hidden = true;
    $("#account-logged").hidden = false;
    var first = String(user.name || "").trim().split(/\s+/)[0];
    $("#account-welcome").textContent = "Você está conectado" + (first ? ", " + first : "") + ".";
    $("#account-email").textContent = "Conta: " + (user.email || "") +
      ". Ao pedir por ticket na loja, seu nome e e-mail já vêm preenchidos.";
  }

  function showForms() {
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
