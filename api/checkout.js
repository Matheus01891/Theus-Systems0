// POST /api/checkout
// Body: { items: [{ product_id, quantity }],
//         customer: { name, email, discord_user_id, guild_id } }
// 200: { checkout_url, order_id, status, token, total_cents, currency }
// 503: { error, code: 'payments_not_configured' } sem Supabase/Mercado Pago.
// Preços vêm sempre do banco; o cliente nunca informa preço.
import crypto from 'node:crypto';
import { getConfig, resolveSiteUrl } from '../lib/config.js';
import { guardMethod, readJsonBody, sendError, sendJson } from '../lib/http.js';
import { createCheckoutPreference } from '../lib/mercadopago.js';
import {
  BOT_TICKET_SLUG,
  calculateTotalCents,
  generatePublicToken,
  hashPublicToken,
  isUuid,
  validateCheckoutInput,
} from '../lib/orders.js';
import {
  deleteOrder,
  findProductsByIdsOrSlugs,
  insertOrder,
  insertOrderItems,
  updateOrder,
} from '../lib/supabase.js';

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['POST'])) return;

  if (!config.isPaymentsConfigured) {
    return sendError(
      res,
      503,
      'Pagamentos ainda não configurados. Fale com a Theus Systems pelo Discord.',
      'payments_not_configured',
    );
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendError(res, 400, 'JSON inválido.', 'invalid_json');
  }

  const validation = validateCheckoutInput(body);
  if (!validation.ok) {
    return sendError(res, 400, validation.error, 'invalid_input');
  }
  const { items, customer } = validation.value;

  let products;
  try {
    products = await findProductsByIdsOrSlugs(
      config,
      items.map((item) => item.product_id),
      isUuid,
    );
  } catch {
    return sendError(res, 502, 'Não foi possível validar os produtos agora.', 'products_unavailable');
  }

  const byRef = new Map();
  for (const product of products || []) {
    byRef.set(product.id, product);
    byRef.set(product.slug, product);
  }

  const orderItems = [];
  for (const item of items) {
    const product = byRef.get(item.product_id);
    if (!product || !product.is_active) {
      return sendError(res, 400, 'Produto não encontrado ou indisponível.', 'product_not_available');
    }
    if (!product.checkout_enabled || product.price_cents == null) {
      return sendError(
        res,
        400,
        'Este produto é sob consulta e não tem checkout online.',
        'quote_only',
      );
    }
    orderItems.push({
      product_id: product.id,
      product_slug: product.slug,
      product_name: product.name,
      unit_price_cents: product.price_cents,
      quantity: item.quantity,
      subtotal_cents: product.price_cents * item.quantity,
      currency: product.currency || 'BRL',
    });
  }

  // Licença do bot é por servidor: sem guild_id não há o que ativar.
  if (orderItems.some((item) => item.product_slug === BOT_TICKET_SLUG) && !customer.guild_id) {
    return sendError(
      res,
      400,
      'Informe o ID do servidor (guild) do Discord para ativar a licença do bot.',
      'guild_id_required',
    );
  }

  const totalCents = calculateTotalCents(orderItems);
  const orderId = crypto.randomUUID();
  const publicToken = generatePublicToken();

  try {
    await insertOrder(config, {
      id: orderId,
      status: 'pending',
      customer_name: customer.name,
      customer_email: customer.email,
      discord_user_id: customer.discord_user_id,
      guild_id: customer.guild_id,
      total_cents: totalCents,
      currency: 'BRL',
      public_token_hash: hashPublicToken(publicToken),
    });
  } catch {
    return sendError(res, 502, 'Não foi possível criar o pedido agora.', 'order_create_failed');
  }

  try {
    await insertOrderItems(
      config,
      orderItems.map(({ currency, ...item }) => ({ ...item, order_id: orderId })),
    );
  } catch {
    await deleteOrder(config, orderId).catch(() => {});
    return sendError(res, 502, 'Não foi possível criar o pedido agora.', 'order_create_failed');
  }

  let preference;
  try {
    preference = await createCheckoutPreference(config, {
      orderId,
      items: orderItems,
      customer,
      siteUrl: resolveSiteUrl(config, req),
      publicToken,
    });
  } catch {
    await updateOrder(config, orderId, { status: 'cancelled' }).catch(() => {});
    return sendError(res, 502, 'Não foi possível iniciar o pagamento agora.', 'payment_create_failed');
  }

  if (!preference.checkoutUrl) {
    await updateOrder(config, orderId, { status: 'cancelled' }).catch(() => {});
    return sendError(res, 502, 'Não foi possível iniciar o pagamento agora.', 'payment_create_failed');
  }

  await updateOrder(config, orderId, {
    mercadopago_preference_id: preference.preferenceId,
  }).catch(() => {});

  return sendJson(res, 200, {
    checkout_url: preference.checkoutUrl,
    order_id: orderId,
    status: 'pending',
    // Token público para consultar GET /api/order-status (guardado hasheado).
    token: publicToken,
    total_cents: totalCents,
    currency: 'BRL',
  });
}
