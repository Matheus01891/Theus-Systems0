# Supabase — Theus Systems

Banco da loja (produtos, pedidos, licenças do bot e eventos de webhook).
Este schema **ainda precisa ser aplicado** no projeto Supabase da loja;
nada aqui foi executado automaticamente.

## Como aplicar

1. Crie (ou abra) o projeto da Theus Systems no Supabase.
2. Abra **SQL Editor**, cole todo o conteúdo de [`schema.sql`](./schema.sql)
   e execute. O script é idempotente: pode rodar de novo sem duplicar
   tabelas, políticas ou produtos do seed.
3. Em **Project Settings → API**, copie a **Project URL** e a chave
   **service_role** e configure as variáveis de ambiente na Vercel
   (veja `.env.example` na raiz do projeto):
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`

> A chave `service_role` ignora o RLS e só pode existir no servidor
> (variáveis de ambiente da Vercel). Nunca coloque essa chave no
> frontend, no Git ou em mensagens.

## Tabelas

| Tabela           | Para quê                                                                 |
| ---------------- | ------------------------------------------------------------------------ |
| `products`       | Catálogo. `price_cents` nulo = sob consulta, sem checkout online.        |
| `orders`         | Pedidos. Guarda só o hash do token público de consulta.                 |
| `order_items`    | Itens do pedido com preço/nome congelados no momento da compra.          |
| `bot_licenses`   | Licença do bot por servidor (`guild_id` único), com `expires_at`.        |
| `webhook_events` | Idempotência das notificações do Mercado Pago (`provider` + `event_key`).|

## Segurança (RLS)

- RLS habilitado em todas as tabelas.
- `anon`/`authenticated` só podem **ler produtos ativos**
  (política `public read active products`).
- Pedidos, itens, licenças e eventos não têm política pública e tiveram
  os privilégios revogados: só a API server-side (service role) acessa.

## Seed

Três produtos iniciais:

- `bot-ticket-theus-systems` — Bot de Tickets, **1290 centavos/mês** (R$ 12,90),
  `checkout_enabled = true`. Pagamento aprovado ativa/renova a licença
  da `guild_id` por 30 dias por unidade comprada.
- `painel-gestao-faccao-fivem` e `sistema-logs-seguranca` — sob consulta,
  sem preço e com checkout desligado.

Para mudar preço ou ativar um produto, edite a linha em `products`
(Table Editor). O checkout sempre lê o preço do banco.
