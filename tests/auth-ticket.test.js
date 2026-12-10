import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hashPassword, hashSessionToken, parseSessionCookie, serializeClearSessionCookie,
  serializeSessionCookie, sessionExpiry, validateLoginInput, validateRegisterInput,
  verifyPassword,
} from '../lib/auth.js';
import {
  buildTicketSummary, orderCode, ticketNeedsGuild, validateTicketInput,
} from '../lib/ticket.js';
import authHandler from '../api/auth.js';
import ticketHandler from '../api/ticket-order.js';

function mockRes() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; },
  };
}

function withEnv(vars, fn) {
  const saved = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] == null) delete process.env[key];
    else process.env[key] = vars[key];
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of Object.keys(vars)) {
        if (saved[key] == null) delete process.env[key];
        else process.env[key] = saved[key];
      }
    });
}

test('senha: hash scrypt com salt confere e rejeita senha errada', () => {
  const hash = hashPassword('senha-de-teste-123');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(hash.includes('senha-de-teste-123'), false);
  assert.notEqual(hashPassword('senha-de-teste-123'), hash); // salt diferente
  assert.equal(verifyPassword('senha-de-teste-123', hash), true);
  assert.equal(verifyPassword('senha-errada', hash), false);
  assert.equal(verifyPassword('senha-de-teste-123', 'lixo'), false);
  assert.equal(verifyPassword('senha-de-teste-123', ''), false);
});

