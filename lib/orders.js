// Regras puras de pedido/licença/assinatura — sem rede, testáveis isoladas.
import crypto from 'node:crypto';

export const BOT_TICKET_SLUG = 'bot-ticket-theus-systems';
export const LICENSE_DAYS_PER_UNIT = 30;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISCORD_ID_RE = /^\d{5,25}$/;

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

// Total em centavos (inteiro), a partir de preços vindos do banco.
export function calculateTotalCents(items) {
  return items.reduce((sum, item) => {
    const price = item.unit_price_cents;
    const qty = item.quantity;
    if (!Number.isInteger(price) || price < 0) {
      throw new Error('invalid_unit_price');
    }
    if (!Number.isInteger(qty) || qty < 1) {
      throw new Error('invalid_quantity');
    }
    return sum + price * qty;
  }, 0);
}

// Status do pagamento no Mercado Pago -> status interno do pedido.
export function mapMercadoPagoStatus(mpStatus) {
  switch (String(mpStatus || '').toLowerCase()) {
    case 'approved':
      return 'approved';
    case 'pending':
      return 'pending';
    case 'in_process':
    case 'in_mediation':
    case 'authorized':
      return 'in_process';
    case 'rejected':
      return 'rejected';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'refunded':
      return 'refunded';
    case 'charged_back':
      return 'charged_back';
    default:
      return 'pending';
  }
}

// Renovação: soma os dias ao vencimento se ele ainda está no futuro;
// se já venceu (ou não existe), conta a partir de agora.
export function computeLicenseExpiry(currentExpiresAt, now = new Date(), quantity = 1) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const current = currentExpiresAt ? new Date(currentExpiresAt) : null;
  const base =
    current && !Number.isNaN(current.getTime()) && current > nowDate
      ? current
      : nowDate;
  const days = LICENSE_DAYS_PER_UNIT * Math.max(1, Math.trunc(quantity) || 1);
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

// Token público de consulta: só o hash vai para o banco.
export function generatePublicToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashPublicToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function publicTokenMatches(token, storedHash) {
  if (!token || !storedHash) return false;
  const candidate = Buffer.from(hashPublicToken(token), 'utf8');
  const stored = Buffer.from(String(storedHash), 'utf8');
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
}

// --- Assinatura do webhook do Mercado Pago ---
// Header x-signature: "ts=<timestamp>,v1=<hmac hex>"
// Manifest assinado: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
// (data.id alfanumérico entra em minúsculas, conforme a documentação do MP.)

export function parseSignatureHeader(header) {
  const parts = {};
  for (const piece of String(header || '').split(',')) {
    const idx = piece.indexOf('=');
    if (idx > 0) {
      parts[piece.slice(0, idx).trim()] = piece.slice(idx + 1).trim();
    }
  }
  return { ts: parts.ts || '', v1: parts.v1 || '' };
}

export function buildSignatureManifest({ dataId, requestId, ts }) {
  let id = String(dataId ?? '');
  if (/^[a-zA-Z0-9]+$/.test(id)) id = id.toLowerCase();
  return `id:${id};request-id:${requestId ?? ''};ts:${ts ?? ''};`;
}

export function verifyWebhookSignature({ signatureHeader, requestId, dataId, secret }) {
  if (!secret) return false;
  const { ts, v1 } = parseSignatureHeader(signatureHeader);
  if (!ts || !v1 || !requestId || dataId == null || dataId === '') return false;
  const manifest = buildSignatureManifest({ dataId, requestId, ts });
  const expected = crypto
    .createHmac('sha256', secret)
    .update(manifest)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(v1.toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- Validação da entrada do checkout ---
// Retorna { ok: true, value } ou { ok: false, error } (mensagem segura p/ cliente).
export function validateCheckoutInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corpo da requisição inválido.' };
  }

  const { items, customer } = body;
  if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
    return { ok: false, error: 'Informe ao menos um item.' };
  }

  const normalizedItems = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Item inválido.' };
    }
    const productId = typeof item.product_id === 'string' ? item.product_id.trim() : '';
    const quantity = item.quantity;
    if (!productId || productId.length > 100) {
      return { ok: false, error: 'Item sem produto válido.' };
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 12) {
      return { ok: false, error: 'Quantidade inválida (1 a 12).' };
    }
    normalizedItems.push({ product_id: productId, quantity });
  }
  // Sem duplicar o mesmo produto em linhas separadas.
  const seen = new Set();
  for (const item of normalizedItems) {
    if (seen.has(item.product_id)) {
      return { ok: false, error: 'Produto repetido no pedido.' };
    }
    seen.add(item.product_id);
  }

  if (!customer || typeof customer !== 'object' || Array.isArray(customer)) {
    return { ok: false, error: 'Informe os dados do cliente.' };
  }
  const name = typeof customer.name === 'string' ? customer.name.trim() : '';
  const email =
    typeof customer.email === 'string' ? customer.email.trim().toLowerCase() : '';
  const discordUserId =
    customer.discord_user_id == null || customer.discord_user_id === ''
      ? null
      : String(customer.discord_user_id).trim();
  const guildId =
    customer.guild_id == null || customer.guild_id === ''
      ? null
      : String(customer.guild_id).trim();

  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: 'Informe um nome válido.' };
  }
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Informe um e-mail válido.' };
  }
  if (discordUserId !== null && !DISCORD_ID_RE.test(discordUserId)) {
    return { ok: false, error: 'ID de usuário do Discord inválido.' };
  }
  if (guildId !== null && !DISCORD_ID_RE.test(guildId)) {
    return { ok: false, error: 'ID do servidor (guild) do Discord inválido.' };
  }

  return {
    ok: true,
    value: {
      items: normalizedItems,
      customer: {
        name,
        email,
        discord_user_id: discordUserId,
        guild_id: guildId,
      },
    },
  };
}
