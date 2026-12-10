import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import {
  botTicketPatch, isBotAuthorized, toBotTicket, validateBotTicketUpdate,
} from '../lib/bot-tickets.js';
import { buildTicketSummary, validateTicketInput } from '../lib/ticket.js';
import botTicketsHandler from '../api/bot-tickets.js';

// Carrega o assistente do navegador sem DOM (só a base/respostas).
function loadAssistant() {
  const code = readFileSync(new URL('../assets/assistant.js', import.meta.url), 'utf8');
  const sandbox = { window: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.window.TheusAssistant;
}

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
  return Promise.resolve().then(fn).finally(() => {
    for (const key of Object.keys(vars)) {
      if (saved[key] == null) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

test('assistente: responde preço, compra, keys e pagamento com honestidade', () => {
  const assistant = loadAssistant();
  assert.match(assistant.answerQuestion('Quanto custa o bot?').answer, /R\$ 12,90\/mês/);
  assert.match(assistant.answerQuestion('como compro?').answer, /ticket no Discord/);
  assert.match(assistant.answerQuestion('tem key de jogo?').answer, /em breve/);
  assert.match(assistant.answerQuestion('posso pagar no pix pelo site?').answer, /ainda não foi ativado/);
  assert.match(assistant.answerQuestion('como renovo a licença?').answer, /mensal por servidor/);
});

test('assistente: sem resposta ou pedido de humano oferece ticket de suporte', () => {
  const assistant = loadAssistant();
  const unknown = assistant.answerQuestion('vocês vendem bicicleta roxa?');
  assert.equal(unknown.offerSupport, true);
  assert.match(unknown.answer, /ticket de suporte/);
  const human = assistant.answerQuestion('quero falar com um humano');
  assert.equal(human.offerSupport, true);
  assert.equal(assistant.answerQuestion('preciso de suporte, deu erro').offerSupport, true);
});

test('ticket_type: explícito manda; padrão compra, geral vira suporte', () => {
  const customer = { name: 'Cliente', email: 'c@exemplo.com', discord_contact: '@cliente' };
  const compra = validateTicketInput({ kind: 'product', items: [{ product_id: 'x', quantity: 1 }], customer });
  assert.equal(compra.value.ticket_type, 'compra');
  const suporte = validateTicketInput({ kind: 'general', customer });
  assert.equal(suporte.value.ticket_type, 'suporte');
  const forcado = validateTicketInput({ kind: 'general', ticket_type: 'compra', customer });
  assert.equal(forcado.value.ticket_type, 'compra');
  const invalido = validateTicketInput({ kind: 'general', ticket_type: 'outro', customer });
  assert.equal(invalido.value.ticket_type, 'suporte');
});

test('resumo do ticket mostra o tipo', () => {
  const summary = buildTicketSummary({
    code: 'TS-ABC123', kind: 'general', ticketType: 'suporte', subject: 'Ajuda',
    items: [], totalCents: 0,
    customer: { name: 'Cliente', email: 'c@exemplo.com', discord_contact: '@cliente', note: 'dúvida' },
  });
  assert.match(summary, /Tipo de ticket: Suporte/);
  assert.match(summary, /Código do pedido: TS-ABC123/);
});

test('bot: token em tempo constante, sem vazar', () => {
  assert.equal(isBotAuthorized('segredo-longo', 'segredo-longo'), true);
  assert.equal(isBotAuthorized('errado', 'segredo-longo'), false);
  assert.equal(isBotAuthorized('', 'segredo-longo'), false);
  assert.equal(isBotAuthorized('segredo-longo', ''), false);
});

test('bot: validação da atualização e patch por ação', () => {
  const id = '123e4567-e89b-12d3-a456-426614174000';
  const open = validateBotTicketUpdate({ order_id: id, action: 'open', channel_id: '123456789012345678' });
  assert.equal(open.ok, true);
  assert.equal(botTicketPatch(open.value, new Date('2026-12-10T00:00:00Z')).ticket_status, 'open');
  assert.equal(botTicketPatch(open.value).discord_channel_id, '123456789012345678');
  assert.equal(validateBotTicketUpdate({ order_id: id, action: 'open' }).ok, false);
  assert.equal(validateBotTicketUpdate({ order_id: 'x', action: 'open', channel_id: '123456789012345678' }).ok, false);
  assert.equal(validateBotTicketUpdate({ order_id: id, action: 'apagar' }).ok, false);
  const erro = validateBotTicketUpdate({ order_id: id, action: 'error', error: 'sem permissão' });
  assert.equal(botTicketPatch(erro.value).ticket_status, 'awaiting_bot');
  const fechar = validateBotTicketUpdate({ order_id: id, action: 'close' });
  assert.equal(botTicketPatch(fechar.value).ticket_status, 'closed');
});

test('bot: visão do pedido não vaza hash nem pagamento', () => {
  const ticket = toBotTicket({
    id: '123e4567-e89b-12d3-a456-426614174000',
    customer_name: 'Cliente', customer_email: 'c@exemplo.com',
    discord_user_id: '123456789012345678', discord_username: null,
    guild_id: '987654321098765432', total_cents: 1290, currency: 'BRL',
    ticket_type: 'compra', ticket_subject: null, ticket_note: 'oi',
    ticket_status: 'awaiting_bot', public_token_hash: 'NAO-VAZAR',
    mercadopago_payment_id: 'NAO-VAZAR', created_at: '2026-12-10T00:00:00Z',
  }, [{ product_slug: 'bot', product_name: 'Bot', quantity: 1, unit_price_cents: 1290, subtotal_cents: 1290 }]);
  assert.equal(ticket.order_code, 'TS-123E45');
  assert.equal(JSON.stringify(ticket).includes('NAO-VAZAR'), false);
  assert.equal(ticket.items[0].product_name, 'Bot');
});

test('rota do bot: sem BOT_API_TOKEN responde 503 bot_not_configured', async () => {
  await withEnv({ BOT_API_TOKEN: null }, async () => {
    const res = mockRes();
    await botTicketsHandler({ method: 'GET', headers: {} }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'bot_not_configured');
  });
});

test('rota do bot: token errado responde 401', async () => {
  await withEnv({ BOT_API_TOKEN: 'token-certo-longo' }, async () => {
    const res = mockRes();
    await botTicketsHandler({ method: 'GET', headers: { 'x-bot-token': 'errado' } }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'bot_unauthorized');
  });
});
