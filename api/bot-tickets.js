// /api/bot-tickets — fila de tickets do site para o bot do Discord.
// Protegida pela variável BOT_API_TOKEN (header x-bot-token, nunca na URL).
// Sem BOT_API_TOKEN configurado, responde 503 bot_not_configured; token
// errado, 401. GET lista pedidos aguardando abertura (ticket_status =
// awaiting_bot); POST marca aberto (com channel_id), erro (volta à fila)
// ou fechado. Só o bot da loja deve ter esse token.
import {
  botTicketPatch, isBotAuthorized, toBotTicket, validateBotTicketUpdate,
} from '../lib/bot-tickets.js';
import { getConfig } from '../lib/config.js';
import { guardMethod, readJsonBody, sendError, sendJson } from '../lib/http.js';
import {
  getBotTicketOrder, listAwaitingBotTickets, listOrderItems, updateOrder,
} from '../lib/supabase.js';

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['GET', 'POST'])) return;

  if (!config.isBotApiConfigured) {
    return sendError(
      res, 503,
      'Integração com o bot ainda não ativada: crie a variável BOT_API_TOKEN na Vercel e faça um novo deploy.',
      'bot_not_configured',
    );
  }
  const provided = req.headers?.['x-bot-token'] || req.headers?.['X-Bot-Token'];
  if (!isBotAuthorized(provided, config.botApiToken)) {
    return sendError(res, 401, 'Token do bot inválido ou ausente.', 'bot_unauthorized');
  }
  if (!config.isSupabaseConfigured) {
    return sendError(res, 503, 'Banco de dados ainda não configurado.', 'service_not_configured');
  }

  try {
    if (req.method === 'GET') {
      const orders = await listAwaitingBotTickets(config);
      const tickets = [];
      for (const order of orders || []) {
        const items = await listOrderItems(config, order.id).catch(() => []);
        tickets.push(toBotTicket(order, items));
      }
      return sendJson(res, 200, { tickets });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendError(res, 400, 'Corpo JSON inválido.', 'invalid_json');
    }
    const validation = validateBotTicketUpdate(body);
    if (!validation.ok) return sendError(res, 400, validation.error, 'invalid_input');

    const existing = await getBotTicketOrder(config, validation.value.order_id);
    if (!existing) return sendError(res, 404, 'Pedido não encontrado.', 'order_not_found');

    // Idempotência: se já está aberto no mesmo canal, confirma sem mexer.
    if (
      validation.value.action === 'open'
      && existing.ticket_status === 'open'
      && existing.discord_channel_id === validation.value.channel_id
    ) {
      return sendJson(res, 200, { ok: true, ticket: toBotTicket(existing) });
    }

    const updated = await updateOrder(
      config, validation.value.order_id, botTicketPatch(validation.value),
    );
    return sendJson(res, 200, { ok: true, ticket: toBotTicket(updated || existing) });
  } catch {
    // Inclui o caso da migração ainda não aplicada (colunas novas ausentes).
    return sendError(res, 502, 'Não foi possível acessar a fila de tickets agora.', 'bot_tickets_unavailable');
  }
}
