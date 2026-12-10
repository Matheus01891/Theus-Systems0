import assert from 'node:assert/strict';
import test from 'node:test';

import orderStatusHandler from '../api/order-status.js';
import {
  findOrderByCode,
  normalizeOrderCode,
  publicOrderTracking,
  validateTrackingInput,
} from '../lib/ticket.js';

test('normalizeOrderCode aceita com/sem prefixo e rejeita formato errado', () => {
  assert.equal(normalizeOrderCode('TS-ABC123'), 'TS-ABC123');
  assert.equal(normalizeOrderCode(' ts-abc123 '), 'TS-ABC123');
  assert.equal(normalizeOrderCode('abc123'), 'TS-ABC123');
  assert.equal(normalizeOrderCode('TS-XYZ123'), '');
  assert.equal(normalizeOrderCode('TS-ABC12'), '');
  assert.equal(normalizeOrderCode(''), '');
  assert.equal(normalizeOrderCode(null), '');
});

test('validateTrackingInput exige código válido e e-mail', () => {
  assert.deepEqual(
    validateTrackingInput({ code: 'abc123', email: ' Cliente@Exemplo.com ' }).value,
    { code: 'TS-ABC123', email: 'cliente@exemplo.com' },
  );
  assert.equal(validateTrackingInput({ code: 'TS-ABC123' }).ok, false);
  assert.equal(validateTrackingInput({ code: 'nope', email: 'a@b.com' }).ok, false);
  assert.equal(validateTrackingInput(null).ok, false);
});

test('findOrderByCode acha só o pedido do código entre os do e-mail', () => {
  const orders = [
    { id: '11111111-1111-4111-8111-111111111111' },
    { id: 'abc12345-0000-4000-8000-000000000000' },
  ];
  assert.equal(findOrderByCode(orders, 'TS-ABC123').id, orders[1].id);
  assert.equal(findOrderByCode(orders, 'TS-999999'), null);
  assert.equal(findOrderByCode([], 'TS-ABC123'), null);
});

test('publicOrderTracking não expõe dados pessoais nem canal', () => {
  const payload = publicOrderTracking(
    {
      id: 'abc12345-0000-4000-8000-000000000000',
      status: 'pending',
      payment_status: 'pending',
      ticket_type: 'compra',
      ticket_status: 'open',
      ticket_opened_at: '2026-12-10T06:00:00Z',
      total_cents: 1290,
      currency: 'BRL',
      created_at: '2026-12-10T05:00:00Z',
      updated_at: '2026-12-10T06:00:00Z',
      customer_name: 'Cliente',
      customer_email: 'cliente@exemplo.com',
      discord_user_id: '123456789012345678',
      discord_channel_id: '987654321098765432',
    },
    [{ product_name: 'Bot de Tickets', quantity: 1, unit_price_cents: 1290 }],
  );
  assert.equal(payload.order_code, 'TS-ABC123');
  assert.equal(payload.ticket_status, 'open');
  assert.deepEqual(payload.items, [{ product_name: 'Bot de Tickets', quantity: 1 }]);
  const serialized = JSON.stringify(payload);
  assert.ok(!serialized.includes('cliente@exemplo.com'));
  assert.ok(!serialized.includes('123456789012345678'));
  assert.ok(!serialized.includes('987654321098765432'));
});

function mockReqRes({ method = 'POST', body, headers = {} } = {}) {
  const req = { method, body, query: {}, headers, url: '/api/order-status' };
  const res = {
    statusCode: null,
    headers: {},
    payload: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end() { return this; },
  };
  return { req, res };
}

test('POST /api/order-status com código inválido responde 400', async () => {
  const { req, res } = mockReqRes({ body: { code: 'x', email: 'a@b.com' } });
  await orderStatusHandler(req, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.payload.code, 'invalid_input');
});

test('POST /api/order-status sem Supabase configurado responde 503', async () => {
  const saved = {};
  for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  try {
    const { req, res } = mockReqRes({ body: { code: 'TS-ABC123', email: 'a@b.com' } });
    await orderStatusHandler(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.code, 'service_not_configured');
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

import { publicAccountHistory, publicAccountLicenses } from '../lib/ticket.js';
test('histórico da conta agrupa itens por pedido sem dados pessoais', () => {
  const orders = [
    { id: 'aaaaaa11-2222-3333-4444-555555555555', status: 'pending', ticket_type: 'compra', ticket_status: 'open', total_cents: 1290, customer_email: 'x@exemplo.com', discord_user_id: '123' },
    { id: 'bbbbbb11-2222-3333-4444-555555555555', status: 'pending', ticket_type: 'suporte', ticket_status: 'closed', total_cents: 0 },
  ];
  const items = [{ order_id: orders[0].id, product_name: 'Bot', quantity: 1, unit_price_cents: 1290, subtotal_cents: 1290 }];
  const history = publicAccountHistory(orders, items);
  assert.equal(history.length, 2);
  assert.equal(history[0].items[0].product_name, 'Bot');
  assert.deepEqual(history[1].items, []);
  assert.equal('customer_email' in history[0], false);
  assert.equal('discord_user_id' in history[0], false);
});

test('licenças da conta só incluem as ligadas aos pedidos dela', () => {
  const orders = [{ id: 'order-1', guild_id: '111' }];
  const licenses = [
    { guild_id: '111', status: 'active', expires_at: '2999-01-01T00:00:00Z', last_order_id: null, discord_user_id: '9' },
    { guild_id: '222', status: 'active', expires_at: '2999-01-01T00:00:00Z', last_order_id: 'order-1' },
    { guild_id: '333', status: 'active', expires_at: '2999-01-01T00:00:00Z', last_order_id: 'outro' },
    { guild_id: '111', status: 'active', expires_at: '2000-01-01T00:00:00Z', last_order_id: null },
  ];
  const out = publicAccountLicenses(licenses, orders, Date.parse('2026-12-10T00:00:00Z'));
  assert.equal(out.length, 3);
  assert.equal(out[2].status, 'expired');
  assert.equal('discord_user_id' in out[0], false);
  assert.equal('last_order_id' in out[0], false);
});
