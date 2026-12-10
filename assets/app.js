/* Theus Systems — frontend da loja.
   Checkout principal pelo site (POST /api/checkout) com alternativa por ticket no Discord.
   GET /api/products atualiza o catálogo quando disponível; sem ele, usa o fallback local. */
(function () {
  "use strict";

  var DISCORD_URL = "https://discord.gg/EgS3J8KBX3";
  var CART_KEY = "theus-systems-cart-v1";
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var ICONS = {
    ticket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2.5 2.5 0 0 0 0 5v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1a2.5 2.5 0 0 0 0-5z"/><path d="M14 6v2M14 11v2M14 16v2"/></svg>',
    panel: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 15h4M8 12.5h7"/></svg>',
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="m9 12 2 2 4-4"/></svg>',
    key: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3M17 6l3 3M14.5 8.5l2.5 2.5"/></svg>'
  };

  var FALLBACK_PRODUCTS = [
    {
      id: "bot-ticket-theus-systems",
      name: "Bot de Ticket Theus Systems",
      category: "bots",
      categoryLabel: "Bots Discord",
      badge: "Destaque",
      icon: "ticket",
      priceCents: 1290,
      period: "/mês",
      description: "Atendimento organizado no seu Discord: painel de tickets para compra, orçamento, suporte e dúvidas, com canais privados para cada atendimento.",
      features: [
        "Painel com categorias: compra, orçamento, suporte, pós-venda e dúvida",
        "Canais privados por ticket, com assumir (claim) e fechar",
        "Transcript incluindo mensagens editadas e apagadas",
        "Ranking da staff e avisos de ticket parado/staff ausente",
        "Bloqueio de links e canal de voz vinculado ao ticket",
        "Licença mensal vinculada ao seu servidor, com configuração própria"
      ]
    },
    {
      id: "painel-gestao-faccao-fivem",
      name: "Painel de Gestão de Facção FiveM",
      category: "fivem",
      categoryLabel: "FiveM",
      badge: "Sob consulta",
      icon: "panel",
      priceCents: null,
      period: "",
      description: "Gestão da sua facção em um painel só: organização de membros, registros e acompanhamento das atividades do grupo.",
      features: [
        "Organização de membros e registros da facção",
        "Acompanhamento das atividades do grupo",
        "Escopo definido conforme a necessidade do servidor",
        "Proposta fechada por ticket no Discord"
      ]
    },
    {
      id: "sistema-logs-seguranca",
      name: "Sistema de Logs e Segurança",
      category: "seguranca",
      categoryLabel: "Segurança",
      badge: "Sob consulta",
      icon: "shield",
      priceCents: null,
      period: "",
      description: "Registro e acompanhamento das ações importantes do servidor, para a equipe saber o que aconteceu e agir com segurança.",
      features: [
        "Registro das ações importantes do servidor",
        "Histórico para consulta da equipe",
        "Escopo definido conforme a necessidade do servidor",
        "Proposta fechada por ticket no Discord"
      ]
    }
  ];

  var products = FALLBACK_PRODUCTS.slice();
  var cart = loadCart();
  var currentUser = null;
  var ticketRequest = null;
  var activeFilter = "todos";
  var searchTerm = "";
  var lastFocused = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function formatPrice(cents) {
    return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function productById(id) {
    for (var i = 0; i < products.length; i++) if (products[i].id === id) return products[i];
    return null;
  }
  function priceLabel(p) {
    if (p.priceCents == null) return "Sob consulta";
    return formatPrice(p.priceCents) + (p.period ? '<small>' + escapeHtml(p.period) + "</small>" : "");
  }

  /* ---------- carrinho (persistência local) ---------- */
  function loadCart() {
    try {
      var raw = window.localStorage.getItem(CART_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (i) { return i && i.id && i.quantity > 0; });
    } catch (e) { return []; }
  }
  function saveCart() {
    try { window.localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* sem persistência */ }
  }
  function cartCount() { return cart.reduce(function (s, i) { return s + i.quantity; }, 0); }
  function cartTotalCents() {
    return cart.reduce(function (s, i) {
      var p = productById(i.id);
      return s + (p && p.priceCents != null ? p.priceCents * i.quantity : 0);
    }, 0);
  }
  function addToCart(id, openDrawer) {
    var p = productById(id);
    if (!p || p.priceCents == null) return;
    var found = null;
    cart.forEach(function (i) { if (i.id === id) found = i; });
    if (found) found.quantity = Math.min(found.quantity + 1, 99);
    else cart.push({ id: id, quantity: 1 });
    saveCart(); renderCart();
    showToast(p.name + " adicionado ao carrinho.");
    if (openDrawer) openCart();
  }
  function setQuantity(id, qty) {
    cart = cart.filter(function (i) {
      if (i.id !== id) return true;
      i.quantity = qty;
      return qty > 0;
    });
    saveCart(); renderCart();
  }

  var toastTimer = null;
  function showToast(message) {
    var toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 3200);
  }

  /* ---------- pedido por ticket: dados primeiro, resumo depois ----------
     Antes o botão dependia de window.open + clipboard logo após o clique;
     no celular o navegador bloqueava a nova aba/cópia e "não levava a lugar
     nenhum". Agora: formulário de dados -> registro no backend -> tela de
     sucesso com código, resumo visível/copiável e link real para o Discord. */
  function copyText(text) {
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
    }
    return Promise.resolve(fallback());
  }

  function ticketItemsDetailed() {
    if (!ticketRequest) return [];
    return ticketRequest.items.map(function (i) {
      var p = productById(i.id);
      return p ? { product: p, quantity: i.quantity } : null;
    }).filter(Boolean);
  }

  function clientTicketSummary(customer, code) {
    var lines = ["Olá! Vim pelo site da Theus Systems e quero abrir um pedido por ticket."];
    if (code) lines.push("Código do pedido: " + code);
    if (ticketRequest && ticketRequest.ticket_type) {
      lines.push("Tipo de ticket: " + (ticketRequest.ticket_type === "suporte" ? "Suporte" : "Compra"));
    }
    if (ticketRequest && ticketRequest.subject) lines.push("Assunto: " + ticketRequest.subject);
    var detailed = ticketItemsDetailed();
    if (detailed.length) {
      lines.push("Itens:");
      var total = 0;
      detailed.forEach(function (d) {
        var price = d.product.priceCents == null
          ? "sob consulta"
          : formatPrice(d.product.priceCents * d.quantity) + (d.product.period || "");
        if (d.product.priceCents != null) total += d.product.priceCents * d.quantity;
        lines.push("- " + d.product.name + " x" + d.quantity + " — " + price);
      });
      if (total > 0) lines.push("Total no site: " + formatPrice(total));
    }
    lines.push("Nome: " + customer.name);
    lines.push("E-mail: " + customer.email);
    lines.push("Discord: " + customer.discord_contact);
    if (customer.guild_id) lines.push("ID do servidor (guild): " + customer.guild_id);
    if (customer.note) lines.push("Observação: " + customer.note);
    lines.push("Pode me passar os próximos passos?");
    return lines.join("\n");
  }

  function openTicketModal(request) {
    var overlay = $("#ticket-modal");
    if (!overlay) { window.location.href = DISCORD_URL; return; }
    ticketRequest = request;
    lastFocused = document.activeElement;
    closeModal();
    closeCart();
    $("#ticket-form-step").hidden = false;
    $("#ticket-success-step").hidden = true;
    $("#ticket-error").hidden = true;
    $("#ticket-context").textContent = request.context +
      " Nenhum valor é cobrado nesta etapa.";
    var needsGuild = request.items.some(function (i) { return i.id === "bot-ticket-theus-systems"; });
    $("#ticket-guild-optional").textContent = needsGuild
      ? "(obrigatório para o bot)"
      : "(se for para um servidor)";
    $("#ticket-guild-hint").textContent = needsGuild
      ? "A licença do bot é por servidor. Clique com o botão direito no ícone do servidor e escolha “Copiar ID do servidor”."
      : "Clique com o botão direito no ícone do servidor e escolha “Copiar ID do servidor”.";
    var form = $("#ticket-form");
    if (form.elements.ticket_type) {
      form.elements.ticket_type.value = request.ticket_type === "suporte" ? "suporte" : "compra";
    }
    if (request.note) form.elements.note.value = request.note;
    form.elements.guild_id.required = needsGuild;
    // Pré-preenche: conta logada primeiro, depois o checkout do carrinho.
    var checkout = $("#checkout-form");
    if (currentUser) {
      if (!form.elements.name.value) form.elements.name.value = currentUser.name || "";
      if (!form.elements.email.value) form.elements.email.value = currentUser.email || "";
    }
    if (checkout) {
      if (!form.elements.name.value && checkout.elements.name.value) form.elements.name.value = checkout.elements.name.value;
      if (!form.elements.email.value && checkout.elements.email.value) form.elements.email.value = checkout.elements.email.value;
      if (!form.elements.discord_contact.value && checkout.elements.discord_user_id.value) form.elements.discord_contact.value = checkout.elements.discord_user_id.value;
      if (!form.elements.guild_id.value && checkout.elements.guild_id.value) form.elements.guild_id.value = checkout.elements.guild_id.value;
    }
    $("#ticket-account-hint").hidden = Boolean(currentUser);
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    form.elements.name.focus();
  }

  function closeTicketModal() {
    var overlay = $("#ticket-modal");
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  function showTicketSuccess(summary, code, registered) {
    $("#ticket-form-step").hidden = true;
    $("#ticket-success-step").hidden = false;
    $("#ticket-summary").value = summary;
    var codeEl = $("#ticket-order-code");
    if (code) {
      codeEl.textContent = "Código do pedido: " + code;
      codeEl.hidden = false;
    } else {
      codeEl.hidden = true;
    }
    var isSupport = ticketRequest && ticketRequest.ticket_type === "suporte";
    $("#ticket-success-title").textContent = isSupport
      ? "Quase lá: ticket de suporte no Discord"
      : "Quase lá: ticket de compra no Discord";
    $("#ticket-success-text").textContent = registered
      ? "Seu pedido foi registrado e entrou na fila: com o bot da loja online no Discord, o ticket abre sozinho já com esse resumo escrito. Se preferir não esperar, abra o Discord e cole o resumo no canal de tickets."
      : "Não conseguimos registrar o pedido no site agora, mas está tudo certo: abra o Discord, crie o ticket e cole o resumo abaixo que a loja te atende do mesmo jeito.";
    $("#ticket-copy-status").textContent = "";
    copyText(summary).then(function (copied) {
      $("#ticket-copy-status").textContent = copied
        ? "Resumo copiado automaticamente — é só colar no ticket."
        : "Se a cópia automática não funcionar, toque no resumo, selecione tudo e copie manualmente.";
    });
    var trackingHint = $("#ticket-tracking-hint");
    var trackingLink = $("#ticket-tracking-link");
    if (trackingHint && trackingLink) {
      if (registered && code) {
        trackingLink.href = "acompanhar.html?codigo=" + encodeURIComponent(code);
        trackingHint.hidden = false;
      } else {
        trackingHint.hidden = true;
      }
    }
    var link = $("#ticket-success-step .btn-discord");
    if (link) link.focus();
  }

  function submitTicket(ev) {
    ev.preventDefault();
    var form = ev.target;
    var customer = {
      name: form.elements.name.value.trim(),
      email: form.elements.email.value.trim(),
      discord_contact: form.elements.discord_contact.value.trim(),
      guild_id: form.elements.guild_id.value.trim(),
      note: form.elements.note.value.trim()
    };
    var problems = [];
    function mark(field, invalid, label) {
      form.elements[field].classList.toggle("is-invalid", invalid);
      if (invalid) problems.push({ field: field, label: label });
    }
    var needsGuild = ticketRequest && ticketRequest.items.some(function (i) { return i.id === "bot-ticket-theus-systems"; });
    mark("name", customer.name.length < 2, "seu nome");
    mark("email", !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email), "um e-mail válido");
    mark("discord_contact", customer.discord_contact.length < 2, "seu usuário ou ID do Discord");
    mark("guild_id", (needsGuild && !customer.guild_id) ||
      (customer.guild_id !== "" && !/^\d{17,20}$/.test(customer.guild_id)),
      needsGuild ? "o ID do servidor (17 a 20 números)" : "um ID de servidor válido (17 a 20 números) ou deixe vazio");
    var errorEl = $("#ticket-error");
    if (problems.length) {
      errorEl.textContent = "Confira: " + problems.map(function (p) { return p.label; }).join(", ") + ".";
      errorEl.hidden = false;
      form.elements[problems[0].field].focus();
      return;
    }
    errorEl.hidden = true;

    var button = $("#ticket-submit");
    button.disabled = true;
    button.textContent = "Enviando…";
    if (form.elements.ticket_type) ticketRequest.ticket_type = form.elements.ticket_type.value;
    var payload = {
      kind: ticketRequest.kind,
      ticket_type: ticketRequest.ticket_type || "compra",
      subject: ticketRequest.subject || "",
      items: ticketRequest.items.map(function (i) { return { product_id: i.id, quantity: i.quantity }; }),
      customer: customer
    };
    fetch("/api/ticket-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { ok: res.ok, body: body || {} };
      });
    }).then(function (result) {
      button.disabled = false;
      button.textContent = "Enviar pedido";
      if (result.ok && result.body.summary) {
        showTicketSuccess(result.body.summary, result.body.order_code || "", true);
      } else if (result.body && result.body.code === "guild_id_required") {
        errorEl.textContent = result.body.error;
        errorEl.hidden = false;
        form.elements.guild_id.classList.add("is-invalid");
        form.elements.guild_id.focus();
      } else {
        // Nunca deixa sem próximo passo: resumo + link do Discord mesmo assim.
        showTicketSuccess(clientTicketSummary(customer, ""), "", false);
      }
    }).catch(function () {
      button.disabled = false;
      button.textContent = "Enviar pedido";
      showTicketSuccess(clientTicketSummary(customer, ""), "", false);
    });
  }

  function ticketForProduct(p) {
    openTicketModal({
      kind: "product",
      ticket_type: "compra",
      items: [{ id: p.id, quantity: 1 }],
      subject: "",
      context: "Pedido: " + p.name + ". Preencha seus dados para a loja te atender no ticket."
    });
  }
  function ticketForCart() {
    openTicketModal({
      kind: "cart",
      ticket_type: "compra",
      items: cart.map(function (i) { return { id: i.id, quantity: i.quantity }; }),
      subject: "",
      context: cart.length
        ? "Pedido do carrinho (" + cartCount() + (cartCount() === 1 ? " item" : " itens") + ", " + formatPrice(cartTotalCents()) + "). Preencha seus dados para a loja te atender no ticket."
        : "Preencha seus dados para a loja te atender no ticket."
    });
  }
  function ticketForInterest(subject) {
    openTicketModal({
      kind: "interest",
      ticket_type: "compra",
      items: [],
      subject: subject,
      context: "Interesse: " + subject + ". Ainda está em breve e sem venda — preencha seus dados para registrar o interesse."
    });
  }
  function ticketGeneral() {
    openTicketModal({
      kind: "general",
      ticket_type: "suporte",
      items: [],
      subject: "Atendimento pelo site",
      context: "Preencha seus dados para a loja te atender no ticket de suporte."
    });
  }

  // Assistente de dúvidas: abre o formulário já como suporte, com a
  // dúvida da pessoa pré-preenchida na observação.
  function openSupportTicket(question) {
    openTicketModal({
      kind: "general",
      ticket_type: "suporte",
      items: [],
      subject: "Suporte pelo assistente do site",
      note: question ? "Minha dúvida: " + String(question).slice(0, 400) : "",
      context: "Ticket de suporte: preencha seus dados para a loja te atender no Discord."
    });
  }
  window.TheusStore = { openSupportTicket: openSupportTicket };

  /* ---------- catálogo ---------- */
  function visibleProducts() {
    var term = searchTerm.trim().toLowerCase();
    return products.filter(function (p) {
      var inFilter = activeFilter === "todos" || p.category === activeFilter;
      var inSearch = !term || (p.name + " " + p.description + " " + p.categoryLabel).toLowerCase().indexOf(term) !== -1;
      return inFilter && inSearch;
    });
  }

  function productCard(p) {
    var soldOut = p.stock != null && p.stock <= 0;
    var buyable = p.priceCents != null && !soldOut;
    var action = soldOut
      ? '<button class="btn btn-dark" type="button" data-ticket-product="' + escapeHtml(p.id) + '">Avise-me no ticket</button>'
      : buyable
        ? '<button class="btn btn-primary" type="button" data-add="' + escapeHtml(p.id) + '">Adicionar</button>'
        : '<button class="btn btn-dark" type="button" data-ticket-product="' + escapeHtml(p.id) + '">Pedir por ticket</button>';
    var stockLabel = soldOut
      ? '<span class="stock-label is-out">Esgotado no momento</span>'
      : (p.stock != null ? '<span class="stock-label">Estoque: ' + p.stock + "</span>" : "");
    return '<article class="product-card" data-tilt>' +
      '<div class="product-top"><span class="product-icon">' + (ICONS[p.icon] || ICONS.panel) + '</span>' +
      '<span class="product-badge">' + escapeHtml(p.badge || p.categoryLabel) + "</span></div>" +
      "<h3>" + escapeHtml(p.name) + "</h3>" +
      '<p class="product-desc">' + escapeHtml(p.description) + "</p>" +
      '<ul class="product-features">' + p.features.slice(0, 3).map(function (f) { return "<li>" + escapeHtml(f) + "</li>"; }).join("") + "</ul>" +
      '<div class="product-foot"><div class="product-price' + (buyable ? "" : " consult") + '">' + priceLabel(p) + "</div>" + stockLabel +
      '<div class="product-actions"><button class="btn btn-ghost" type="button" data-details="' + escapeHtml(p.id) + '">Detalhes</button>' + action + "</div></div>" +
      "</article>";
  }

  function renderCatalog() {
    var grid = $("#product-grid");
    if (!grid) return;
    var list = visibleProducts();
    if (!list.length && activeFilter === "keys" && !searchTerm.trim()) {
      grid.innerHTML = '<article class="product-card keys-card">' +
        '<div class="product-top"><span class="product-icon">' + ICONS.key + '</span>' +
        '<span class="product-badge">Em breve</span></div>' +
        "<h3>Keys aleatórias de jogos</h3>" +
        '<p class="product-desc">Categoria em preparação: ainda não há keys à venda nem estoque disponível. Quando lançar, os produtos aparecem aqui com preço e condições claras.</p>' +
        '<div class="product-foot"><div class="product-price consult">Em breve</div>' +
        '<div class="product-actions"><button class="btn btn-dark" type="button" data-ticket-interest="Keys aleatórias de jogos (em breve)">Registrar interesse</button></div></div></article>';
      $("#empty-state").hidden = true;
      $("#catalog-status").textContent = "Keys de jogos: em breve, ainda sem produtos à venda.";
      bindTilt(grid);
      return;
    }
    grid.innerHTML = list.map(productCard).join("");
    $("#empty-state").hidden = list.length > 0;
    $("#catalog-status").textContent = list.length === 1
      ? "1 produto encontrado."
      : list.length + " produtos encontrados.";
    bindTilt(grid);
  }

  /* cards 3D com reflexo seguindo o cursor */
  function bindTilt(root) {
    if (reducedMotion || !window.matchMedia("(hover: hover)").matches) return;
    $all("[data-tilt]", root).forEach(function (card) {
      card.addEventListener("pointermove", function (ev) {
        var r = card.getBoundingClientRect();
        var x = (ev.clientX - r.left) / r.width;
        var y = (ev.clientY - r.top) / r.height;
        card.style.setProperty("--mx", (x * 100) + "%");
        card.style.setProperty("--my", (y * 100) + "%");
        card.style.transform = "rotateX(" + ((0.5 - y) * 7) + "deg) rotateY(" + ((x - 0.5) * 9) + "deg) translateY(-4px)";
      });
      card.addEventListener("pointerleave", function () { card.style.transform = ""; });
    });
  }

  /* ---------- coverflow ---------- */
  var coverIndex = 0;
  var coverTimer = null;
  function renderCoverflow() {
    var stage = $("#coverflow-stage");
    var dots = $("#coverflow-dots");
    if (!stage) return;
    stage.innerHTML = products.map(function (p, i) {
      return '<button type="button" class="cover-card" data-cover="' + i + '" aria-label="Ver ' + escapeHtml(p.name) + '">' +
        '<span class="cover-badge">' + escapeHtml(p.categoryLabel) + "</span>" +
        '<span class="cover-icon">' + (ICONS[p.icon] || ICONS.panel) + "</span>" +
        "<span class=\"cover-title\">" + escapeHtml(p.name) + "</span><span class=\"cover-desc\">" + escapeHtml(p.description) + "</span>" +
        '<span class="cover-price"><span class="cover-price-main"><small>' + (p.priceCents == null ? "valor" : "a partir de") + "</small><strong>" +
        (p.priceCents == null ? "Sob consulta" : formatPrice(p.priceCents) + escapeHtml(p.period || "")) +
        '</strong></span><span class="cover-details">Detalhes</span></span></button>';
    }).join("");
    dots.innerHTML = products.map(function (p, i) {
      return '<button type="button" data-cover-dot="' + i + '" aria-label="Destaque ' + (i + 1) + ": " + escapeHtml(p.name) + '"></button>';
    }).join("");
    positionCoverflow();
  }
  function positionCoverflow() {
    var cards = $all(".cover-card");
    var n = cards.length;
    cards.forEach(function (card, i) {
      var offset = i - coverIndex;
      if (offset > n / 2) offset -= n;
      if (offset < -n / 2) offset += n;
      var abs = Math.abs(offset);
      card.classList.toggle("is-active", offset === 0);
      card.style.transform = "translate(-50%,-50%) translateX(" + (offset * 62) + "%) translateZ(" + (-abs * 170) + "px) rotateY(" + (offset * -32) + "deg) scale(" + (1 - abs * 0.08) + ")";
      card.style.opacity = abs > 1 ? "0" : String(1 - abs * 0.35);
      card.style.zIndex = String(10 - abs);
      card.style.pointerEvents = abs > 1 ? "none" : "auto";
      card.setAttribute("aria-hidden", offset === 0 ? "false" : "true");
      card.tabIndex = offset === 0 ? 0 : -1;
    });
    $all("[data-cover-dot]").forEach(function (dot, i) {
      dot.classList.toggle("is-active", i === coverIndex);
    });
  }
  function goCover(delta) {
    coverIndex = (coverIndex + delta + products.length) % products.length;
    positionCoverflow();
  }
  function startCoverAutoplay() {
    if (reducedMotion || products.length < 2) return;
    window.clearInterval(coverTimer);
    coverTimer = window.setInterval(function () { goCover(1); }, 5200);
  }

  /* ---------- modal de detalhes ---------- */
  function openModal(id) {
    var p = productById(id);
    var overlay = $("#product-modal");
    if (!p || !overlay) return;
    lastFocused = document.activeElement;
    var soldOut = p.stock != null && p.stock <= 0;
    var buyable = p.priceCents != null && !soldOut;
    $("#modal-content").innerHTML =
      '<span class="product-icon">' + (ICONS[p.icon] || ICONS.panel) + "</span>" +
      '<h2 id="modal-title">' + escapeHtml(p.name) + "</h2>" +
      '<span class="product-badge">' + escapeHtml(p.categoryLabel) + "</span>" +
      '<p class="product-desc" style="margin-top:14px">' + escapeHtml(p.description) + "</p>" +
      '<ul class="product-features">' + p.features.map(function (f) { return "<li>" + escapeHtml(f) + "</li>"; }).join("") + "</ul>" +
      '<p class="form-hint">' + (soldOut
        ? "Este produto está esgotado no momento. Abra um ticket para registrar interesse e ser avisado quando voltar."
        : buyable
          ? "Licença mensal por servidor. A ativação acontece após a confirmação do pagamento, para o servidor informado no checkout."
          : "Produto sob consulta: o valor depende da necessidade do seu servidor. Abra um ticket no Discord para receber a proposta.") + "</p>" +
      '<div class="modal-price">' + priceLabel(p) + "</div>" +
      '<div class="modal-actions">' +
      (buyable
        ? '<button class="btn btn-primary" type="button" data-add="' + escapeHtml(p.id) + '">Adicionar ao carrinho</button>'
        : "") +
      '<button class="btn ' + (buyable ? "btn-ghost" : "btn-dark") + '" type="button" data-ticket-product="' + escapeHtml(p.id) + '">Comprar por ticket no Discord</button>' +
      "</div>";
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    var close = $("[data-close-modal]", overlay);
    if (close) close.focus();
  }
  function closeModal() {
    var overlay = $("#product-modal");
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  /* ---------- carrinho / checkout ---------- */
  function renderCart() {
    var count = $("#cart-count");
    if (count) count.textContent = String(cartCount());
    var box = $("#cart-items");
    if (!box) return;
    // remove itens que não existem mais ou deixaram de ter preço
    cart = cart.filter(function (i) { var p = productById(i.id); return p && p.priceCents != null; });
    box.innerHTML = cart.map(function (i) {
      var p = productById(i.id);
      return '<div class="cart-item"><div><h3>' + escapeHtml(p.name) + '</h3><span class="unit">' +
        formatPrice(p.priceCents) + escapeHtml(p.period || "") + " por licença</span></div>" +
        '<span class="line-total">' + formatPrice(p.priceCents * i.quantity) + "</span>" +
        '<div class="qty-control"><button type="button" data-qty="-1" data-id="' + escapeHtml(p.id) + '" aria-label="Diminuir quantidade">−</button>' +
        "<strong>" + i.quantity + '</strong><button type="button" data-qty="1" data-id="' + escapeHtml(p.id) + '" aria-label="Aumentar quantidade">+</button></div>' +
        '<button class="remove-item" type="button" data-remove="' + escapeHtml(p.id) + '">Remover</button></div>';
    }).join("");
    var hasItems = cart.length > 0;
    $("#cart-empty").hidden = hasItems;
    $("#checkout-form").hidden = !hasItems;
    $("#cart-total").textContent = formatPrice(cartTotalCents());
  }
  function openCart() {
    lastFocused = document.activeElement;
    renderCart();
    $("#cart-overlay").hidden = false;
    document.body.style.overflow = "hidden";
    var close = $("[data-close-cart]", $("#cart-overlay"));
    if (close) close.focus();
  }
  function closeCart() {
    var overlay = $("#cart-overlay");
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  function showCheckoutError(message) {
    var el = $("#checkout-error");
    el.textContent = message;
    el.hidden = !message;
  }
  function showPaymentsNotConfigured() {
    var notice = $("#checkout-notice");
    notice.innerHTML = "<strong>Pagamento online ainda não ativado</strong>" +
      "No momento não é possível concluir o pagamento pelo site e nenhum valor foi cobrado. " +
      "Para comprar agora, abra um ticket no nosso Discord e finalize por lá." +
      '<button class="btn btn-dark btn-block" type="button" data-ticket-cart>Pedir por ticket no Discord</button>';
    notice.hidden = false;
  }

  function validateCheckout(form) {
    var data = {
      name: form.elements.name.value.trim(),
      email: form.elements.email.value.trim(),
      discord_user_id: form.elements.discord_user_id.value.trim(),
      guild_id: form.elements.guild_id.value.trim()
    };
    var problems = [];
    function mark(field, invalid) {
      form.elements[field].classList.toggle("is-invalid", invalid);
      if (invalid) problems.push(field);
    }
    mark("name", data.name.length < 2);
    mark("email", !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email));
    mark("discord_user_id", !/^\d{17,20}$/.test(data.discord_user_id));
    mark("guild_id", !/^\d{17,20}$/.test(data.guild_id));
    if (problems.length) {
      var labels = { name: "nome", email: "e-mail válido", discord_user_id: "ID de usuário do Discord (17 a 20 números)", guild_id: "ID do servidor (17 a 20 números)" };
      showCheckoutError("Confira os campos: " + problems.map(function (f) { return labels[f]; }).join(", ") + ".");
      form.elements[problems[0]].focus();
      return null;
    }
    showCheckoutError("");
    return data;
  }

  function submitCheckout(ev) {
    ev.preventDefault();
    var form = ev.target;
    if (!cart.length) { showCheckoutError("Seu carrinho está vazio."); return; }
    var customer = validateCheckout(form);
    if (!customer) return;

    var button = $("#checkout-submit");
    var notice = $("#checkout-notice");
    notice.hidden = true;
    button.disabled = true;
    button.textContent = "Processando…";

    var payload = {
      items: cart.map(function (i) { return { product_id: i.id, quantity: i.quantity }; }),
      customer: customer
    };

    fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { ok: res.ok, status: res.status, body: body || {} };
      });
    }).then(function (result) {
      var body = result.body;
      if (result.ok && body.checkout_url) {
        try {
          if (body.order_id) window.sessionStorage.setItem("theus-systems-last-order", String(body.order_id));
        } catch (e) { /* ignora */ }
        window.location.href = body.checkout_url;
        return;
      }
      button.disabled = false;
      button.textContent = "Pagar pelo site";
      if (body.code === "payments_not_configured") {
        showPaymentsNotConfigured();
        return;
      }
      showCheckoutError(body.error || "Não foi possível iniciar o pagamento agora. Tente novamente ou compre por ticket no Discord.");
    }).catch(function () {
      button.disabled = false;
      button.textContent = "Pagar pelo site";
      showCheckoutError("Falha de conexão ao iniciar o pagamento. Confira sua internet e tente de novo, ou compre por ticket no Discord.");
    });
  }

  /* ---------- produtos via API (com fallback local) ---------- */
  function normalizeProduct(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = raw.slug || raw.id || raw.product_id;
    var name = raw.name || raw.title;
    if (!id || !name) return null;
    var priceCents = null;
    if (typeof raw.price_cents === "number") priceCents = raw.price_cents;
    else if (typeof raw.priceCents === "number") priceCents = raw.priceCents;
    else if (typeof raw.price === "number") priceCents = Math.round(raw.price * 100);
    var known = null;
    FALLBACK_PRODUCTS.forEach(function (p) { if (p.id === id) known = p; });
    var category = raw.category || (known && known.category) || "bots";
    var labels = { bots: "Bots Discord", fivem: "FiveM", seguranca: "Segurança", keys: "Keys de Jogos" };
    return {
      id: String(id),
      name: String(name),
      category: category,
      categoryLabel: raw.category_label || labels[category] || (known && known.categoryLabel) || "Produto",
      badge: raw.badge || (priceCents == null ? "Sob consulta" : (known && known.badge) || "Disponível"),
      icon: raw.icon || (known && known.icon) || (category === "keys" ? "key" : "panel"),
      priceCents: priceCents,
      period: raw.period || (known && known.period) || (priceCents != null ? "/mês" : ""),
      description: raw.description || (known && known.description) || "",
      stock: typeof raw.stock === "number" ? raw.stock
        : (raw.metadata && typeof raw.metadata.stock === "number" ? raw.metadata.stock : null),
      features: Array.isArray(raw.features) && raw.features.length ? raw.features.map(String) : (known ? known.features : [])
    };
  }

  function refreshProductsFromApi() {
    if (!$("#product-grid")) return;
    fetch("/api/products", { headers: { Accept: "application/json" } })
      .then(function (res) { if (!res.ok) throw new Error("products " + res.status); return res.json(); })
      .then(function (body) {
        var list = Array.isArray(body) ? body : (body && Array.isArray(body.products) ? body.products : null);
        if (!list) return;
        var normalized = list.map(normalizeProduct).filter(Boolean);
        if (!normalized.length) return;
        products = normalized;
        coverIndex = 0;
        renderCatalog();
        renderCoverflow();
        renderCart();
        updateOfferPrice();
      })
      .catch(function () { /* mantém o fallback local */ });
  }

  function updateOfferPrice() {
    var el = $("[data-offer-price]");
    var bot = productById("bot-ticket-theus-systems");
    if (el && bot && bot.priceCents != null) {
      el.innerHTML = formatPrice(bot.priceCents) + "<small>" + escapeHtml(bot.period || "") + "</small>";
    }
  }

  /* ---------- página de retorno ---------- */
  function initReturnPage() {
    var card = $("#status-card");
    if (!card) return;
    var params = new URLSearchParams(window.location.search);
    var orderId = params.get("order_id") || params.get("orderId") || "";
    var token = params.get("token") || "";
    var queryStatus = (params.get("status") || "").toLowerCase();

    function render(state, title, message) {
      card.className = "status-card is-" + state;
      var icons = {
        success: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
        pending: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
        failed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        unknown: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
      };
      $("#status-icon").innerHTML = icons[state] || icons.unknown;
      $("#status-title").textContent = title;
      $("#status-message").textContent = message;
      var ref = $("#order-ref");
      if (orderId) { ref.textContent = "Pedido: " + orderId; ref.hidden = false; }
      else ref.hidden = true;
    }

    function renderByStatus(status) {
      var s = String(status || "").toLowerCase();
      if (["paid", "approved", "success", "succeeded", "completed", "confirmed", "active"].indexOf(s) !== -1) {
        render("success", "Pagamento confirmado",
          "Recebemos a confirmação do seu pagamento. A licença será ativada para o servidor informado no checkout. Se precisar de ajuda, abra um ticket no Discord informando o número do pedido.");
      } else if (["pending", "processing", "waiting", "in_process", "created"].indexOf(s) !== -1) {
        render("pending", "Pagamento pendente",
          "Seu pagamento ainda está sendo processado. Assim que for confirmado, a licença será ativada para o servidor informado. Você pode atualizar esta página em alguns instantes.");
      } else if (["failed", "rejected", "cancelled", "canceled", "refunded", "expired", "error"].indexOf(s) !== -1) {
        render("failed", "Pagamento não concluído",
          "O pagamento não foi confirmado e nenhuma licença foi ativada. Você pode tentar novamente pelo site ou concluir a compra por ticket no Discord.");
      } else {
        render("unknown", "Status em verificação",
          "Ainda não conseguimos confirmar o status deste pedido. Aguarde alguns instantes e atualize a página, ou abra um ticket no Discord informando o número do pedido.");
      }
    }

    if (!orderId) {
      if (queryStatus) { renderByStatus(queryStatus); return; }
      render("unknown", "Nenhum pedido informado",
        "Não encontramos o número do pedido neste link. Se você acabou de pagar, confira o link de retorno ou abra um ticket no Discord para verificarmos juntos.");
      return;
    }

    render("pending", "Consultando seu pedido…", "Estamos verificando o status do pagamento. Um instante.");
    $("#status-icon").innerHTML = '<span class="spinner" aria-hidden="true"></span>';

    var url = "/api/order-status?order_id=" + encodeURIComponent(orderId);
    if (token) url += "&token=" + encodeURIComponent(token);
    fetch(url, { headers: { Accept: "application/json" } })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (!res.ok) throw new Error((body && body.error) || ("status " + res.status));
          return body;
        });
      })
      .then(function (body) {
        renderByStatus(body.status || queryStatus);
      })
      .catch(function () {
        if (queryStatus) { renderByStatus(queryStatus); return; }
        render("unknown", "Não foi possível consultar agora",
          "A consulta do pedido falhou neste momento — isso não significa que o pagamento deu errado. Atualize a página em alguns instantes ou abra um ticket no Discord informando o número do pedido.");
      });
  }

  /* ---------- reveal / bento ---------- */
  function initReveal() {
    var items = $all(".reveal");
    if (reducedMotion || !("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    items.forEach(function (el) { observer.observe(el); });
  }
  function initBentoLight() {
    if (reducedMotion || !window.matchMedia("(hover: hover)").matches) return;
    $all(".bento-card").forEach(function (card) {
      card.addEventListener("pointermove", function (ev) {
        var r = card.getBoundingClientRect();
        card.style.setProperty("--mx", ((ev.clientX - r.left) / r.width * 100) + "%");
        card.style.setProperty("--my", ((ev.clientY - r.top) / r.height * 100) + "%");
      });
    });
  }

  /* ---------- eventos ---------- */
  function initStorePage() {
    if (!$("#product-grid")) return;
    renderCatalog();
    renderCoverflow();
    renderCart();
    updateOfferPrice();
    startCoverAutoplay();
    refreshProductsFromApi();

    $("#catalog-search").addEventListener("input", function (ev) {
      searchTerm = ev.target.value;
      renderCatalog();
    });
    document.addEventListener("click", function (ev) {
      var chip = ev.target.closest("[data-filter]");
      if (!chip) return;
      activeFilter = chip.getAttribute("data-filter");
      $all("[data-filter]").forEach(function (c) { c.classList.toggle("is-active", c.getAttribute("data-filter") === activeFilter); });
      renderCatalog();
      if (chip.classList.contains("category-link")) {
        var catalog = $("#catalogo");
        if (catalog) catalog.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
      }
    });
    $("#clear-filters").addEventListener("click", function () {
      searchTerm = ""; activeFilter = "todos";
      $("#catalog-search").value = "";
      $all("[data-filter]").forEach(function (c) {
        c.classList.toggle("is-active", c.getAttribute("data-filter") === "todos");
      });
      renderCatalog();
    });

    $("#cover-prev").addEventListener("click", function () { goCover(-1); startCoverAutoplay(); });
    $("#cover-next").addEventListener("click", function () { goCover(1); startCoverAutoplay(); });
    $("#coverflow").addEventListener("pointerenter", function () { window.clearInterval(coverTimer); });
    $("#coverflow").addEventListener("pointerleave", startCoverAutoplay);

    $("#open-cart").addEventListener("click", openCart);
    $("#checkout-form").addEventListener("submit", submitCheckout);
    var ticketForm = $("#ticket-form");
    if (ticketForm) ticketForm.addEventListener("submit", submitTicket);
    var ticketCopy = $("#ticket-copy");
    if (ticketCopy) ticketCopy.addEventListener("click", function () {
      copyText($("#ticket-summary").value).then(function (copied) {
        $("#ticket-copy-status").textContent = copied
          ? "Resumo copiado! Agora abra o Discord e cole no ticket."
          : "Não deu para copiar automaticamente: toque no resumo, selecione tudo e copie manualmente.";
        if (!copied) { $("#ticket-summary").focus(); $("#ticket-summary").select(); }
      });
    });

    document.addEventListener("click", function (ev) {
      var ticketProduct = ev.target.closest("[data-ticket-product]");
      if (ticketProduct) {
        var tp = productById(ticketProduct.getAttribute("data-ticket-product"));
        if (tp) ticketForProduct(tp); else ticketGeneral();
        return;
      }
      if (ev.target.closest("[data-ticket-cart]")) { ticketForCart(); return; }
      var ticketInterest = ev.target.closest("[data-ticket-interest]");
      if (ticketInterest) { ticketForInterest(ticketInterest.getAttribute("data-ticket-interest")); return; }
      if (ev.target.closest("[data-ticket-general]")) { ticketGeneral(); return; }
      if (ev.target.closest("[data-close-ticket]")) { closeTicketModal(); return; }
      var add = ev.target.closest("[data-add]");
      if (add) { addToCart(add.getAttribute("data-add"), false); return; }
      var addOpen = ev.target.closest("[data-add-to-cart]");
      if (addOpen) { addToCart(addOpen.getAttribute("data-add-to-cart"), true); return; }
      var details = ev.target.closest("[data-details]");
      if (details) { openModal(details.getAttribute("data-details")); return; }
      var cover = ev.target.closest("[data-cover]");
      if (cover) {
        var idx = Number(cover.getAttribute("data-cover"));
        if (idx === coverIndex) openModal(products[idx].id);
        else { coverIndex = idx; positionCoverflow(); }
        return;
      }
      var dot = ev.target.closest("[data-cover-dot]");
      if (dot) { coverIndex = Number(dot.getAttribute("data-cover-dot")); positionCoverflow(); startCoverAutoplay(); return; }
      if (ev.target.closest("[data-close-modal]")) { closeModal(); return; }
      if (ev.target.closest("[data-close-cart]")) { closeCart(); return; }
      var qty = ev.target.closest("[data-qty]");
      if (qty) {
        var id = qty.getAttribute("data-id");
        var item = null;
        cart.forEach(function (i) { if (i.id === id) item = i; });
        if (item) setQuantity(id, Math.max(0, Math.min(99, item.quantity + Number(qty.getAttribute("data-qty")))));
        return;
      }
      var remove = ev.target.closest("[data-remove]");
      if (remove) { setQuantity(remove.getAttribute("data-remove"), 0); return; }
      if (ev.target.id === "product-modal") closeModal();
      if (ev.target.id === "cart-overlay") closeCart();
      if (ev.target.id === "ticket-modal") closeTicketModal();
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { closeModal(); closeCart(); closeTicketModal(); }
    });
  }

  function initCommon() {
    var year = $("#year");
    if (year) year.textContent = String(new Date().getFullYear());
    var menuButton = $("#menu-button");
    var mobileNav = $("#mobile-nav");
    if (menuButton && mobileNav) {
      menuButton.addEventListener("click", function () {
        var open = mobileNav.hidden;
        mobileNav.hidden = !open;
        menuButton.setAttribute("aria-expanded", String(open));
      });
      mobileNav.addEventListener("click", function () {
        mobileNav.hidden = true;
        menuButton.setAttribute("aria-expanded", "false");
      });
    }
    initReveal();
    initBentoLight();
    initAccountLink();
    $all("[data-count]").forEach(function (el) {
      var target = Number(el.getAttribute("data-count")) || 0;
      if (reducedMotion || !("IntersectionObserver" in window)) { el.textContent = String(target); return; }
      var obs = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        obs.disconnect();
        var start = null;
        function tick(ts) {
          if (!start) start = ts;
          var k = Math.min(1, (ts - start) / 1100);
          el.textContent = String(Math.round(target * k));
          if (k < 1) window.requestAnimationFrame(tick);
        }
        window.requestAnimationFrame(tick);
      }, { threshold: 0.4 });
      obs.observe(el);
    });
  }

  /* ---------- conta do cliente (cabeçalho) ---------- */
  function initAccountLink() {
    var link = $("#account-link");
    if (!link) return;
    fetch("/api/auth?action=me", { headers: { Accept: "application/json" } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (body) {
        if (body && body.authenticated && body.user) {
          currentUser = body.user;
          var first = String(body.user.name || "").trim().split(/\s+/)[0];
          link.textContent = first ? "Olá, " + first : "Minha conta";
          link.setAttribute("aria-label", "Minha conta (" + (body.user.email || "") + ")");
        }
      })
      .catch(function () { /* mantém "Entrar" */ });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initCommon();
    initStorePage();
    initReturnPage();
  });
})();
