// Cliente mínimo do Mercado Pago (Checkout Pro + consulta de pagamento).
// Pix e cartão ficam habilitados pelo padrão da preferência (nada excluído).

const API_BASE = 'https://api.mercadopago.com';

export class MercadoPagoError extends Error {
  constructor(status) {
    super('mercadopago_request_failed');
    this.name = 'MercadoPagoError';
    this.status = status;
  }
}

async function request(config, path, { method = 'GET', body, idempotencyKey } = {}) {
  const headers = {
    Authorization: `Bearer ${config.mercadoPagoAccessToken}`,
    Accept: 'application/json',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new MercadoPagoError(0);
  }
  if (!response.ok) throw new MercadoPagoError(response.status);
  return response.json();
}

export async function createCheckoutPreference(
  config,
  { orderId, items, customer, siteUrl, publicToken },
) {
  const returnUrl = (status) =>
    `${siteUrl}/retorno.html?order_id=${encodeURIComponent(orderId)}` +
    `&token=${encodeURIComponent(publicToken)}&status=${status}`;

  const preference = await request(config, '/checkout/preferences', {
    method: 'POST',
    idempotencyKey: orderId,
    body: {
      items: items.map((item) => ({
        id: item.product_slug,
        title: item.product_name,
        quantity: item.quantity,
        currency_id: item.currency || 'BRL',
        unit_price: item.unit_price_cents / 100,
      })),
      payer: { name: customer.name, email: customer.email },
      external_reference: orderId,
      notification_url: `${siteUrl}/api/mercadopago-webhook`,
      back_urls: {
        success: returnUrl('success'),
        failure: returnUrl('failure'),
        pending: returnUrl('pending'),
      },
      auto_return: 'approved',
      metadata: {
        order_id: orderId,
        guild_id: customer.guild_id || null,
        discord_user_id: customer.discord_user_id || null,
      },
    },
  });

  const isTestToken = config.mercadoPagoAccessToken.startsWith('TEST-');
  const checkoutUrl =
    (isTestToken && preference.sandbox_init_point) || preference.init_point || null;
  return { preferenceId: preference.id || null, checkoutUrl };
}

export async function getPayment(config, paymentId) {
  return request(config, `/v1/payments/${encodeURIComponent(paymentId)}`);
}
