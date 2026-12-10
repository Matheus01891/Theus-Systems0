// Fila site -> bot do Discord: lógica pura da rota /api/bot-tickets.
// O bot consulta pedidos aguardando abertura e avisa quando cria o canal.
// Autenticação por BOT_API_TOKEN em header (nunca na URL), comparação em
// tempo constante igual à do painel admin.
import { createHash, timingSafeEqual } from 'node:crypto';
import { orderCode } from './ticket.js';

function digest(value) {
  return createHash('sha256').update(String(value ?? ''), 'utf8').digest();
}

export function isBotAuthorized(providedToken, expectedToken) {
  if (!expectedToken || !providedToken) return false;
  return timingSafeEqual(digest(providedToken), digest(expectedToken));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DISCORD_ID_RE = /^\d{17,20}$/;
export const BOT_TICKET_ACTIONS = ['open', 'error', 'close'];

// Body do POST: { order_id, action: 'open'|'error'|'close', channel_id?, error? }
export function validateBotTicketUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corpo inválido: envie um objeto JSON.' };
  }
  const orderId = typeof body.order_id === 'string' ? body.order_id.trim() : '';
  if (!UUID_RE.test(orderId)) return { ok: false, error: 'order_id inválido.' };
  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
  if (!BOT_TICKET_ACTIONS.includes(action)) {
    return { ok: false, error: `action: use uma de ${BOT_TICKET_ACTIONS.join(', ')}.` };
  }
  const channelId = typeof body.channel_id === 'string' ? body.channel_id.trim() : '';
  if (action === 'open' && !DISCORD_ID_RE.test(channelId)) {
    return { ok: false, error: 'channel_id inválido: são de 17 a 20 números.' };
  }
  if (channelId && !DISCORD_ID_RE.test(channelId)) {
    return { ok: false, error: 'channel_id inválido: são de 17 a 20 números.' };
  }
  const errorNote = typeof body.error === 'string' ? body.error.trim().slice(0, 300) : '';
  return { ok: true, value: { order_id: orderId, action, channel_id: channelId || null, error: errorNote } };
}

// Patch aplicado em orders conforme a ação do bot.
export function botTicketPatch(value, now = new Date()) {
  if (value.action === 'open') {
    return {
      ticket_status: 'open',
      discord_channel_id: value.channel_id,
      ticket_opened_at: now.toISOString(),
    };
  }
  if (value.action === 'close') {
    return { ticket_status: 'closed' };
  }
  // error: volta para a fila com a anotação do erro no assunto? Não: mantém
  // aguardando para nova tentativa e guarda o erro na observação do ticket
  // apenas se estiver vazia — quem decide é a rota; aqui só o status.
  return { ticket_status: 'awaiting_bot' };
}

// Visão do pedido para o bot: só o necessário para abrir o canal e postar
// o resumo. Nada de hash de token, dados de pagamento ou senha.
export function toBotTicket(order, items = []) {
  return {
    order_id: order.id,
    order_code: orderCode(order.id),
    ticket_type: order.ticket_type === 'suporte' ? 'suporte' : 'compra',
    ticket_status: order.ticket_status || 'awaiting_bot',
    subject: order.ticket_subject || null,
    note: order.ticket_note || null,
    customer: {
      name: order.customer_name,
      email: order.customer_email,
      discord_user_id: order.discord_user_id || null,
      discord_username: order.discord_username || null,
    },
    guild_id: order.guild_id || null,
    total_cents: order.total_cents,
    currency: order.currency || 'BRL',
    items: (items || []).map((item) => ({
      product_slug: item.product_slug,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price_cents: item.unit_price_cents,
      subtotal_cents: item.subtotal_cents,
    })),
    created_at: order.created_at,
  };
}
