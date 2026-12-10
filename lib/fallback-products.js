// Catálogo de reserva, usado SOMENTE para listagem (GET /api/products)
// quando o Supabase ainda não está configurado. O checkout nunca usa
// estes preços: ele exige Supabase + Mercado Pago configurados e lê
// produtos/preços do banco. Mantenha em sincronia com o seed de
// supabase/schema.sql.
export const FALLBACK_PRODUCTS = [
  {
    id: 'bot-ticket-theus-systems',
    slug: 'bot-ticket-theus-systems',
    name: 'Bot de Tickets — Theus Systems',
    description:
      'Bot de tickets para Discord com painel, categorias, claim, fechamento e transcript. Licença mensal por servidor (guild).',
    category: 'bots',
    price_cents: 1290,
    currency: 'BRL',
    billing_period: 'monthly',
    checkout_enabled: true,
    sort_order: 1,
  },
  {
    id: 'painel-gestao-faccao-fivem',
    slug: 'painel-gestao-faccao-fivem',
    name: 'Painel de Gestão de Facção FiveM',
    description:
      'Painel para organizar a gestão da facção no FiveM. Preço sob consulta — fale com a Theus Systems pelo Discord.',
    category: 'fivem',
    price_cents: null,
    currency: 'BRL',
    billing_period: 'quote',
    checkout_enabled: false,
    sort_order: 2,
  },
  {
    id: 'sistema-logs-seguranca',
    slug: 'sistema-logs-seguranca',
    name: 'Sistema de Logs e Segurança',
    description:
      'Logs e segurança para sua operação. Preço sob consulta — fale com a Theus Systems pelo Discord.',
    category: 'seguranca',
    price_cents: null,
    currency: 'BRL',
    billing_period: 'quote',
    checkout_enabled: false,
    sort_order: 3,
  },
];

export function normalizeProduct(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    category: row.category ?? '',
    price_cents: row.price_cents ?? null,
    currency: row.currency ?? 'BRL',
    billing_period: row.billing_period ?? 'one_time',
    checkout_enabled: Boolean(row.checkout_enabled) && row.price_cents != null,
    sort_order: row.sort_order ?? 0,
    // Estoque opcional em metadata.stock; null = sem controle.
    stock:
      row.metadata && typeof row.metadata.stock === 'number'
        ? row.metadata.stock
        : null,
  };
}
