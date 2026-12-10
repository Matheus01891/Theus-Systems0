// Configuração server-side lida de variáveis de ambiente a cada chamada
// (sem cache em import, o que também facilita os testes).
// Nenhum valor daqui pode ser exposto ao frontend.

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

export function getConfig(env = process.env) {
  const supabaseUrl = trimTrailingSlash(clean(env.SUPABASE_URL));
  const supabaseServiceRoleKey = clean(env.SUPABASE_SERVICE_ROLE_KEY);
  const mercadoPagoAccessToken = clean(env.MERCADOPAGO_ACCESS_TOKEN);
  const mercadoPagoWebhookSecret = clean(env.MERCADOPAGO_WEBHOOK_SECRET);
  const siteUrl = trimTrailingSlash(clean(env.SITE_URL));
  const corsAllowedOrigin = clean(env.CORS_ALLOWED_ORIGIN);
  const adminToken = clean(env.ADMIN_TOKEN);
  const botApiToken = clean(env.BOT_API_TOKEN);

  const isSupabaseConfigured = Boolean(supabaseUrl && supabaseServiceRoleKey);
  const isMercadoPagoConfigured = Boolean(mercadoPagoAccessToken);

  return {
    supabaseUrl,
    supabaseServiceRoleKey,
    mercadoPagoAccessToken,
    mercadoPagoWebhookSecret,
    siteUrl,
    corsAllowedOrigin,
    adminToken,
    isAdminConfigured: Boolean(adminToken),
    botApiToken,
    isBotApiConfigured: Boolean(botApiToken),
    isSupabaseConfigured,
    isMercadoPagoConfigured,
    // Checkout exige banco (produtos/preços/pedidos) + Mercado Pago.
    isPaymentsConfigured: isSupabaseConfigured && isMercadoPagoConfigured,
  };
}

// SITE_URL tem prioridade; sem ela, deriva da própria requisição
// (host + protocolo informado pelo proxy da Vercel).
export function resolveSiteUrl(config, req) {
  if (config.siteUrl) return config.siteUrl;
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  if (!host) return '';
  const proto = req?.headers?.['x-forwarded-proto'] || 'https';
  return `${proto}://${host}`;
}
