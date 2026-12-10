/* Theus Systems — painel admin (admin.html).
   O token fica só em memória nesta aba e vai no header x-admin-token. */
(function () {
  "use strict";

  var token = "";
  var products = [];

  function $(sel) { return document.querySelector(sel); }
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function formatPrice(cents) {
    if (cents == null) return "Sob consulta";
    return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  var CATEGORY_LABELS = {
    bots: "Bots Discord", keys: "Keys de Jogos", fivem: "FiveM",
    seguranca: "Segurança", outros: "Outros"
  };

  function api(method, path, body) {
    var options = {
      method: method,
      headers: { "x-admin-token": token, Accept: "application/json" }
    };
    if (body !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
    return fetch(path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error((data && data.error) || ("Erro " + res.status));
          err.code = data && data.code;
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function showError(id, message) {
    var el = $(id);
    el.textContent = message || "";
    el.hidden = !message;
  }

  function renderList() {
    var box = $("#admin-product-list");
    if (!products.length) {
      box.innerHTML = '<p class="form-hint">Nenhum produto cadastrado ainda. Clique em “Novo produto”.</p>';
      return;
    }
    box.innerHTML = products.map(function (p) {
      var stock = p.stock == null ? "sem controle" : String(p.stock);
      var period = p.billing_period === "monthly" ? "/mês" : "";
      return '<article class="admin-product' + (p.is_active ? "" : " is-inactive") + '">' +
        "<div><h4>" + escapeHtml(p.name) + "</h4>" +
        '<p class="admin-meta">' + escapeHtml(CATEGORY_LABELS[p.category] || p.category) +
        " · " + escapeHtml(formatPrice(p.price_cents)) + period +
        " · estoque: " + escapeHtml(stock) +
        " · " + (p.is_active ? "ativo" : "inativo") +
        (p.checkout_enabled ? " · compra pelo site ligada" : "") +
        "<br><code>" + escapeHtml(p.slug) + "</code></p></div>" +
        '<div class="admin-product-actions">' +
        '<button class="btn btn-ghost btn-small" type="button" data-edit="' + escapeHtml(p.id) + '">Editar</button>' +
        '<button class="btn btn-ghost btn-small" type="button" data-toggle="' + escapeHtml(p.id) + '">' +
        (p.is_active ? "Desativar" : "Ativar") + "</button>" +
        '<button class="btn btn-ghost btn-small admin-danger" type="button" data-delete="' + escapeHtml(p.id) + '">Excluir</button>' +
        "</div></article>";
    }).join("");
  }

  var orders = [];
  var TICKET_LABELS = { awaiting_bot: "aguardando ticket", open: "ticket aberto", closed: "ticket fechado" };
  function renderOrders() {
    var box = $("#admin-order-list");
    if (!orders.length) {
      box.innerHTML = '<p class="form-hint">Nenhum pedido registrado ainda.</p>';
      return;
    }
    box.innerHTML = orders.map(function (o) {
      var when = o.created_at ? new Date(o.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
      var items = (o.items || []).map(function (i) { return i.product_name + " x" + i.quantity; }).join(", ");
      return '<article class="admin-product"><div><h4>' + escapeHtml(o.order_code) + "</h4>" +
        '<p class="admin-meta">' +
        escapeHtml(o.ticket_type === "suporte" ? "Suporte" : o.ticket_type === "compra" ? "Compra" : "Pedido") +
        " · " + escapeHtml(o.status || "") +
        (o.ticket_status ? " · " + escapeHtml(TICKET_LABELS[o.ticket_status] || o.ticket_status) : "") +
        " · " + escapeHtml(formatPrice(o.total_cents)) +
        (when ? " · " + escapeHtml(when) : "") +
        (items ? "<br>" + escapeHtml(items) : "") +
        "</p></div></article>";
    }).join("");
  }
  function loadOrders() {
    return api("GET", "/api/admin?view=orders").then(function (data) {
      orders = Array.isArray(data.orders) ? data.orders : [];
      renderOrders();
    });
  }

  function loadProducts() {
    return api("GET", "/api/admin").then(function (data) {
      products = Array.isArray(data.products) ? data.products : [];
      renderList();
    });
  }

  function openEditor(product) {
    var form = $("#product-form");
    form.reset();
    showError("#form-error", "");
    $("#form-success").hidden = true;
    $("#editor-title").textContent = product ? "Editar produto" : "Novo produto";
    form.elements.id.value = product ? product.id : "";
    form.elements.name.value = product ? product.name : "";
    form.elements.slug.value = product ? product.slug : "";
    form.elements.category.value = product ? product.category : "bots";
    form.elements.price.value = product && product.price_cents != null
      ? (product.price_cents / 100).toFixed(2).replace(".", ",")
      : "";
    form.elements.billing_period.value = product ? product.billing_period : "monthly";
    form.elements.stock.value = product && product.stock != null ? String(product.stock) : "";
    form.elements.sort_order.value = product ? String(product.sort_order) : "0";
    form.elements.description.value = product ? product.description : "";
    form.elements.is_active.checked = product ? product.is_active : true;
    form.elements.checkout_enabled.checked = product ? product.checkout_enabled : false;
    $("#editor-card").hidden = false;
    $("#editor-card").scrollIntoView({ behavior: "smooth", block: "start" });
    form.elements.name.focus();
  }

  function parsePriceToCents(raw) {
    var text = String(raw || "").trim().replace(/\s/g, "");
    if (!text) return null;
    // Aceita 12,90 / 12.90 / 1.234,56
    if (text.indexOf(",") !== -1) text = text.replace(/\./g, "").replace(",", ".");
    var value = Number(text);
    if (!isFinite(value) || value < 0) return undefined;
    return Math.round(value * 100);
  }

  function submitProduct(ev) {
    ev.preventDefault();
    var form = ev.target;
    showError("#form-error", "");
    $("#form-success").hidden = true;

    var priceCents = parsePriceToCents(form.elements.price.value);
    if (priceCents === undefined) {
      showError("#form-error", "Confira o preço: use um valor como 12,90 ou deixe vazio para sob consulta.");
      return;
    }
    var stockRaw = form.elements.stock.value.trim();
    var stock = stockRaw === "" ? null : Number(stockRaw);
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
      showError("#form-error", "Confira o estoque: número inteiro a partir de 0, ou vazio para não controlar.");
      return;
    }

    var payload = {
      name: form.elements.name.value.trim(),
      slug: form.elements.slug.value.trim().toLowerCase(),
      category: form.elements.category.value,
      description: form.elements.description.value.trim(),
      price_cents: priceCents,
      billing_period: priceCents == null ? "quote" : form.elements.billing_period.value,
      stock: stock,
      sort_order: Number(form.elements.sort_order.value) || 0,
      is_active: form.elements.is_active.checked,
      checkout_enabled: priceCents != null && form.elements.checkout_enabled.checked
    };
    var id = form.elements.id.value;
    var button = $("#save-product");
    button.disabled = true;
    button.textContent = "Salvando…";

    var request = id
      ? api("PUT", "/api/admin?id=" + encodeURIComponent(id), payload)
      : api("POST", "/api/admin", payload);
    request.then(function () {
      return loadProducts();
    }).then(function () {
      var ok = $("#form-success");
      ok.textContent = "Produto salvo. Ele já reflete no catálogo do site (produtos inativos ficam ocultos).";
      ok.hidden = false;
      $("#editor-card").hidden = true;
    }).catch(function (err) {
      showError("#form-error", err.message || "Não foi possível salvar agora.");
    }).then(function () {
      button.disabled = false;
      button.textContent = "Salvar produto";
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("#token-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      token = ev.target.elements.token.value.trim();
      showError("#login-error", "");
      var button = $("#login-submit");
      button.disabled = true;
      button.textContent = "Carregando…";
      loadProducts().then(function () {
        return loadOrders().catch(function (err) { showError("#orders-error", err.message); });
      }).then(function () {
        $("#admin-login").hidden = true;
        $("#admin-area").hidden = false;
      }).catch(function (err) {
        token = "";
        showError("#login-error", err.message || "Não foi possível entrar no painel.");
      }).then(function () {
        button.disabled = false;
        button.textContent = "Entrar e carregar produtos";
      });
    });

    $("#logout").addEventListener("click", function () {
      token = "";
      products = [];
      $("#admin-area").hidden = true;
      $("#editor-card").hidden = true;
      $("#admin-login").hidden = false;
      $("#token-form").reset();
    });
    $("#refresh-orders").addEventListener("click", function () {
      showError("#orders-error", "");
      loadOrders().catch(function (err) { showError("#orders-error", err.message); });
    });
    $("#refresh-products").addEventListener("click", function () {
      showError("#list-error", "");
      loadProducts().catch(function (err) { showError("#list-error", err.message); });
    });
    $("#new-product").addEventListener("click", function () { openEditor(null); });
    $("#cancel-edit").addEventListener("click", function () { $("#editor-card").hidden = true; });
    $("#product-form").addEventListener("submit", submitProduct);

    // Sugere slug a partir do nome em produto novo.
    var form = $("#product-form");
    form.elements.name.addEventListener("input", function () {
      if (form.elements.id.value) return;
      form.elements.slug.value = form.elements.name.value
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    });

    document.addEventListener("click", function (ev) {
      var edit = ev.target.closest("[data-edit]");
      if (edit) {
        var found = products.filter(function (p) { return p.id === edit.getAttribute("data-edit"); })[0];
        if (found) openEditor(found);
        return;
      }
      var toggle = ev.target.closest("[data-toggle]");
      if (toggle) {
        var item = products.filter(function (p) { return p.id === toggle.getAttribute("data-toggle"); })[0];
        if (!item) return;
        showError("#list-error", "");
        api("PUT", "/api/admin?id=" + encodeURIComponent(item.id), { is_active: !item.is_active })
          .then(loadProducts)
          .catch(function (err) { showError("#list-error", err.message); });
        return;
      }
      var del = ev.target.closest("[data-delete]");
      if (del) {
        var target = products.filter(function (p) { return p.id === del.getAttribute("data-delete"); })[0];
        if (!target) return;
        if (!window.confirm("Excluir “" + target.name + "” de vez? Para só esconder do site, use Desativar.")) return;
        showError("#list-error", "");
        api("DELETE", "/api/admin?id=" + encodeURIComponent(target.id))
          .then(loadProducts)
          .catch(function (err) { showError("#list-error", err.message); });
      }
    });
  });
})();
