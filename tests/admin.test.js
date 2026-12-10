import assert from 'node:assert/strict';
import test from 'node:test';

import adminHandler from '../api/admin.js';
import {
  isAdminAuthorized,
  toAdminOrders,
  toAdminProduct,
  toProductRow,
  validateProductInput,
} from '../lib/admin.js';
import { getConfig } from '../lib/config.js';

const ENV_KEYS = ['ADMIN_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];

function withEnv(values, fn) {
  return async () => {
    const saved = {};
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key];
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

function mockReqRes({ method = 'GET', headers = {}, query = {}, body } = {}) {
  const req = { method, headers, query, body, url: '/api/admin' };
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

test('isAdminAuthorized compara token sem aceitar vazio/errado', () => {
  assert.equal(isAdminAuthorized('segredo-do-painel', 'segredo-do-painel'), true);
  assert.equal(isAdminAuthorized('segredo-do-paine', 'segredo-do-painel'), false);
  assert.equal(isAdminAuthorized('', 'segredo-do-painel'), false);
  assert.equal(isAdminAuthorized('segredo-do-painel', ''), false);
  assert.equal(isAdminAuthorized(undefined, 'segredo-do-painel'), false);
});

test('getConfig lê ADMIN_TOKEN sem expor valor padrão', () => {
  assert.equal(getConfig({}).isAdminConfigured, false);
  const config = getConfig({ ADMIN_TOKEN: '  token-teste  ' });
  assert.equal(config.isAdminConfigured, true);
  assert.equal(config.adminToken, 'token-teste');
});

test('validateProductInput aceita key com preço e estoque', () => {
  const { value, errors } = validateProductInput({
    slug: 'key-aleatoria-steam',
    name: 'Key Aleatória Steam',
    category: 'keys',
    price_cents: 990,
    billing_period: 'one_time',
    checkout_enabled: true,
    is_active: true,
    stock: 25,
  });
  assert.deepEqual(errors, []);
  assert.equal(value.price_cents, 990);
  assert.equal(value.stock, 25);
  const row = toProductRow(value);
  assert.equal(row.metadata.stock, 25);
  assert.equal(row.stock, undefined);
});

test('validateProductInput: sob consulta desliga checkout e estoque null limpa metadata', () => {
  const { value, errors } = validateProductInput({
    slug: 'produto-consulta',
    name: 'Produto Consulta',
    category: 'outros',
    price_cents: null,
    checkout_enabled: true,
    stock: null,
  });
  assert.deepEqual(errors, []);
  assert.equal(value.checkout_enabled, false);
  assert.equal(value.billing_period, 'quote');
  const row = toProductRow(value, { stock: 3, origem: 'manual' });
  assert.deepEqual(row.metadata, { origem: 'manual' });
});

test('validateProductInput rejeita slug, categoria, preço e estoque inválidos', () => {
  const { value, errors } = validateProductInput({
    slug: 'Slug Com Espaço',
    name: 'X',
    category: 'inexistente',
    price_cents: -5,
    stock: 1.5,
  });
  assert.equal(value, null);
  assert.ok(errors.length >= 4);
});

test('validateProductInput parcial só devolve campos enviados', () => {
  const { value, errors } = validateProductInput({ is_active: false }, { partial: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(value, { is_active: false });
});

test('toAdminProduct expõe estoque fora de metadata', () => {
  const product = toAdminProduct({
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'key-x',
    name: 'Key X',
    category: 'keys',
    price_cents: 500,
    metadata: { stock: 0 },
    is_active: true,
  });
  assert.equal(product.stock, 0);
  assert.equal(product.metadata, undefined);
});

test(
  'GET /api/admin sem ADMIN_TOKEN responde 503 admin_not_configured',
  withEnv({}, async () => {
    const { req, res } = mockReqRes();
    await adminHandler(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.code, 'admin_not_configured');
  }),
);

test(
  'GET /api/admin com token errado responde 401',
  withEnv({ ADMIN_TOKEN: 'token-certo' }, async () => {
    const { req, res } = mockReqRes({ headers: { 'x-admin-token': 'token-errado' } });
    await adminHandler(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.payload.code, 'admin_unauthorized');
  }),
);

test(
  'GET /api/admin com token certo e sem Supabase responde 503',
  withEnv({ ADMIN_TOKEN: 'token-certo' }, async () => {
    const { req, res } = mockReqRes({ headers: { 'x-admin-token': 'token-certo' } });
    await adminHandler(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.code, 'service_not_configured');
  }),
);

test('pedidos do admin não expõem dados pessoais', () => {
  const orders = [{
    id: 'aaaaaa11-2222-3333-4444-555555555555', status: 'pending',
    ticket_type: 'compra', ticket_status: 'open', total_cents: 1290,
    customer_name: 'Nome', customer_email: 'x@exemplo.com',
    discord_user_id: '123', discord_channel_id: '456', created_at: '2026-12-10T00:00:00Z',
  }];
  const items = [{ order_id: orders[0].id, product_name: 'Bot', quantity: 1 }];
  const out = toAdminOrders(orders, items);
  assert.equal(out[0].order_code, 'TS-AAAAAA');
  assert.equal(out[0].items[0].product_name, 'Bot');
  for (const key of ['customer_name', 'customer_email', 'discord_user_id', 'discord_channel_id']) {
    assert.equal(key in out[0], false);
  }
});
