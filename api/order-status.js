// Consulta pública de pedido/ticket, sem nova função na Vercel:
// - GET  /api/order-status?order_id=<uuid>&token=<token público> (retorno do pagamento)
// - POST /api/order-status { code: "TS-ABC123", email } (página acompanhar.html)
// No POST o e-mail vai no corpo (não na URL) e a resposta é mínima:
// status do pedido/ticket e itens, sem dados pessoais nem canal do Discord.
// Código ou e-mail errados recebem o mesmo 404 genérico.
import { getConfig } from '../lib/config.js';
import { getQuery, guardMethod, isSameOriginRequest, readJsonBody, sendError, sendJson } from '../lib/http.js';
import { isUuid, publicTokenMatches } from '../lib/orders.js';
import { getBotLicense, getOrderById, listOrderItems, listOrdersByEmail } from '../lib/supabase.js';
import { findOrderByCode, publicOrderTracking, validateTrackingInput } from '../lib/ticket.js';

async function trackingByCodeAndEmail(req, res, config) {
  if (!isSameOriginRequest(req)) {
    return sendError(res, 403, 'Origem não permitida.', 'forbidden_origin');
  }
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendError(res, 400, 'Dados inválidos. Confira o código e o e-mail.', 'invalid_input');
  }
  const validation = validateTrackingInput(body);
  if (!validation.ok) {
    return sendError(res, 400, validation.error, 'invalid_input');
  }
  if (!config.isSupabaseConfigured) {
    return sendError(res, 503, 'Consulta de pedidos ainda não configurada.', 'service_not_configured');
  }
  let order;
  try {
    const orders = await listOrdersByEmail(config, validation.value.email);
    order = findOrderByCode(orders, validation.value.code);
  } catch {
    return sendError(res, 502, 'Não foi possível consultar o pedido agora.', 'order_unavailable');
  }
  if (!order) {
    return sendError(res, 404, 'Pedido não encontrado. Confira o código e o e-mail usado no pedido.', 'order_not_found');
  }
  let items = [];
  try {
    items = (await listOrderItems(config, order.id)) || [];
  } catch {
    return sendError(res, 502, 'Não foi possível consultar o pedido agora.', 'order_unavailable');
  }
  return sendJson(res, 200, publicOrderTracking(order, items));
}

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['GET', 'POST'])) return;
  if (req.method === 'POST') return trackingByCodeAndEmail(req, res, config);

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
        license = { guild_id: row.guild_id, status: row.status, expires_at: row.expires_at };
      }
    }
  } catch {
    return sendError(res, 502, 'Não foi possível consultar o pedido agora.', 'order_unavailable');
  }
  return sendJson(res, 200, {
    order_id: order.id,
    status: order.status,
    payment_status: order.payment_status,
    ticket_type: order.ticket_type || null,
    ticket_status: order.ticket_status || null,
    ticket_opened_at: order.ticket_opened_at || null,
    total_cents: order.total_cents,
    currency: order.currency,
    created_at: order.created_at,
    paid_at: order.paid_at,
    items,
    license,
  });
}
