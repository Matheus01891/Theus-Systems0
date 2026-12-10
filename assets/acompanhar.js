(function () {
  "use strict";
  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  var form = document.getElementById("tracking-form");
  var errorEl = document.getElementById("tracking-error");
  var resultEl = document.getElementById("tracking-result");
  var submit = document.getElementById("tracking-submit");

  // Link vindo do sucesso do ticket já traz o código (?codigo=TS-ABC123).
  try {
    var params = new URLSearchParams(window.location.search);
    var preset = params.get("codigo") || params.get("code") || "";
    if (/^(TS-)?[0-9A-Fa-f]{6}$/.test(preset.trim())) {
      form.elements.code.value = preset.trim().toUpperCase();
    }
  } catch (e) { /* sem código pré-preenchido, tudo bem */ }

  var TICKET_LABELS = {
    awaiting_bot: "Aguardando abertura do ticket no Discord",
    open: "Ticket aberto no Discord — a loja atende por lá",
    closed: "Ticket fechado"
  };
  var ORDER_LABELS = {
    pending: "Pedido registrado, aguardando atendimento/pagamento",
    approved: "Pedido aprovado",
    in_process: "Pedido em processamento",
    rejected: "Pagamento recusado",
    cancelled: "Pedido cancelado",
    refunded: "Pedido reembolsado",
    charged_back: "Pedido contestado"
  };

  function formatDate(value) {
    if (!value) return "";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }

  function addDetail(list, label, value) {
    if (!value) return;
    var dt = document.createElement("dt");
    dt.textContent = label;
    var dd = document.createElement("dd");
    dd.textContent = value;
    list.appendChild(dt);
    list.appendChild(dd);
  }

  function showResult(data) {
    document.getElementById("tracking-code").textContent = "Código do pedido: " + data.order_code;
    var ticketLabel = TICKET_LABELS[data.ticket_status] || "";
    document.getElementById("tracking-ticket-status").textContent =
      ticketLabel || ORDER_LABELS[data.status] || "Pedido registrado";
    var details = document.getElementById("tracking-details");
    details.textContent = "";
    addDetail(details, "Tipo de ticket",
      data.ticket_type === "suporte" ? "Suporte" : data.ticket_type === "compra" ? "Compra" : "");
    addDetail(details, "Status do pedido", ORDER_LABELS[data.status] || data.status || "");
    addDetail(details, "Ticket aberto em", formatDate(data.ticket_opened_at));
    addDetail(details, "Pedido feito em", formatDate(data.created_at));
    addDetail(details, "Última atualização", formatDate(data.updated_at));
    if (data.items && data.items.length) {
      addDetail(details, "Itens", data.items.map(function (item) {
        return item.product_name + " x" + item.quantity;
      }).join(", "));
    }
    resultEl.hidden = false;
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var code = form.elements.code.value.trim();
    var email = form.elements.email.value.trim();
    errorEl.hidden = true;
    resultEl.hidden = true;
    if (!/^(TS-)?[0-9A-Fa-f]{6}$/.test(code)) {
      errorEl.textContent = "Código inválido. Ele tem o formato TS-ABC123.";
      errorEl.hidden = false;
      form.elements.code.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errorEl.textContent = "Informe o e-mail usado no pedido.";
      errorEl.hidden = false;
      form.elements.email.focus();
      return;
    }
    submit.disabled = true;
    submit.textContent = "Consultando…";
    fetch("/api/order-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code, email: email })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { ok: res.ok, body: body || {} };
      });
    }).then(function (result) {
      if (result.ok && result.body.order_code) {
        showResult(result.body);
      } else {
        errorEl.textContent = result.body.error ||
          "Não foi possível consultar agora. Tente de novo em instantes.";
        errorEl.hidden = false;
      }
    }).catch(function () {
      errorEl.textContent = "Não foi possível consultar agora. Confira sua conexão e tente de novo.";
      errorEl.hidden = false;
    }).then(function () {
      submit.disabled = false;
      submit.textContent = "Consultar status";
    });
  });
})();
