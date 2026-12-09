// GET /api/products — lista produtos ativos.
// Sem Supabase configurado, usa o catálogo de reserva (só listagem).
import { getConfig } from '../lib/config.js';
import { FALLBACK_PRODUCTS, normalizeProduct } from '../lib/fallback-products.js';
import { guardMethod, sendError, sendJson } from '../lib/http.js';
import { listActiveProducts } from '../lib/supabase.js';

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['GET'])) return;

  if (!config.isSupabaseConfigured) {
    return sendJson(res, 200, { products: FALLBACK_PRODUCTS.map(normalizeProduct) });
  }

  try {
    const rows = await listActiveProducts(config);
    return sendJson(res, 200, { products: (rows || []).map(normalizeProduct) });
  } catch {
    return sendError(res, 502, 'Não foi possível carregar os produtos agora.', 'products_unavailable');
  }
}
