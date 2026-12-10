/* Assistente de dúvidas da Theus Systems (grátis, sem API paga).
   Base de conhecimento fixa da loja + correspondência por palavras-chave.
   Respostas honestas: nada de preço/prazo/estoque inventado. Quando não
   sabe ou a pessoa pede humano, oferece ticket de suporte (formulário do
   site já marcado como suporte, com a dúvida pré-preenchida). */
(function () {
  "use strict";

  var SUPPORT_OFFER = "Se quiser, abro um ticket de suporte para você falar com a loja no Discord.";

  var KNOWLEDGE = [
    {
      id: "preco-bot",
      keywords: ["preco", "preço", "valor", "custa", "quanto", "mensalidade", "assinatura"],
      answer: "O Bot de Ticket está exibido no site por R$ 12,90/mês por servidor. Os outros produtos (Painel de Gestão de Facção e Sistema de Logs) são sob consulta: o valor depende da necessidade do seu servidor e é fechado por ticket no Discord."
    },
    {
      id: "bot-recursos",
      keywords: ["bot", "ticket", "recurso", "funcao", "função", "faz", "painel", "transcript", "claim", "ranking"],
      answer: "O Bot de Ticket organiza o atendimento no seu Discord: painel com categorias, canais privados por ticket, assumir (claim) e fechar, transcript automático (inclui mensagens editadas/apagadas), ranking da staff, bloqueio de links, canal de voz do ticket e avisos de ticket parado/staff ausente. A licença é mensal, por servidor."
    },
    {
      id: "como-comprar",
      keywords: ["comprar", "compro", "compra", "pedido", "carrinho", "quero comprar", "adquirir", "fechar pedido"],
      answer: "Hoje a compra é fechada por ticket no Discord: escolha o produto no catálogo, clique em pedir por ticket, preencha seus dados e receba o código e o resumo do pedido. Com o bot da loja online no Discord, o ticket de compra abre sozinho com tudo escrito; se preferir, abra o Discord pelo botão e cole o resumo no canal de tickets."
    },
    {
      id: "pagamento",
      keywords: ["pagar", "pagamento", "pix", "cartao", "cartão", "boleto", "mercado pago", "online"],
      answer: "O pagamento online pelo site ainda não foi ativado, então nada é cobrado por aqui. Por enquanto o pagamento é combinado no ticket do Discord com a loja. Quando o pagamento online entrar, o site vai avisar."
    },
    {
      id: "ativacao",
      keywords: ["ativ", "ativacao", "ativação", "entrega", "receber", "prazo", "demora", "quando"],
      answer: "A ativação da licença acontece depois da confirmação do pagamento, vinculada ao ID do servidor (guild) que você informar. Como a compra é fechada por ticket, o prazo é combinado no atendimento — nada é ativado antes da confirmação. Guarde o código do pedido para acompanhar."
    },
    {
      id: "renovacao",
      keywords: ["renov", "renovacao", "renovação", "vence", "vencimento", "expira"],
      answer: "A licença do bot é mensal por servidor. Para renovar, abra um ticket informando o ID do servidor: após a confirmação do pagamento da renovação, o período é estendido para o mesmo servidor, sem trocar a configuração."
    },
    {
      id: "keys",
      keywords: ["key", "keys", "chave", "jogo", "jogos", "steam", "aleatoria", "aleatória", "random"],
      answer: "As keys aleatórias de jogos ainda estão em breve: não há venda nem estoque por enquanto. Você pode registrar o interesse pelo botão na seção de keys do site e ser avisado no lançamento."
    },
    {
      id: "key-problema",
      keywords: ["key nao funciona", "key não funciona", "invalida", "inválida", "erro ao resgatar", "nao resgata", "não resgata"],
      answer: "Não compartilhe a key com ninguém. Abra um ticket de suporte informando o código do pedido e o erro que apareceu ao resgatar: a loja verifica pelo registro da compra e orienta a solução conforme os termos e a comprovação do problema."
    },
    {
      id: "conta",
      keywords: ["conta", "login", "entrar", "cadastrar", "cadastro", "senha", "registrar"],
      answer: "Você pode criar conta na página Minha conta: cadastro com nome, e-mail e senha; depois é só entrar com e-mail e senha. Logado, o formulário de ticket já preenche seu nome e e-mail. Mas conta não é obrigatória para pedir por ticket."
    },
    {
      id: "sob-consulta",
      keywords: ["consulta", "orcamento", "orçamento", "faccao", "facção", "logs", "fivem", "gestao", "gestão"],
      answer: "Painel de Gestão de Facção FiveM e Sistema de Logs e Segurança são sob consulta: o valor depende do que o seu servidor precisa. Abra um ticket contando a necessidade e a loja passa a proposta antes de fechar."
    },
    {
      id: "suporte",
      keywords: ["suporte", "ajuda", "problema", "erro", "nao funciona", "não funciona", "quebrou", "bug"],
      answer: "O suporte é por ticket no Discord oficial da loja. Informe o produto, o servidor licenciado e, se tiver, o código do pedido — isso agiliza a verificação. " + SUPPORT_OFFER,
      offerSupport: true
    },
    {
      id: "humano",
      keywords: ["humano", "atendente", "pessoa", "falar com", "dono", "loja"],
      answer: "Claro! " + SUPPORT_OFFER,
      offerSupport: true
    },
    {
      id: "discord",
      keywords: ["discord", "servidor", "convite", "entrar no"],
      answer: "O Discord da loja é o canal de tickets de compra e suporte. Depois de enviar o pedido pelo site, use o botão Abrir o Discord e cole o resumo no ticket — ou, com o bot online, o ticket abre sozinho com tudo escrito."
    }
  ];

  var QUICK_QUESTIONS = [
    "Quanto custa o bot?",
    "Como compro?",
    "Como ativa a licença?",
    "E as keys de jogos?",
    "Preciso de suporte"
  ];

  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  // Retorna { answer, offerSupport } — offerSupport quando não sabe ou o
  // assunto pede atendimento humano.
  function answerQuestion(rawText) {
    var text = normalize(rawText);
    if (!text.trim()) {
      return { answer: "Pode escrever sua dúvida aqui que eu tento responder. " + SUPPORT_OFFER, offerSupport: true };
    }
    var best = null;
    var bestScore = 0;
    KNOWLEDGE.forEach(function (entry) {
      var score = 0;
      entry.keywords.forEach(function (keyword) {
        if (text.indexOf(normalize(keyword)) !== -1) score += keyword.length > 4 ? 2 : 1;
      });
      if (score > bestScore) { bestScore = score; best = entry; }
    });
    if (!best || bestScore === 0) {
      return {
        answer: "Essa eu não sei responder com certeza, e prefiro não chutar. " + SUPPORT_OFFER,
        offerSupport: true
      };
    }
    return { answer: best.answer, offerSupport: Boolean(best.offerSupport) };
  }

  var api = {
    KNOWLEDGE: KNOWLEDGE,
    QUICK_QUESTIONS: QUICK_QUESTIONS,
    answerQuestion: answerQuestion,
    normalize: normalize
  };
  if (typeof window !== "undefined") window.TheusAssistant = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---------------- widget (só no navegador) ---------------- */
  if (typeof document === "undefined") return;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function init() {
    var root = document.getElementById("assistant");
    if (!root) return;
    var toggle = document.getElementById("assistant-toggle");
    var panel = document.getElementById("assistant-panel");
    var messages = document.getElementById("assistant-messages");
    var form = document.getElementById("assistant-form");
    var input = document.getElementById("assistant-input");
    var quick = document.getElementById("assistant-quick");
    var greeted = false;
    var lastQuestion = "";

    function addMessage(text, who) {
      var bubble = el("div", "assistant-msg assistant-msg-" + who, text);
      messages.appendChild(bubble);
      messages.scrollTop = messages.scrollHeight;
      return bubble;
    }

    function addSupportButton() {
      var wrap = el("div", "assistant-msg assistant-msg-bot");
      var button = el("button", "btn btn-primary btn-block", "Abrir ticket de suporte");
      button.type = "button";
      button.addEventListener("click", function () {
        panel.hidden = true;
        if (window.TheusStore && window.TheusStore.openSupportTicket) {
          window.TheusStore.openSupportTicket(lastQuestion);
        }
      });
      wrap.appendChild(button);
      messages.appendChild(wrap);
      messages.scrollTop = messages.scrollHeight;
    }

    function ask(text) {
      var question = String(text || "").trim();
      if (!question) return;
      lastQuestion = question;
      addMessage(question, "user");
      var result = answerQuestion(question);
      window.setTimeout(function () {
        addMessage(result.answer, "bot");
        if (result.offerSupport) addSupportButton();
      }, 250);
    }

    toggle.addEventListener("click", function () {
      panel.hidden = !panel.hidden;
      toggle.setAttribute("aria-expanded", String(!panel.hidden));
      if (!panel.hidden && !greeted) {
        greeted = true;
        addMessage("Oi! Sou o assistente da Theus Systems. Posso tirar dúvidas sobre o bot, compra, ativação, keys e conta. Se eu não der conta, te passo para um ticket de suporte no Discord.", "bot");
      }
      if (!panel.hidden) input.focus();
    });

    QUICK_QUESTIONS.forEach(function (question) {
      var chip = el("button", "assistant-chip", question);
      chip.type = "button";
      chip.addEventListener("click", function () { ask(question); });
      quick.appendChild(chip);
    });

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      ask(input.value);
      input.value = "";
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
