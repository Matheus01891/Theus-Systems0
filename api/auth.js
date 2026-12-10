// Contas de cliente.
// GET  /api/auth?action=me        -> { authenticated, user|null }
// GET  /api/auth?action=orders    -> histórico da conta logada (sessão)
// POST /api/auth?action=register  { name, email, password } -> cria conta + sessão
// POST /api/auth?action=login     { email, password }       -> sessão
// POST /api/auth?action=logout    -> encerra a sessão
// Senha: hash scrypt com salt. Sessão: token aleatório em cookie
// HttpOnly/Secure/SameSite=Lax; no banco fica só o hash sha256 do token.
// Erros de login são genéricos e nada de senha/token é logado.
import { getConfig } from '../lib/config.js';
import {
  getQuery, guardMethod, isSameOriginRequest, readJsonBody, sendError, sendJson,
} from '../lib/http.js';
import {
  generateSessionToken, hashPassword, hashSessionToken, parseSessionCookie,
  publicCustomer, serializeClearSessionCookie, serializeSessionCookie,
  sessionExpiry, validateLoginInput, validateRegisterInput, verifyAgainstDummy,
  verifyPassword,
} from '../lib/auth.js';
import {
  SupabaseError, deleteCustomerSessionByTokenHash, getCustomerByEmail,
  getCustomerById, getCustomerSessionByTokenHash, insertCustomer,
  insertCustomerSession, listBotLicensesForAccount, listOrderItemsForOrders,
  listOrdersByCustomer,
} from '../lib/supabase.js';
import { publicAccountHistory, publicAccountLicenses } from '../lib/ticket.js';

const ACCOUNTS_NOT_READY =
  'As contas ainda estão sendo ativadas na loja. Tente de novo em breve — ' +
  'você já pode pedir por ticket sem conta, preenchendo seus dados no formulário.';

// Tabelas customers/customer_sessions ainda não aplicadas/expostas no
// Supabase: PostgREST responde 400/404. Vira aviso amigável, não erro cru.
function isAccountsNotReady(err) {
  return err instanceof SupabaseError && [400, 403, 404].includes(err.status);
}

async function currentCustomer(config, req) {
  const token = parseSessionCookie(req);
  if (!token || !config.isSupabaseConfigured) return null;
  const session = await getCustomerSessionByTokenHash(config, hashSessionToken(token));
  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await deleteCustomerSessionByTokenHash(config, session.token_hash).catch(() => {});
    return null;
  }
  const customer = await getCustomerById(config, session.customer_id);
  return customer || null;
}

async function startSession(config, res, customer) {
  const token = generateSessionToken();
  const expiresAt = sessionExpiry();
  await insertCustomerSession(config, {
    customer_id: customer.id,
    token_hash: hashSessionToken(token),
    expires_at: expiresAt.toISOString(),
  });
  res.setHeader('Set-Cookie', serializeSessionCookie(token, expiresAt));
}

export default async function handler(req, res) {
  const config = getConfig();
  if (guardMethod(req, res, config, ['GET', 'POST'])) return;
  const action = String(getQuery(req).action || (req.method === 'GET' ? 'me' : '')).toLowerCase();

  if (req.method === 'GET') {
    if (action === 'orders') {
      try {
        const customer = await currentCustomer(config, req);
        if (!customer) return sendError(res, 401, 'Entre na sua conta para ver seu histórico.', 'unauthorized');
        const orders = await listOrdersByCustomer(config, customer.id);
        const items = await listOrderItemsForOrders(config, orders.map((o) => o.id));
        const licenses = await listBotLicensesForAccount(
          config, orders.map((o) => o.guild_id), orders.map((o) => o.id),
        ).catch(() => []);
        return sendJson(res, 200, {
          orders: publicAccountHistory(orders, items),
          licenses: publicAccountLicenses(licenses, orders),
        });
      } catch {
        return sendError(res, 502, 'Não foi possível carregar seu histórico agora.', 'history_unavailable');
      }
    }
    if (action !== 'me') return sendError(res, 400, 'Ação inválida.', 'invalid_action');
    // Sem login (ou contas ainda não ativadas): responde "não logado",
    // nunca erro — o cabeçalho do site depende disso.
    try {
      const customer = await currentCustomer(config, req);
      return sendJson(res, 200, {
        authenticated: Boolean(customer),
        user: publicCustomer(customer),
      });
    } catch {
      return sendJson(res, 200, { authenticated: false, user: null });
    }
  }

  if (!isSameOriginRequest(req)) {
    return sendError(res, 403, 'Requisição não permitida.', 'forbidden_origin');
  }

  if (action === 'logout') {
    const token = parseSessionCookie(req);
    if (token && config.isSupabaseConfigured) {
      await deleteCustomerSessionByTokenHash(config, hashSessionToken(token)).catch(() => {});
    }
    res.setHeader('Set-Cookie', serializeClearSessionCookie());
    return sendJson(res, 200, { authenticated: false, user: null });
  }

  if (action !== 'register' && action !== 'login') {
    return sendError(res, 400, 'Ação inválida.', 'invalid_action');
  }
  if (!config.isSupabaseConfigured) {
    return sendError(res, 503, ACCOUNTS_NOT_READY, 'accounts_not_ready');
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendError(res, 400, 'Dados inválidos. Confira o formulário e tente de novo.', 'invalid_json');
  }

  if (action === 'register') {
    const validation = validateRegisterInput(body);
    if (!validation.ok) return sendError(res, 400, validation.error, 'invalid_input');
    const { name, email, password } = validation.value;
    try {
      const existing = await getCustomerByEmail(config, email);
      if (existing) {
        // Sem confirmar que o e-mail já tem conta.
        return sendError(
          res, 409,
          'Não foi possível concluir o cadastro com esses dados. Se você já tem conta, tente entrar.',
          'register_failed',
        );
      }
      const customer = await insertCustomer(config, {
        name, email, password_hash: hashPassword(password),
      });
      await startSession(config, res, customer);
      return sendJson(res, 201, { authenticated: true, user: publicCustomer(customer) });
    } catch (err) {
      if (isAccountsNotReady(err)) return sendError(res, 503, ACCOUNTS_NOT_READY, 'accounts_not_ready');
      if (err instanceof SupabaseError && err.status === 409) {
        return sendError(
          res, 409,
          'Não foi possível concluir o cadastro com esses dados. Se você já tem conta, tente entrar.',
          'register_failed',
        );
      }
      return sendError(res, 502, 'Não foi possível criar sua conta agora. Tente de novo em instantes.', 'register_unavailable');
    }
  }

  // login
  const validation = validateLoginInput(body);
  if (!validation.ok) return sendError(res, 401, validation.error, 'invalid_credentials');
  const { email, password } = validation.value;
  try {
    const customer = await getCustomerByEmail(config, email);
    const passwordOk = customer
      ? verifyPassword(password, customer.password_hash)
      : verifyAgainstDummy(password);
    if (!customer || !passwordOk) {
      return sendError(res, 401, 'E-mail ou senha incorretos.', 'invalid_credentials');
    }
    await startSession(config, res, customer);
    return sendJson(res, 200, { authenticated: true, user: publicCustomer(customer) });
  } catch (err) {
    if (isAccountsNotReady(err)) return sendError(res, 503, ACCOUNTS_NOT_READY, 'accounts_not_ready');
    return sendError(res, 502, 'Não foi possível entrar agora. Tente de novo em instantes.', 'login_unavailable');
  }
}
