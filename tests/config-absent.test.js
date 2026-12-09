import assert from 'node:assert/strict';
import test from 'node:test';

import checkoutHandler from '../api/checkout.js';
import orderStatusHandler from '../api/order-status.js';
import productsHandler from '../api/products.js';
import webhookHandler from '../api/mercadopago-webhook.js';
import { getConfig } from '../lib/config.js';

const ENV_KEYS = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'MERCADOPAGO_ACCESS_TOKEN',
  'MERCADOPAGO_WEBHOOK_SECRET',
  'SITE_URL',
  'CORS_ALLOWED_ORIGIN',
];

function withoutConfig(fn) {
  return async () => {
    const saved = {};
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    try {
      await fn();
    } finally {
      for (const key of ENV_KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  };
}

function mockReqRes({ method = 'GET', body, query = {}, headers = {} } = {}) {
  const req = { method, body, query, headers, url: '/' };
  const res = {
    statusCode: null,
    headers: {},
    payload: null,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return { req, res };
}

test(
  'getConfig sem env: pagamentos não configurados',
  withoutConfig(() => {
    const config = getConfig({});
    assert.equal(config.isSupabaseConfigured, false);
    assert.equal(config.isMercadoPagoConfigured, false);
    assert.equal(config.isPaymentsConfigured, false);
  }),
);

test(
  'GET /api/products sem Supabase usa o catálogo de reserva',
  withoutConfig(async () => {
    const { req, res } = mockReqRes();
    await productsHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.products.length, 3);
    const bot = res.payload.products.find((p) => p.slug === 'bot-ticket-theus-systems');
    assert.equal(bot.price_cents, 1290);
    assert.equal(bot.checkout_enabled, true);
    const quote = res.payload.products.filter((p) => p.slug !== 'bot-ticket-theus-systems');
    assert.ok(quote.every((p) => p.price_cents === null && p.checkout_enabled === false));
  }),
);

test(
  'POST /api/checkout sem config responde 503 payments_not_configured',
  withoutConfig(async () => {
    const { req, res } = mockReqRes({
      method: 'POST',
      body: {
        items: [{ product_id: 'bot-ticket-theus-systems', quantity: 1 }],
        customer: {
          name: 'Cliente Teste',
          email: 'cliente@exemplo.com',
          guild_id: '987654321098765432',
        },
      },
    });
    await checkoutHandler(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.code, 'payments_not_configured');
    assert.ok(res.payload.error);
  }),
);

test(
  'POST /api/mercadopago-webhook sem config responde 503 (MP tenta de novo)',
  withoutConfig(async () => {
    const { req, res } = mockReqRes({
      method: 'POST',
      body: { type: 'payment', data: { id: '123' } },
    });
    await webhookHandler(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.code, 'payments_not_configured');
  }),
);

test(
  'GET /api/order-status sem parâmetros responde 400; sem config, 503',
  withoutConfig(async () => {
    const bad = mockReqRes({ query: {} });
    await orderStatusHandler(bad.req, bad.res);
    assert.equal(bad.res.statusCode, 400);

    const noConfig = mockReqRes({
      query: {
        order_id: '11111111-1111-4111-8111-111111111111',
        token: 'token-qualquer',
      },
    });
    await orderStatusHandler(noConfig.req, noConfig.res);
    assert.equal(noConfig.res.statusCode, 503);
    assert.equal(noConfig.res.payload.code, 'service_not_configured');
  }),
);

test('método errado responde 405 e OPTIONS responde 204', async () => {
  const wrong = mockReqRes({ method: 'DELETE' });
  await productsHandler(wrong.req, wrong.res);
  assert.equal(wrong.res.statusCode, 405);

  const options = mockReqRes({ method: 'OPTIONS' });
  await checkoutHandler(options.req, options.res);
  assert.equal(options.res.statusCode, 204);
});
