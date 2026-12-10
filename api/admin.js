// /api/admin — CRUD de produtos para o painel (admin.html).
// Protegido pela variável ADMIN_TOKEN (header x-admin-token, nunca na URL).
// Sem ADMIN_TOKEN configurado, responde que o painel não foi ativado.
import {
  isAdminAuthorized, toAdminOrders, toAdminProduct, toProductRow,
  validateProductInput,
} from '../lib/admin.js';
import { getConfig } from '../lib/config.js';
import { getQuery, guardMethod, readJsonBody, sendError, sendJson } from '../lib/http.js';
import {
  SupabaseError,
  deleteProduct,
  getProductByIdAdmin,
  insertProduct,
  listAllProductsAdmin,
  listOrderItemsForOrders,
  listRecentOrdersAdmin,
  updateProduct,
} from '../lib/supabase.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])) return;

  if (!config.isAdminConfigured) {
    return sendError(
      res,
      503,
      'Painel admin ainda não ativado: crie a variável ADMIN_TOKEN na Vercel e faça um novo deploy.',
      'admin_not_configured',
    );
  }
  const provided = req.headers?.['x-admin-token'] || req.headers?.['X-Admin-Token'];
  if (!isAdminAuthorized(provided, config.adminToken)) {
    return sendError(res, 401, 'Token do painel inválido ou ausente.', 'admin_unauthorized');
  }
  if (!config.isSupabaseConfigured) {
    return sendError(res, 503, 'Banco de dados ainda não configurado.', 'service_not_configured');
  }

  try {
    if (req.method === 'GET' && getQuery(req).view === 'orders') {
      const orders = await listRecentOrdersAdmin(config);
      const items = await listOrderItemsForOrders(config, (orders || []).map((o) => o.id));
      return sendJson(res, 200, { orders: toAdminOrders(orders, items) });
    }
    if (req.method === 'GET') {
      const rows = await listAllProductsAdmin(config);
      return sendJson(res, 200, { products: (rows || []).map(toAdminProduct) });
    }

    if (req.method === 'DELETE') {
      const id = getQuery(req).id || '';
      if (!UUID_RE.test(id)) return sendError(res, 400, 'Informe o id do produto.', 'invalid_id');
      const existing = await getProductByIdAdmin(config, id);
      if (!existing) return sendError(res, 404, 'Produto não encontrado.', 'product_not_found');
      await deleteProduct(config, id);
      return sendJson(res, 200, { ok: true, deleted: toAdminProduct(existing) });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendError(res, 400, 'Corpo JSON inválido.', 'invalid_json');
    }

    if (req.method === 'POST') {
      const { value, errors } = validateProductInput(body);
      if (errors.length) return sendJson(res, 400, { error: errors.join(' '), code: 'invalid_product', errors });
      const created = await insertProduct(config, toProductRow(value));
      return sendJson(res, 201, { product: toAdminProduct(created) });
    }

    // PUT/PATCH: edição (id na query ou no corpo)
    const id = getQuery(req).id || body?.id || '';
    if (!UUID_RE.test(id)) return sendError(res, 400, 'Informe o id do produto.', 'invalid_id');
    const existing = await getProductByIdAdmin(config, id);
    if (!existing) return sendError(res, 404, 'Produto não encontrado.', 'product_not_found');
    const { id: _ignored, ...patchBody } = body || {};
    const { value, errors } = validateProductInput(patchBody, { partial: true });
    if (errors.length) return sendJson(res, 400, { error: errors.join(' '), code: 'invalid_product', errors });
    if (!Object.keys(value).length) {
      return sendError(res, 400, 'Nenhum campo para atualizar.', 'empty_update');
    }
    // Preço removido na edição desliga o checkout junto.
    if (value.price_cents === null) value.checkout_enabled = false;
    const updated = await updateProduct(config, id, toProductRow(value, existing.metadata));
    return sendJson(res, 200, { product: toAdminProduct(updated) });
  } catch (err) {
    if (err instanceof SupabaseError && err.status === 409) {
      return sendError(res, 409, 'Já existe um produto com esse slug.', 'slug_conflict');
    }
    return sendError(res, 502, 'Não foi possível concluir a operação no banco agora.', 'admin_unavailable');
  }
}
