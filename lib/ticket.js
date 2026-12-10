// Pedido por ticket: validação dos dados do cliente e resumo para colar
// no Discord. Puro/testável; preços vêm sempre do banco (api/ticket-order.js).
import { BOT_TICKET_SLUG } from './orders.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISCORD_ID_RE = /^\d{17,20}$/;
export const TICKET_KINDS = ['product', 'cart', 'interest', 'general'];
// Tipo do ticket que o bot abre no Discord: compra (vendas) ou suporte.
export const TICKET_TYPES = ['compra', 'suporte'];

function cleanString(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

// Body: { kind, items: [{product_id, quantity}], subject,
//         customer: { name, email, discord_contact, guild_id, note } }
// discord_contact aceita usuário (@nome) ou ID numérico do Discord.
export function validateTicketInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Dados inválidos. Confira o formulário e tente de novo.' };
  }
  const kind = TICKET_KINDS.includes(body.kind) ? body.kind : 'general';
  // Sem tipo explícito: pedido de produto/carrinho/interesse é compra;
  // atendimento geral (ex.: vindo do assistente) é suporte.
  const ticketType = TICKET_TYPES.includes(body.ticket_type)
    ? body.ticket_type
    : (kind === 'general' ? 'suporte' : 'compra');
  const subject = cleanString(body.subject, 160);

  const items = [];
  if (body.items != null) {
    if (!Array.isArray(body.items) || body.items.length > 20) {
      return { ok: false, error: 'Itens do pedido inválidos.' };
    }
    const seen = new Set();
    for (const item of body.items) {
      const productId = item && typeof item.product_id === 'string' ? item.product_id.trim() : '';
      const quantity = item ? item.quantity : null;
      if (!productId || productId.length > 100) {
        return { ok: false, error: 'Item sem produto válido.' };
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 12) {
        return { ok: false, error: 'Quantidade inválida (1 a 12).' };
      }
      if (seen.has(productId)) return { ok: false, error: 'Produto repetido no pedido.' };
      seen.add(productId);
      items.push({ product_id: productId, quantity });
    }
  }
  if ((kind === 'product' || kind === 'cart') && items.length === 0) {
    return { ok: false, error: 'Escolha um produto para pedir por ticket.' };
  }

  const customer = body.customer;
  if (!customer || typeof customer !== 'object' || Array.isArray(customer)) {
    return { ok: false, error: 'Preencha seus dados para enviar o pedido.' };
  }
  const name = cleanString(customer.name, 120);
  const email = cleanString(customer.email, 254).toLowerCase();
  const discordContact = cleanString(customer.discord_contact, 80);
  const guildId = cleanString(customer.guild_id, 25);
  const note = cleanString(customer.note, 500);

  if (name.length < 2) return { ok: false, error: 'Informe seu nome.' };
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Informe um e-mail válido.' };
  if (discordContact.length < 2) {
    return { ok: false, error: 'Informe seu usuário ou ID do Discord para a loja te encontrar no ticket.' };
  }
  if (guildId && !DISCORD_ID_RE.test(guildId)) {
    return { ok: false, error: 'ID do servidor inválido: são de 17 a 20 números.' };
  }

  return {
    ok: true,
    value: {
      kind,
      ticket_type: ticketType,
      subject,
      items,
      customer: {
        name,
        email,
        discord_contact: discordContact,
        discord_user_id: DISCORD_ID_RE.test(discordContact) ? discordContact : null,
        guild_id: guildId || null,
        note,
      },
    },
  };
}

// O bot é licença por servidor: sem guild_id não há o que ativar.
export function ticketNeedsGuild(items) {
  return (items || []).some((item) => item.product_slug === BOT_TICKET_SLUG);
}

