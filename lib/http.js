// Helpers HTTP compartilhados pelas funções em api/ (Node na Vercel).

export function applyCors(req, res, config) {
  const allowed = config?.corsAllowedOrigin || '*';
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Token');
  res.setHeader('Cache-Control', 'no-store');
  if (allowed !== '*') res.setHeader('Vary', 'Origin');
}

// Retorna true se a requisição já foi respondida (OPTIONS ou método errado).
export function guardMethod(req, res, config, allowedMethods) {
  applyCors(req, res, config);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  if (!allowedMethods.includes(req.method)) {
    res.setHeader('Allow', allowedMethods.join(', '));
    sendError(res, 405, 'Método não permitido.', 'method_not_allowed');
    return true;
  }
  return false;
}

export function sendJson(res, status, payload) {
  res.status(status).json(payload);
}

export function sendError(res, status, error, code) {
  const payload = { error };
  if (code) payload.code = code;
  sendJson(res, status, payload);
}

export function getQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    return Object.fromEntries(url.searchParams.entries());
  } catch {
    return {};
  }
}

// Corpo JSON: aceita req.body já parseado (Vercel), string, ou stream cru.
export async function readJsonBody(req) {
  if (req.body != null) {
    if (typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) {
      return JSON.parse(req.body);
    }
    return {};
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

// Proteção CSRF simples para POSTs com cookie: se o navegador mandou Origin
// (ou Referer), ele precisa ser o próprio site. Sem Origin, deixa passar
// (clientes não-navegador) — o cookie SameSite=Lax já barra o caso clássico.
export function isSameOriginRequest(req) {
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  if (!host) return true;
  const origin = req?.headers?.origin || req?.headers?.referer;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
