import { orderCode } from './ticket.js';
// Lógica pura do painel admin: autenticação por token e validação de
// produto. Sem acesso a rede aqui — quem fala com o Supabase é
// lib/supabase.js, chamado por api/admin.js.
import { createHash, timingSafeEqual } from 'node:crypto';

function digest(value) {
  return createHash('sha256').update(String(value ?? ''), 'utf8').digest();
}

// Comparação em tempo constante (hashes de tamanho fixo, sem vazar
// tamanho nem prefixo do token esperado).
export function isAdminAuthorized(providedToken, expectedToken) {
  if (!expectedToken || !providedToken) return false;
  return timingSafeEqual(digest(providedToken), digest(expectedToken));
}

export const PRODUCT_CATEGORIES = ['bots', 'fivem', 'seguranca', 'keys', 'outros'];
export const BILLING_PERIODS = ['one_time', 'monthly', 'quote'];

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Valida/normaliza a entrada do painel. Com partial=true (edição), só os
// campos presentes são validados e devolvidos. Estoque vai em
// metadata.stock (null = sem controle de estoque), sem migração nova.
export function validateProductInput(body, { partial = false } = {}) {
  const errors = [];
  const value = {};
  if (!isPlainObject(body)) {
    return { value: null, errors: ['Corpo inválido: envie um objeto JSON.'] };
  }
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (!partial || has('slug')) {
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!SLUG_RE.test(slug) || slug.length > 80) {
      errors.push('slug: use letras minúsculas, números e hífens (ex.: key-aleatoria-steam).');
    } else {
      value.slug = slug;
    }
  }

  if (!partial || has('name')) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 120) {
      errors.push('name: informe o nome do produto (2 a 120 caracteres).');
    } else {
      value.name = name;
    }
  }

  if (has('description')) {
    if (typeof body.description !== 'string' || body.description.length > 2000) {
      errors.push('description: texto de até 2000 caracteres.');
    } else {
      value.description = body.description.trim();
    }
  } else if (!partial) {
    value.description = '';
  }

  if (!partial || has('category')) {
    const category = typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';
    if (!PRODUCT_CATEGORIES.includes(category)) {
      errors.push(`category: use uma de ${PRODUCT_CATEGORIES.join(', ')}.`);
    } else {
      value.category = category;
    }
  }

  if (has('price_cents')) {
    if (body.price_cents === null) {
      value.price_cents = null; // sob consulta
    } else if (Number.isInteger(body.price_cents) && body.price_cents >= 0 && body.price_cents <= 100_000_000) {
      value.price_cents = body.price_cents;
    } else {
      errors.push('price_cents: inteiro em centavos (>= 0) ou null para sob consulta.');
    }
  } else if (!partial) {
    value.price_cents = null;
  }

  if (has('billing_period')) {
    if (!BILLING_PERIODS.includes(body.billing_period)) {
      errors.push(`billing_period: use uma de ${BILLING_PERIODS.join(', ')}.`);
    } else {
      value.billing_period = body.billing_period;
    }
  } else if (!partial) {
    value.billing_period = value.price_cents == null ? 'quote' : 'one_time';
  }

  for (const flag of ['checkout_enabled', 'is_active']) {
    if (has(flag)) {
      if (typeof body[flag] !== 'boolean') errors.push(`${flag}: true ou false.`);
      else value[flag] = body[flag];
    } else if (!partial) {
      value[flag] = flag === 'is_active';
    }
  }
  // Sem preço não há checkout online, mesmo se o painel pedir.
  if (value.price_cents === null) value.checkout_enabled = false;

  if (has('sort_order')) {
    if (!Number.isInteger(body.sort_order) || Math.abs(body.sort_order) > 100_000) {
      errors.push('sort_order: número inteiro.');
    } else {
      value.sort_order = body.sort_order;
    }
  } else if (!partial) {
    value.sort_order = 0;
  }

  if (has('stock')) {
    if (body.stock === null) {
      value.stock = null; // sem controle de estoque
    } else if (Number.isInteger(body.stock) && body.stock >= 0 && body.stock <= 1_000_000) {
      value.stock = body.stock;
    } else {
      errors.push('stock: inteiro >= 0 ou null para não controlar estoque.');
    }
  }

  return errors.length ? { value: null, errors } : { value, errors };
}

// Monta a linha gravável em products: separa stock para metadata,
// preservando as demais chaves de metadata já existentes.
export function toProductRow(value, existingMetadata = {}) {
  const { stock, ...rest } = value;
  const row = { ...rest, currency: 'BRL' };
  if (Object.prototype.hasOwnProperty.call(value, 'stock')) {
    const metadata = isPlainObject(existingMetadata) ? { ...existingMetadata } : {};
    if (stock === null) delete metadata.stock;
    else metadata.stock = stock;
    row.metadata = metadata;
  }
  return row;
}

// Visão do produto para o painel (estoque fora de metadata).
export function toAdminProduct(row) {
  if (!row) return null;
  const metadata = isPlainObject(row.metadata) ? row.metadata : {};
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    category: row.category ?? '',
    price_cents: row.price_cents ?? null,
    currency: row.currency ?? 'BRL',
    billing_period: row.billing_period ?? 'one_time',
    checkout_enabled: Boolean(row.checkout_enabled),
    is_active: Boolean(row.is_active),
    sort_order: row.sort_order ?? 0,
    stock: typeof metadata.stock === 'number' ? metadata.stock : null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// Pedido recente para o painel: sem nome, e-mail, Discord ou canal.
export function toAdminOrder(order, items = []) {
  if (!order) return null;
  return {
    order_code: orderCode(order.id),
    ticket_type: order.ticket_type ?? null,
    status: order.status ?? null,
    payment_status: order.payment_status ?? null,
    ticket_status: order.ticket_status ?? null,
    total_cents: order.total_cents ?? null,
    currency: order.currency ?? 'BRL',
    created_at: order.created_at ?? null,
    items: (items || []).map((item) => ({
      product_name: item.product_name,
      quantity: item.quantity,
    })),
  };
}

export function toAdminOrders(orders, items = []) {
  const byOrder = new Map();
  for (const item of items || []) {
    if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, []);
    byOrder.get(item.order_id).push(item);
  }
  return (orders || []).map((order) => toAdminOrder(order, byOrder.get(order.id) || []));
}
