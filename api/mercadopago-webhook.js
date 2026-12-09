// POST /api/mercadopago-webhook — notificações do Mercado Pago.
// - Valida x-signature (HMAC) quando MERCADOPAGO_WEBHOOK_SECRET está definido.
// - Nunca confia no corpo: busca o pagamento na API do MP com o access token.
// - Idempotente via webhook_events (provider + event_key únicos).
// - Pagamento aprovado com item bot-ticket ativa/renova a licença da guild
//   (+30 dias por unidade, somando ao vencimento se ainda estiver no futuro).
import { getConfig } from '../lib/config.js';
import { getQuery, guardMethod, readJsonBody, sendError, sendJson } from '../lib/http.js';
import { getPayment } from '../lib/mercadopago.js';
import {
  BOT_TICKET_SLUG,
  computeLicenseExpiry,
  isUuid,
  mapMercadoPagoStatus,
  verifyWebhookSignature,
} from '../lib/orders.js';
import {
  claimWebhookEvent,
  getBotLicense,
  getOrderById,
  listOrderItems,
  markWebhookEventProcessed,
  updateOrder,
  upsertBotLicense,
} from '../lib/supabase.js';

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['POST'])) return;

  if (!config.isPaymentsConfigured) {
    // 503 faz o Mercado Pago tentar de novo depois que a loja for configurada.
    return sendError(res, 503, 'Pagamentos ainda não configurados.', 'payments_not_configured');
  }

  const query = getQuery(req);
  let body = {};
  try {
    body = await readJsonBody(req);
  } catch {
    body = {};
  }

  const paymentId =
    body?.data?.id ?? query['data.id'] ?? query.id ?? null;
  const topic = body?.type || query.topic || query.type || '';
  if (!paymentId || (topic && topic !== 'payment')) {
    // Outros tópicos (merchant_order etc.) não interessam; confirma o recebimento.
    return sendJson(res, 200, { received: true, ignored: true });
  }

  if (config.mercadoPagoWebhookSecret) {
    const valid = verifyWebhookSignature({
      signatureHeader: req.headers?.['x-signature'],
      requestId: req.headers?.['x-request-id'],
      // O manifest usa o data.id da query string quando presente.
      dataId: query['data.id'] ?? paymentId,
      secret: config.mercadoPagoWebhookSecret,
    });
    if (!valid) {
      return sendError(res, 401, 'Assinatura inválida.', 'invalid_signature');
    }
  }

  let payment;
  try {
    payment = await getPayment(config, paymentId);
  } catch {
    return sendError(res, 502, 'Não foi possível confirmar o pagamento.', 'payment_lookup_failed');
  }

  const orderId = payment?.external_reference;
  if (!isUuid(orderId || '')) {
    return sendJson(res, 200, { received: true, ignored: true });
  }

  const paymentStatus = String(payment.status || '');
  const orderStatus = mapMercadoPagoStatus(paymentStatus);
  const eventKey = `payment:${payment.id}:${paymentStatus}`;

  let claim;
  try {
    claim = await claimWebhookEvent(config, {
      provider: 'mercadopago',
      event_key: eventKey,
      payment_id: String(payment.id),
      topic: 'payment',
      payload: {
        action: body?.action || null,
        type: body?.type || topic || null,
        payment_status: paymentStatus,
        external_reference: orderId,
      },
    });
  } catch {
    return sendError(res, 502, 'Não foi possível registrar a notificação.', 'webhook_record_failed');
  }

  if (!claim.inserted && claim.event?.processed_at) {
    return sendJson(res, 200, { received: true, duplicate: true });
  }

  try {
    const order = await getOrderById(config, orderId);
    if (!order) {
      if (claim.event?.id) await markWebhookEventProcessed(config, claim.event.id);
      return sendJson(res, 200, { received: true, ignored: true });
    }

    const wasApproved = order.status === 'approved';
    // Não rebaixa um pedido já aprovado por notificação fora de ordem,
    // exceto estorno/chargeback, que são estados finais legítimos.
    const nextStatus =
      wasApproved && !['approved', 'refunded', 'charged_back'].includes(orderStatus)
        ? 'approved'
        : orderStatus;

    await updateOrder(config, orderId, {
      status: nextStatus,
      payment_status: paymentStatus,
      mercadopago_payment_id: String(payment.id),
      paid_at:
        nextStatus === 'approved'
          ? payment.date_approved || order.paid_at || new Date().toISOString()
          : order.paid_at,
    });

    if (nextStatus === 'approved' && order.guild_id) {
      const items = (await listOrderItems(config, orderId)) || [];
      const botItem = items.find((item) => item.product_slug === BOT_TICKET_SLUG);
      if (botItem) {
        const license = await getBotLicense(config, order.guild_id);
        // Reprocessamento do mesmo pedido não renova duas vezes.
        const alreadyApplied = wasApproved && license?.last_order_id === orderId;
        if (!alreadyApplied) {
          await upsertBotLicense(config, {
            guild_id: order.guild_id,
            discord_user_id: order.discord_user_id,
            status: 'active',
            expires_at: computeLicenseExpiry(
              license?.expires_at,
              new Date(),
              botItem.quantity,
            ).toISOString(),
            last_order_id: orderId,
          });
        }
      }
    }

    if (claim.event?.id) await markWebhookEventProcessed(config, claim.event.id);
    return sendJson(res, 200, { received: true });
  } catch {
    // Sem marcar como processado: a próxima entrega do MP reprocessa.
    return sendError(res, 502, 'Não foi possível processar a notificação.', 'webhook_process_failed');
  }
}