// Código curto e legível do pedido, derivado do uuid (ex.: TS-1A2B3C).
export function orderCode(orderId) {
  const hex = String(orderId || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return `TS-${(hex.slice(0, 6) || 'PEDIDO').padEnd(6, '0')}`;
}

export function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Resumo pronto para colar no ticket do Discord.
export function buildTicketSummary({ code, kind, ticketType, subject, items, totalCents, customer }) {
  const lines = ['Olá! Vim pelo site da Theus Systems e quero abrir um pedido por ticket.'];
  if (code) lines.push(`Código do pedido: ${code}`);
  if (ticketType) lines.push(`Tipo de ticket: ${ticketType === 'suporte' ? 'Suporte' : 'Compra'}`);
  if (subject) lines.push(`Assunto: ${subject}`);
  if (kind === 'interest' && !subject) lines.push('Assunto: interesse em produto em breve');
  if (items && items.length) {
    lines.push('Itens:');
    for (const item of items) {
      const price = item.unit_price_cents == null
        ? 'sob consulta'
        : `${formatBRL(item.unit_price_cents * item.quantity)}${item.billing_period === 'monthly' ? '/mês' : ''}`;
      lines.push(`- ${item.product_name} x${item.quantity} — ${price}`);
    }
    if (totalCents > 0) lines.push(`Total no site: ${formatBRL(totalCents)}`);
  }
  lines.push(`Nome: ${customer.name}`);
  lines.push(`E-mail: ${customer.email}`);
  lines.push(`Discord: ${customer.discord_contact}`);
  if (customer.guild_id) lines.push(`ID do servidor (guild): ${customer.guild_id}`);
  if (customer.note) lines.push(`Observação: ${customer.note}`);
  lines.push('Pode me passar os próximos passos?');
  return lines.join('\n');
}

// --- Acompanhamento público do pedido/ticket (código + e-mail) ---
// Aceita "TS-ABC123", "ts-abc123" ou só "ABC123"; devolve normalizado ou ''.
export function normalizeOrderCode(value) {
  const raw = typeof value === 'string' ? value.trim().toUpperCase() : '';
  const match = raw.match(/^(?:TS-)?([0-9A-F]{6})$/);
  return match ? `TS-${match[1]}` : '';
}

export function validateTrackingInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Informe o código do pedido e o e-mail usado no pedido.' };
  }
  const code = normalizeOrderCode(body.code);
  const email = cleanString(body.email, 254).toLowerCase();
  if (!code) return { ok: false, error: 'Código inválido. Ele tem o formato TS-ABC123.' };
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Informe o e-mail usado no pedido.' };
  return { ok: true, value: { code, email } };
}

// Entre os pedidos daquele e-mail, acha o do código (o mais recente primeiro).
export function findOrderByCode(orders, code) {
  const wanted = normalizeOrderCode(code);
  if (!wanted || !Array.isArray(orders)) return null;
  return orders.find((order) => order && orderCode(order.id) === wanted) || null;
}

// Só o que o dono do pedido pode ver: nada de nome, e-mail, Discord ou canal.
export function publicOrderTracking(order, items = []) {
  return {
    order_code: orderCode(order.id),
    status: order.status || null,
    payment_status: order.payment_status || null,
    ticket_type: order.ticket_type || null,
    ticket_status: order.ticket_status || null,
    ticket_opened_at: order.ticket_opened_at || null,
    total_cents: order.total_cents ?? null,
    currency: order.currency || 'BRL',
    created_at: order.created_at || null,
    updated_at: order.updated_at || null,
    items: (items || []).map((item) => ({
      product_name: item.product_name,
      quantity: item.quantity,
    })),
  };
}

// Histórico da conta logada (pedidos já filtrados por customer_id no servidor).
export function publicAccountHistory(orders, items = []) {
  const byOrder = new Map();
  for (const item of items || []) {
    if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, []);
    byOrder.get(item.order_id).push({
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price_cents: item.unit_price_cents ?? null,
      subtotal_cents: item.subtotal_cents ?? null,
    });
  }
  return (orders || []).map((order) => ({
    ...publicOrderTracking(order, []),
    items: byOrder.get(order.id) || [],
  }));
}

// Licenças da conta: só as ligadas a pedidos dela (guild ou último pedido).
export function publicAccountLicenses(licenses, orders, now = Date.now()) {
  const guilds = new Set((orders || []).map((o) => o && o.guild_id).filter(Boolean));
  const orderIds = new Set((orders || []).map((o) => o && o.id).filter(Boolean));
  return (licenses || [])
    .filter((l) => l && (guilds.has(l.guild_id) || orderIds.has(l.last_order_id)))
    .map((l) => {
      const expires = l.expires_at ? new Date(l.expires_at).getTime() : NaN;
      const expired = Number.isFinite(expires) && expires <= now;
      return {
        guild_id: l.guild_id,
        status: expired && l.status === 'active' ? 'expired' : (l.status || null),
        expires_at: l.expires_at || null,
      };
    });
}
