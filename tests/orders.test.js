import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import {
  buildSignatureManifest,
  calculateTotalCents,
  computeLicenseExpiry,
  hashPublicToken,
  mapMercadoPagoStatus,
  publicTokenMatches,
  validateCheckoutInput,
  verifyWebhookSignature,
} from '../lib/orders.js';

test('calculateTotalCents soma em centavos inteiros', () => {
  assert.equal(
    calculateTotalCents([
      { unit_price_cents: 1290, quantity: 2 },
      { unit_price_cents: 500, quantity: 1 },
    ]),
    3080,
  );
  assert.equal(calculateTotalCents([]), 0);
  assert.throws(() => calculateTotalCents([{ unit_price_cents: 12.9, quantity: 1 }]));
  assert.throws(() => calculateTotalCents([{ unit_price_cents: 1290, quantity: 0 }]));
});

test('mapMercadoPagoStatus traduz os status do Mercado Pago', () => {
  assert.equal(mapMercadoPagoStatus('approved'), 'approved');
  assert.equal(mapMercadoPagoStatus('pending'), 'pending');
  assert.equal(mapMercadoPagoStatus('in_process'), 'in_process');
  assert.equal(mapMercadoPagoStatus('in_mediation'), 'in_process');
  assert.equal(mapMercadoPagoStatus('rejected'), 'rejected');
  assert.equal(mapMercadoPagoStatus('cancelled'), 'cancelled');
  assert.equal(mapMercadoPagoStatus('refunded'), 'refunded');
  assert.equal(mapMercadoPagoStatus('charged_back'), 'charged_back');
  assert.equal(mapMercadoPagoStatus('desconhecido'), 'pending');
  assert.equal(mapMercadoPagoStatus(undefined), 'pending');
});

test('computeLicenseExpiry soma 30 dias ao vencimento futuro', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');
  const future = new Date('2026-12-20T12:00:00.000Z');
  assert.equal(
    computeLicenseExpiry(future, now).toISOString(),
    '2027-01-19T12:00:00.000Z',
  );
});

test('computeLicenseExpiry conta de agora se venceu ou não existe', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');
  const past = new Date('2026-11-01T12:00:00.000Z');
  assert.equal(computeLicenseExpiry(past, now).toISOString(), '2027-01-08T12:00:00.000Z');
  assert.equal(computeLicenseExpiry(null, now).toISOString(), '2027-01-08T12:00:00.000Z');
  // Quantidade 2 = 60 dias.
  assert.equal(computeLicenseExpiry(null, now, 2).toISOString(), '2027-02-07T12:00:00.000Z');
});

test('token público: só o hash confere', () => {
  const hash = hashPublicToken('token-secreto-de-teste');
  assert.notEqual(hash, 'token-secreto-de-teste');
  assert.equal(publicTokenMatches('token-secreto-de-teste', hash), true);
  assert.equal(publicTokenMatches('outro-token', hash), false);
  assert.equal(publicTokenMatches('', hash), false);
});

test('verifyWebhookSignature valida o HMAC do manifest do Mercado Pago', () => {
  const secret = 'segredo-de-teste';
  const ts = '1730000000';
  const requestId = 'req-123';
  const dataId = '123456789';
  const manifest = buildSignatureManifest({ dataId, requestId, ts });
  assert.equal(manifest, `id:${dataId};request-id:${requestId};ts:${ts};`);
  const v1 = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

  assert.equal(
    verifyWebhookSignature({
      signatureHeader: `ts=${ts},v1=${v1}`,
      requestId,
      dataId,
      secret,
    }),
    true,
  );
  // Assinatura errada, segredo errado e header incompleto falham.
  assert.equal(
    verifyWebhookSignature({
      signatureHeader: `ts=${ts},v1=${'0'.repeat(64)}`,
      requestId,
      dataId,
      secret,
    }),
    false,
  );
  assert.equal(
    verifyWebhookSignature({
      signatureHeader: `ts=${ts},v1=${v1}`,
      requestId,
      dataId,
      secret: 'outro-segredo',
    }),
    false,
  );
  assert.equal(
    verifyWebhookSignature({ signatureHeader: '', requestId, dataId, secret }),
    false,
  );
  assert.equal(
    verifyWebhookSignature({
      signatureHeader: `ts=${ts},v1=${v1}`,
      requestId: '',
      dataId,
      secret,
    }),
    false,
  );
});

test('validateCheckoutInput aceita entrada válida e normaliza', () => {
  const result = validateCheckoutInput({
    items: [{ product_id: 'bot-ticket-theus-systems', quantity: 1 }],
    customer: {
      name: '  Cliente Teste ',
      email: 'CLIENTE@Exemplo.com',
      discord_user_id: '123456789012345678',
      guild_id: '987654321098765432',
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.customer.name, 'Cliente Teste');
  assert.equal(result.value.customer.email, 'cliente@exemplo.com');
});

test('validateCheckoutInput rejeita entradas inválidas', () => {
  const base = {
    items: [{ product_id: 'bot-ticket-theus-systems', quantity: 1 }],
    customer: { name: 'Cliente', email: 'cliente@exemplo.com' },
  };
  assert.equal(validateCheckoutInput(null).ok, false);
  assert.equal(validateCheckoutInput({ ...base, items: [] }).ok, false);
  assert.equal(
    validateCheckoutInput({ ...base, items: [{ product_id: 'bot-ticket-theus-systems', quantity: 0 }] }).ok,
    false,
  );
  assert.equal(
    validateCheckoutInput({
      ...base,
      items: [
        { product_id: 'bot-ticket-theus-systems', quantity: 1 },
        { product_id: 'bot-ticket-theus-systems', quantity: 1 },
      ],
    }).ok,
    false,
  );
  assert.equal(
    validateCheckoutInput({ ...base, customer: { name: 'C', email: 'invalido' } }).ok,
    false,
  );
  assert.equal(
    validateCheckoutInput({
      ...base,
      customer: { ...base.customer, guild_id: 'abc' },
    }).ok,
    false,
  );
});