test('validateRegisterInput: nome, e-mail e senha mínima de 8', () => {
  const ok = validateRegisterInput({
    name: '  Cliente Teste ', email: 'CLIENTE@Exemplo.com', password: '12345678',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.name, 'Cliente Teste');
  assert.equal(ok.value.email, 'cliente@exemplo.com');
  assert.equal(validateRegisterInput({ name: 'C', email: 'a@b.com', password: '12345678' }).ok, false);
  assert.equal(validateRegisterInput({ name: 'Cliente', email: 'invalido', password: '12345678' }).ok, false);
  assert.equal(validateRegisterInput({ name: 'Cliente', email: 'a@b.com', password: 'curta' }).ok, false);
  assert.equal(validateRegisterInput(null).ok, false);
});

test('validateLoginInput: só e-mail e senha, erro genérico', () => {
  assert.equal(validateLoginInput({ email: 'a@b.com', password: 'x' }).ok, true);
  const bad = validateLoginInput({ email: 'invalido', password: '' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'E-mail ou senha incorretos.');
});

test('sessão: cookie HttpOnly/Secure/SameSite e token só hasheado', () => {
  const expires = sessionExpiry(new Date('2026-12-10T00:00:00Z'));
  assert.equal(expires.toISOString(), '2027-01-09T00:00:00.000Z');
  const cookie = serializeSessionCookie('token-abc', new Date(Date.now() + 60000));
  assert.match(cookie, /^ts_session=token-abc; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=/);
  assert.match(serializeClearSessionCookie(), /Max-Age=0/);
  assert.equal(
    parseSessionCookie({ headers: { cookie: 'outro=1; ts_session=token-abc; x=2' } }),
    'token-abc',
  );
  assert.equal(parseSessionCookie({ headers: {} }), '');
  assert.notEqual(hashSessionToken('token-abc'), 'token-abc');
  assert.equal(hashSessionToken('token-abc').length, 64);
});

test('validateTicketInput: dados do cliente e itens', () => {
  const ok = validateTicketInput({
    kind: 'product',
    items: [{ product_id: 'bot-ticket-theus-systems', quantity: 1 }],
    customer: {
      name: 'Cliente', email: 'CLIENTE@Exemplo.com',
      discord_contact: '@cliente', guild_id: '123456789012345678', note: 'oi',
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.customer.email, 'cliente@exemplo.com');
  assert.equal(ok.value.customer.discord_user_id, null); // @usuário, não ID

  const byId = validateTicketInput({
    kind: 'general',
    customer: { name: 'Cliente', email: 'a@b.com', discord_contact: '123456789012345678' },
  });
  assert.equal(byId.ok, true);
  assert.equal(byId.value.customer.discord_user_id, '123456789012345678');

  const base = {
    kind: 'product',
    items: [{ product_id: 'bot-ticket-theus-systems', quantity: 1 }],
    customer: { name: 'Cliente', email: 'a@b.com', discord_contact: '@cliente' },
  };
  assert.equal(validateTicketInput({ ...base, items: [] }).ok, false);
  assert.equal(validateTicketInput({ ...base, customer: { ...base.customer, name: '' } }).ok, false);
  assert.equal(validateTicketInput({ ...base, customer: { ...base.customer, email: 'x' } }).ok, false);
  assert.equal(validateTicketInput({ ...base, customer: { ...base.customer, discord_contact: '' } }).ok, false);
  assert.equal(validateTicketInput({ ...base, customer: { ...base.customer, guild_id: '123' } }).ok, false);
  assert.equal(validateTicketInput(null).ok, false);
});

test('ticketNeedsGuild e orderCode', () => {
  assert.equal(ticketNeedsGuild([{ product_slug: 'bot-ticket-theus-systems' }]), true);
  assert.equal(ticketNeedsGuild([{ product_slug: 'sistema-logs-seguranca' }]), false);
  assert.equal(orderCode('1a2b3c4d-0000-4000-8000-000000000000'), 'TS-1A2B3C');
});

test('buildTicketSummary inclui código, itens, total e dados', () => {
  const summary = buildTicketSummary({
    code: 'TS-ABC123',
    kind: 'cart',
    subject: '',
    items: [
      { product_name: 'Bot de Tickets', quantity: 1, unit_price_cents: 1290, billing_period: 'monthly' },
      { product_name: 'Sistema de Logs', quantity: 1, unit_price_cents: null, billing_period: 'quote' },
    ],
    totalCents: 1290,
    customer: {
      name: 'Cliente', email: 'a@b.com', discord_contact: '@cliente',
      guild_id: '123456789012345678', note: '',
    },
  });
  assert.match(summary, /Código do pedido: TS-ABC123/);
  assert.match(summary, /Bot de Tickets x1/);
  assert.match(summary, /sob consulta/);
  assert.match(summary, /Nome: Cliente/);
  assert.match(summary, /Discord: @cliente/);
});

test('GET /api/auth?action=me sem login retorna não logado (200)', async () => {
  await withEnv({ SUPABASE_URL: null, SUPABASE_SERVICE_ROLE_KEY: null }, async () => {
    const res = mockRes();
    await authHandler({ method: 'GET', url: '/api/auth?action=me', headers: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { authenticated: false, user: null });
  });
});

test('POST /api/auth register/login sem banco avisa contas não ativadas', async () => {
  await withEnv({ SUPABASE_URL: null, SUPABASE_SERVICE_ROLE_KEY: null }, async () => {
    const res = mockRes();
    await authHandler({
      method: 'POST', url: '/api/auth?action=register', headers: { host: 'loja.test' },
      body: { name: 'Cliente', email: 'a@b.com', password: '12345678' },
    }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'accounts_not_ready');
  });
});

test('POST /api/auth de outra origem é barrado (CSRF)', async () => {
  const res = mockRes();
  await authHandler({
    method: 'POST', url: '/api/auth?action=login',
    headers: { host: 'loja.test', origin: 'https://outro.site' },
    body: { email: 'a@b.com', password: '12345678' },
  }, res);
  assert.equal(res.statusCode, 403);
});

test('POST /api/ticket-order sem banco não finge registro (503)', async () => {
  await withEnv({ SUPABASE_URL: null, SUPABASE_SERVICE_ROLE_KEY: null }, async () => {
    const res = mockRes();
    await ticketHandler({
      method: 'POST', url: '/api/ticket-order', headers: { host: 'loja.test' },
      body: {
        kind: 'general',
        customer: { name: 'Cliente', email: 'a@b.com', discord_contact: '@cliente' },
      },
    }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'ticket_not_configured');
  });
});

test('POST /api/ticket-order valida dados antes de registrar', async () => {
  await withEnv(
    { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_teste' },
    async () => {
      const res = mockRes();
      await ticketHandler({
        method: 'POST', url: '/api/ticket-order', headers: { host: 'loja.test' },
        body: { kind: 'product', items: [], customer: { name: '', email: 'x', discord_contact: '' } },
      }, res);
      assert.equal(res.statusCode, 400);
      assert.equal(res.body.code, 'invalid_input');
    },
  );
});
