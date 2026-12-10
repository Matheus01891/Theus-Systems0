// Contas de cliente: validação, hash de senha (scrypt) e sessões.
// Puro/testável. Senha e token de sessão nunca são guardados em texto puro:
// a senha vira hash scrypt com salt; o token vai para o banco só como sha256.
import crypto from 'node:crypto';

export const SESSION_COOKIE = 'ts_session';
export const SESSION_DAYS = 30;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function cleanString(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function normalizeEmail(value) {
  return cleanString(value, 254).toLowerCase();
}

// Cadastro: nome, e-mail e senha (mínimo 8). Erros em PT-BR, sem vazar dados.
export function validateRegisterInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Dados inválidos. Confira o formulário e tente de novo.' };
  }
  const name = cleanString(body.name, 120);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (name.length < 2) return { ok: false, error: 'Informe seu nome (pelo menos 2 letras).' };
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Informe um e-mail válido.' };
  if (password.length < 8) return { ok: false, error: 'A senha precisa ter pelo menos 8 caracteres.' };
  if (password.length > 200) return { ok: false, error: 'A senha é longa demais (máximo 200 caracteres).' };
  return { ok: true, value: { name, email, password } };
}

// Login: só e-mail e senha. A resposta de erro é genérica (não diz se o
// e-mail existe), então aqui só validamos o formato básico.
export function validateLoginInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'E-mail ou senha incorretos.' };
  }
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email) || !password || password.length > 200) {
    return { ok: false, error: 'E-mail ou senha incorretos.' };
  }
  return { ok: true, value: { email, password } };
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, SCRYPT.keylen, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p,
  });
  return [
    'scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p,
    salt.toString('base64url'), derived.toString('base64url'),
  ].join('$');
}

export function verifyPassword(password, storedHash) {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]); const r = Number(parts[2]); const p = Number(parts[3]);
    if (!Number.isInteger(N) || N < 1024 || N > 262144) return false;
    if (!Number.isInteger(r) || r < 1 || r > 32) return false;
    if (!Number.isInteger(p) || p < 1 || p > 16) return false;
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (!salt.length || expected.length < 32 || expected.length > 128) return false;
    const derived = crypto.scryptSync(String(password), salt, expected.length, { N, r, p });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// Hash válido de uma senha aleatória, para gastar o mesmo tempo quando o
// e-mail não existe (não entrega se a conta existe pelo tempo de resposta).
let dummyHash = null;
export function verifyAgainstDummy(password) {
  if (!dummyHash) dummyHash = hashPassword(crypto.randomBytes(24).toString('base64url'));
  return verifyPassword(password, dummyHash);
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function sessionExpiry(now = new Date()) {
  return new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
}

export function serializeSessionCookie(token, expiresAt) {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function serializeClearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function parseSessionCookie(req) {
  const header = req?.headers?.cookie || '';
  for (const piece of String(header).split(';')) {
    const idx = piece.indexOf('=');
    if (idx <= 0) continue;
    if (piece.slice(0, idx).trim() === SESSION_COOKIE) {
      try {
        return decodeURIComponent(piece.slice(idx + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function publicCustomer(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, email: row.email };
}
