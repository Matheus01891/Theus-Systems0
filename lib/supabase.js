// Cliente mínimo do Supabase via REST (PostgREST), somente server-side
// com a service role key (ignora RLS — nunca exponha esta chave).
// Erros são sanitizados: nada de chave/URL interna vaza para o cliente.

export class SupabaseError extends Error {
  constructor(status) {
    super('supabase_request_failed');
    this.name = 'SupabaseError';
    this.status = status;
  }
}

async function request(config, path, { method = 'GET', body, prefer } = {}) {
  const headers = {
    apikey: config.supabaseServiceRoleKey,
    Accept: 'application/json',
  };
  // Chaves novas do Supabase (sb_secret_...) não são JWT: vão só no header
  // apikey. A service_role legada (JWT) também vai como Bearer.
  if (!config.supabaseServiceRoleKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${config.supabaseServiceRoleKey}`;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;

  let response;
  try {
    response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new SupabaseError(0);
  }
  if (!response.ok) throw new SupabaseError(response.status);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const enc = encodeURIComponent;

export async function listActiveProducts(config) {
  return request(
    config,
    'products?select=id,slug,name,description,category,price_cents,currency,billing_period,checkout_enabled,sort_order,metadata' +
      '&is_active=eq.true&order=sort_order.asc,created_at.asc',
  );
}

// Aceita product_id como uuid (id) ou slug (ex.: "bot-ticket").
export async function findProductsByIdsOrSlugs(config, refs, isUuid) {
  const ids = refs.filter(isUuid);
  const slugs = refs.filter((ref) => !isUuid(ref));
  const filters = [];
  if (ids.length) filters.push(`id.in.(${ids.map(enc).join(',')})`);
  if (slugs.length) filters.push(`slug.in.(${slugs.map(enc).join(',')})`);
  const filter =
    filters.length > 1 ? `or=(${filters.join(',')})` : filters[0];
  return request(
    config,
    `products?select=id,slug,name,price_cents,currency,billing_period,checkout_enabled,is_active&${filter}`,
  );
}

export async function insertOrder(config, order) {
  const rows = await request(config, 'orders', {
    method: 'POST',
    body: order,
    prefer: 'return=representation',
  });
  return rows?.[0] ?? null;
}

export async function insertOrderItems(config, items) {
  return request(config, 'order_items', {
    method: 'POST',
    body: items,
    prefer: 'return=representation',
  });
}

export async function deleteOrder(config, orderId) {
  return request(config, `orders?id=eq.${enc(orderId)}`, { method: 'DELETE' });
}

export async function getOrderById(config, orderId) {
  const rows = await request(
    config,
    'orders?select=id,status,payment_status,total_cents,currency,customer_name,' +
      'discord_user_id,guild_id,public_token_hash,mercadopago_payment_id,paid_at,created_at,updated_at,' +
      'ticket_type,ticket_status,ticket_opened_at' +
      `&id=eq.${enc(orderId)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

export async function listOrderItems(config, orderId) {
  return request(
    config,
    'order_items?select=product_slug,product_name,unit_price_cents,quantity,subtotal_cents' +
      `&order_id=eq.${enc(orderId)}&order=created_at.asc`,
  );
}

export async function updateOrder(config, orderId, patch) {
  const rows = await request(config, `orders?id=eq.${enc(orderId)}`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  });
  return rows?.[0] ?? null;
}

export async function getBotLicense(config, guildId) {
  const rows = await request(
    config,
    'bot_licenses?select=id,guild_id,discord_user_id,status,expires_at,last_order_id' +
      `&guild_id=eq.${enc(guildId)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

export async function upsertBotLicense(config, license) {
  const rows = await request(config, 'bot_licenses?on_conflict=guild_id', {
    method: 'POST',
    body: license,
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  return rows?.[0] ?? null;
}

// Idempotência do webhook: tenta registrar o evento; se a chave já existe,
// devolve o registro anterior para o chamador decidir (já processado = ignora;
// ainda não processado = reprocessa, ex.: falha anterior no meio do caminho).
export async function claimWebhookEvent(config, event) {
  const inserted = await request(
    config,
    'webhook_events?on_conflict=provider,event_key',
    {
      method: 'POST',
      body: event,
      prefer: 'resolution=ignore-duplicates,return=representation',
    },
  );
  if (inserted?.length) return { inserted: true, event: inserted[0] };
  const rows = await request(
    config,
    'webhook_events?select=id,event_key,processed_at' +
      `&provider=eq.${enc(event.provider)}&event_key=eq.${enc(event.event_key)}&limit=1`,
  );
  return { inserted: false, event: rows?.[0] ?? null };
}

export async function markWebhookEventProcessed(config, eventId) {
  return request(config, `webhook_events?id=eq.${enc(eventId)}`, {
    method: 'PATCH',
    body: { processed_at: new Date().toISOString() },
  });
}

// ------------------------------------------------------- painel admin
const ADMIN_PRODUCT_FIELDS =
  'id,slug,name,description,category,price_cents,currency,billing_period,' +
  'checkout_enabled,is_active,sort_order,metadata,created_at,updated_at';

export async function listAllProductsAdmin(config) {
  return request(
    config,
    `products?select=${ADMIN_PRODUCT_FIELDS}&order=sort_order.asc,created_at.asc`,
  );
}

export async function getProductByIdAdmin(config, id) {
  const rows = await request(
    config,
    `products?select=${ADMIN_PRODUCT_FIELDS}&id=eq.${enc(id)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

export async function insertProduct(config, row) {
  const rows = await request(config, 'products', {
    method: 'POST',
    body: row,
    prefer: 'return=representation',
  });
  return rows?.[0] ?? null;
}

export async function updateProduct(config, id, patch) {
  const rows = await request(config, `products?id=eq.${enc(id)}`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  });
  return rows?.[0] ?? null;
}

export async function deleteProduct(config, id) {
  return request(config, `products?id=eq.${enc(id)}`, { method: 'DELETE' });
}

// ------------------------------------------- fila de tickets para o bot
const BOT_TICKET_FIELDS =
  'id,status,customer_name,customer_email,discord_user_id,discord_username,' +
  'guild_id,total_cents,currency,ticket_type,ticket_subject,ticket_note,' +
  'ticket_status,discord_channel_id,created_at';

export async function listAwaitingBotTickets(config, limit = 20) {
  return request(
    config,
    `orders?select=${BOT_TICKET_FIELDS}` +
      '&source=eq.ticket&ticket_status=eq.awaiting_bot' +
      `&order=created_at.asc&limit=${Math.min(50, Math.max(1, limit))}`,
  );
}

export async function getBotTicketOrder(config, orderId) {
  const rows = await request(
    config,
    `orders?select=${BOT_TICKET_FIELDS}&id=eq.${enc(orderId)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

// ------------------------------------------------- contas de cliente
const CUSTOMER_FIELDS = 'id,name,email,password_hash,created_at,updated_at';

export async function getCustomerByEmail(config, email) {
  const rows = await request(
    config,
    `customers?select=${CUSTOMER_FIELDS}&email=eq.${enc(email)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

export async function getCustomerById(config, id) {
  const rows = await request(
    config,
    `customers?select=${CUSTOMER_FIELDS}&id=eq.${enc(id)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

export async function insertCustomer(config, row) {
  const rows = await request(config, 'customers', {
    method: 'POST',
    body: row,
    prefer: 'return=representation',
  });
  return rows?.[0] ?? null;
}

export async function insertCustomerSession(config, row) {
  const rows = await request(config, 'customer_sessions', {
    method: 'POST',
    body: row,
    prefer: 'return=representation',
  });
  return rows?.[0] ?? null;
}

export async function getCustomerSessionByTokenHash(config, tokenHash) {
  const rows = await request(
    config,
    'customer_sessions?select=id,customer_id,token_hash,expires_at,created_at' +
      `&token_hash=eq.${enc(tokenHash)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

export async function deleteCustomerSessionByTokenHash(config, tokenHash) {
  return request(
    config,
    `customer_sessions?token_hash=eq.${enc(tokenHash)}`,
    { method: 'DELETE' },
  );
}

// Acompanhamento por código+e-mail: busca só os pedidos daquele e-mail
// (mais recentes primeiro); o código é conferido no servidor.
export async function listOrdersByEmail(config, email, limit = 50) {
  return request(
    config,
    'orders?select=id,status,payment_status,total_cents,currency,created_at,updated_at,' +
      'ticket_type,ticket_status,ticket_opened_at' +
      `&customer_email=eq.${enc(email)}&order=created_at.desc&limit=${Math.min(50, Math.max(1, limit))}`,
  );
}

// Histórico da conta: só pedidos vinculados ao customer_id da sessão.
export async function listOrdersByCustomer(config, customerId, limit = 30) {
  return request(
    config,
    'orders?select=id,status,payment_status,total_cents,currency,created_at,updated_at,' +
      'ticket_type,ticket_status,ticket_opened_at,guild_id' +
      `&customer_id=eq.${enc(customerId)}&order=created_at.desc&limit=${Math.min(50, Math.max(1, limit))}`,
  );
}

export async function listOrderItemsForOrders(config, orderIds) {
  const ids = (orderIds || []).filter(Boolean);
  if (!ids.length) return [];
  return request(
    config,
    'order_items?select=order_id,product_name,unit_price_cents,quantity,subtotal_cents' +
      `&order_id=in.(${ids.map(enc).join(',')})&order=created_at.asc`,
  );
}

// Licenças ligadas aos pedidos da conta (guild ou último pedido).
export async function listBotLicensesForAccount(config, guildIds, orderIds) {
  const guilds = [...new Set((guildIds || []).filter(Boolean))];
  const orders = [...new Set((orderIds || []).filter(Boolean))];
  if (!guilds.length && !orders.length) return [];
  const filters = [];
  if (guilds.length) filters.push(`guild_id.in.(${guilds.map(enc).join(',')})`);
  if (orders.length) filters.push(`last_order_id.in.(${orders.map(enc).join(',')})`);
  const filter = filters.length > 1 ? `or=(${filters.join(',')})` : filters[0];
  return request(
    config,
    'bot_licenses?select=guild_id,status,expires_at,last_order_id' +
      `&${filter}&order=expires_at.desc&limit=50`,
  );
}

// Pedidos recentes para o painel admin (sem dados pessoais no retorno).
export async function listRecentOrdersAdmin(config, limit = 30) {
  return request(
    config,
    'orders?select=id,status,payment_status,total_cents,currency,created_at,' +
      'ticket_type,ticket_status' +
      `&order=created_at.desc&limit=${Math.min(50, Math.max(1, limit))}`,
  );
}
