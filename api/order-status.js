// GET /api/order-status?order_id=<uuid>&token=<token público>
// O token é comparado com o hash salvo no pedido; sem ele, nada é revelado.
import { getConfig } from '../lib/config.js';
import { getQuery, guardMethod, sendError, sendJson } from '../lib/http.js';
import { isUuid, publicTokenMatches } from '../lib/orders.js';
import { getBotLicense, getOrderById, listOrderItems } from '../lib/supabase.js';

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['GET'])) return;

  const query = getQuery(req);
  const orderId = typeof query.order_id === 'string' ? query.order_id.trim() : '';
  const token = typeof query.token === 'string' ? query.token.trim() : '';
  if (!isUuid(orderId) || !token) {
    return sendError(res, 400, 'Informe order_id e token válidos.', 'invalid_input');
  }

  if (!config.isSupabaseConfigured) {
    return sendError(res, 503, 'Consulta de pedidos ainda não configurada.', 'service_not_configured');
  }

  let order;
  try {
    order = await getOrderById(config, orderId);
  } catch {
    return sendError(res, 502, 'Não foi possível consultar o pedido agora.', 'order_unavailable');
  }

  // 404 genérico tanto para pedido inexistente quanto token errado.
  if (!order || !publicTokenMatches(token, order.public_token_hash)) {
    return sendError(res, 404, 'Pedido não encontrado.', 'order_not_found');
  }

  let items = [];
  let license = null;
  try {
    items = (await listOrderItems(config, orderId)) || [];
    if (order.guild_id) {
      const row = await getBotLicense(config, order.guild_id);
      if (row) {
        license = {
          guild_id: row.guild_id,
          status: row.status,
          expires_at: row.expires_at,
        };
      }
    }
  } catch {
    return sendError(res, 502, 'Não foi possível consultar o pedido agora.', 'order_unavailable');
  }

  return sendJson(res, 200, {
    order_id: order.id,
    status: order.status,
    payment_status: order.payment_status,
    total_cents: order.total_cents,
    currency: order.currency,
    created_at: order.created_at,
    paid_at: order.paid_at,
    items,
    license,
  });
}
