// POST /api/ticket-order — registra um pedido por ticket (sem cobrar nada).
// Body: { kind, items: [{product_id, quantity}], subject,
//         customer: { name, email, discord_contact, guild_id, note } }
// 201: { order_id, order_code, status: 'pending', summary, total_cents }
// Preços vêm sempre do banco; produto sob consulta entra com preço 0 no
// registro e "sob consulta" no resumo. Login não é exigido: se houver
// sessão válida, o pedido fica vinculado à conta (customer_id).
import crypto from 'node:crypto';
import { getConfig } from '../lib/config.js';
import {
  guardMethod, isSameOriginRequest, readJsonBody, sendError, sendJson,
} from '../lib/http.js';
import {
  calculateTotalCents, generatePublicToken, hashPublicToken, isUuid,
} from '../lib/orders.js';
import {
  buildTicketSummary, orderCode, ticketNeedsGuild, validateTicketInput,
} from '../lib/ticket.js';
import { hashSessionToken, parseSessionCookie } from '../lib/auth.js';
import {
  deleteOrder, findProductsByIdsOrSlugs, getCustomerSessionByTokenHash,
  insertOrder, insertOrderItems,
} from '../lib/supabase.js';

async function sessionCustomerId(config, req) {
  try {
    const token = parseSessionCookie(req);
    if (!token) return null;
    const session = await getCustomerSessionByTokenHash(config, hashSessionToken(token));
    if (!session || new Date(session.expires_at).getTime() <= Date.now()) return null;
    return session.customer_id;
  } catch {
    return null; // contas ainda não ativadas não bloqueiam o ticket
  }
}

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['POST'])) return;
  if (!isSameOriginRequest(req)) {
    return sendError(res, 403, 'Requisição não permitida.', 'forbidden_origin');
  }
  if (!config.isSupabaseConfigured) {
    return sendError(
      res, 503,
      'O registro de pedidos ainda não foi ativado. Abra o ticket no Discord e cole o resumo do pedido.',
      'ticket_not_configured',
    );
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendError(res, 400, 'Dados inválidos. Confira o formulário e tente de novo.', 'invalid_json');
  }
  const validation = validateTicketInput(body);
  if (!validation.ok) return sendError(res, 400, validation.error, 'invalid_input');
  const { kind, ticket_type: ticketType, subject, items, customer } = validation.value;

  let orderItems = [];
  if (items.length) {
    let products;
    try {
      products = await findProductsByIdsOrSlugs(
        config, items.map((item) => item.product_id), isUuid,
      );
    } catch {
      return sendError(res, 502, 'Não foi possível validar os produtos agora.', 'products_unavailable');
    }
    const byRef = new Map();
    for (const product of products || []) {
      byRef.set(product.id, product);
      byRef.set(product.slug, product);
    }
    for (const item of items) {
      const product = byRef.get(item.product_id);
      if (!product || !product.is_active) {
        return sendError(res, 400, 'Produto não encontrado ou indisponível.', 'product_not_available');
      }
      orderItems.push({
        product_id: product.id,
        product_slug: product.slug,
        product_name: product.name,
        // Sob consulta: 0 no registro, "sob consulta" no resumo.
        unit_price_cents: product.price_cents ?? 0,
        price_cents: product.price_cents ?? null,
        billing_period: product.billing_period,
        quantity: item.quantity,
        subtotal_cents: (product.price_cents ?? 0) * item.quantity,
      });
    }
  }

  if (ticketNeedsGuild(orderItems) && !customer.guild_id) {
    return sendError(
      res, 400,
      'Informe o ID do servidor (guild) do Discord: a licença do bot é por servidor.',
      'guild_id_required',
    );
  }

  const totalCents = calculateTotalCents(orderItems);
  const orderId = crypto.randomUUID();
  const code = orderCode(orderId);
  const customerId = await sessionCustomerId(config, req);

  const baseOrder = {
    id: orderId,
    status: 'pending',
    customer_name: customer.name,
    customer_email: customer.email,
    discord_user_id: customer.discord_user_id,
    guild_id: customer.guild_id,
    total_cents: totalCents,
    currency: 'BRL',
    public_token_hash: hashPublicToken(generatePublicToken()),
  };
  // Colunas novas (migração de contas/ticket). Se a migração ainda não foi
  // aplicada, o insert com elas falha e repetimos só com as colunas antigas,
  // para o pedido nunca ficar sem registro por causa disso.
  const extendedOrder = {
    ...baseOrder,
    customer_id: customerId,
    discord_username: customer.discord_user_id ? null : customer.discord_contact,
    ticket_subject: subject || null,
    ticket_note: customer.note || null,
    source: 'ticket',
  };
  // Fila para o bot abrir o canal no Discord (migração ticket-bot). Se ela
  // ainda não foi aplicada, tenta sem as colunas novas, depois só as
  // antigas — o pedido nunca fica sem registro por causa disso.
  const queuedOrder = {
    ...extendedOrder,
    ticket_type: ticketType,
    ticket_status: 'awaiting_bot',
  };

  try {
    await insertOrder(config, queuedOrder);
  } catch {
    try {
      await insertOrder(config, extendedOrder);
    } catch {
      try {
        await insertOrder(config, baseOrder);
      } catch {
        return sendError(res, 502, 'Não foi possível registrar o pedido agora.', 'order_create_failed');
      }
    }
  }

  if (orderItems.length) {
    try {
      await insertOrderItems(
        config,
        orderItems.map((item) => ({
          order_id: orderId,
          product_id: item.product_id,
          product_slug: item.product_slug,
          product_name: item.product_name,
          unit_price_cents: item.unit_price_cents,
          quantity: item.quantity,
          subtotal_cents: item.subtotal_cents,
        })),
      );
    } catch {
      await deleteOrder(config, orderId).catch(() => {});
      return sendError(res, 502, 'Não foi possível registrar o pedido agora.', 'order_create_failed');
    }
  }

  const summary = buildTicketSummary({
    code,
    kind,
    ticketType,
    subject,
    items: orderItems.map((item) => ({
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price_cents: item.price_cents,
      billing_period: item.billing_period,
    })),
    totalCents,
    customer,
  });

  return sendJson(res, 201, {
    order_id: orderId,
    order_code: code,
    status: 'pending',
    ticket_type: ticketType,
    ticket_status: 'awaiting_bot',
    total_cents: totalCents,
    currency: 'BRL',
    summary,
  });
}
