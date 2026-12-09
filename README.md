# Theus Systems — Loja

Loja da Theus Systems: site estático + funções serverless na Vercel, dados no Supabase e pagamento pelo Mercado Pago (Pix e cartão via Checkout Pro). Comprar pelo Discord abrindo ticket continua como alternativa: https://discord.gg/EgS3J8KBX3

> Estado atual: o código está pronto, mas o pagamento só funciona depois de configurar Supabase + Mercado Pago (passos abaixo). Sem as variáveis, o site mostra honestamente que o pagamento online ainda não foi ativado — ele não finge cobrança.

## Arquitetura

- `index.html`, `retorno.html`, `termos.html`, `privacidade.html`, `assets/` — frontend (tema claro azul Theus, catálogo, carrinho e checkout).
- `api/products.js` — lista produtos do Supabase (ou catálogo reserva só para exibição).
- `api/checkout.js` — cria o pedido no Supabase e a preferência de pagamento no Mercado Pago.
- `api/order-status.js` — consulta o status do pedido com token.
- `api/mercadopago-webhook.js` — recebe a confirmação do Mercado Pago, atualiza o pedido e ativa/renova a licença do bot.
- `lib/` — regras de pedido, licença, assinatura do webhook, clientes Supabase/Mercado Pago.
- `supabase/schema.sql` — tabelas `products`, `orders`, `order_items`, `bot_licenses`, `webhook_events`, com RLS e seed dos produtos.
- São 4 funções em `api/` (limite do plano gratuito da Vercel é 12).

Produtos: Bot de Ticket Theus Systems (R$ 12,90/mês por servidor — preço inicial, fácil de trocar), Painel de Gestão de Facção FiveM e Sistema de Logs e Segurança (sob consulta pelo Discord).

## Configurar o Supabase

1. Crie um projeto novo no Supabase só para a Theus Systems (não reutilize o banco da Titans).
2. No SQL Editor, cole e rode `supabase/schema.sql` inteiro. Ele é idempotente: pode rodar de novo sem duplicar.
3. Em Project Settings → API, copie a **Project URL** e a chave **service_role** (a secreta, não a anon).
4. Essas duas vão nas variáveis da Vercel (abaixo). A service_role nunca vai para o frontend nem para o Git.

Detalhes em `supabase/README.md`.

## Variáveis na Vercel

No projeto da Vercel: Settings → Environment Variables (Production e Preview):

| Variável | O que é |
|---|---|
| `SUPABASE_URL` | URL do projeto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave service_role do Supabase (secreta) |
| `MERCADOPAGO_ACCESS_TOKEN` | Access token do Mercado Pago (use `TEST-...` para homologar) |
| `MERCADOPAGO_WEBHOOK_SECRET` | Segredo de assinatura do webhook do Mercado Pago |
| `SITE_URL` | URL pública da loja, sem barra no final (ex.: `https://theus-systems.vercel.app`) |
| `CORS_ALLOWED_ORIGIN` | Opcional; origem permitida nas APIs |

Não é necessária chave pública/anon do Supabase nem public key do Mercado Pago neste fluxo (Checkout Pro redireciona para o Mercado Pago). Depois de salvar variáveis, faça um novo deploy para valerem.

## Configurar o Mercado Pago

1. Crie a aplicação no painel de desenvolvedores do Mercado Pago e copie o access token.
2. Em Webhooks, cadastre a URL `https://SEU-DOMINIO/api/mercadopago-webhook` para eventos de pagamento e copie o segredo de assinatura para `MERCADOPAGO_WEBHOOK_SECRET`.
3. Teste primeiro com token `TEST-...` e compradores de teste. Só troque para o token de produção depois de um pedido de teste aprovado de ponta a ponta.

## Como a licença do bot ativa

No checkout o cliente informa o ID do servidor (guild) do Discord. Quando o webhook confirma pagamento aprovado de um pedido com o Bot de Ticket, a tabela `bot_licenses` ganha/renova 30 dias para aquela guild (somando ao vencimento futuro, se houver). O bot vendável precisa ler essa tabela (ou você ativa manualmente com `/licenca ativar` até ligar a leitura automática). Pagamento pendente/recusado não ativa nada; reembolso/chargeback marca o pedido sem renovar.

## Trocar preço e produtos

- Preço do bot: tabela `products` no Supabase, coluna `price_cents` (1290 = R$ 12,90). O checkout sempre usa o preço do banco.
- Novo produto com checkout: insira em `products` com `checkout_enabled = true` e `price_cents` preenchido. Sob consulta: `checkout_enabled = false` e `price_cents` nulo.
- O catálogo reserva em `lib/fallback-products.js` e o texto do site só servem de exibição quando o banco não responde; mantenha o preço igual ao do banco para não confundir.

## Rodar testes

```bash
npm test
npm run check
```

## Antes de vender de verdade

- [ ] Projeto Supabase criado e `supabase/schema.sql` aplicado
- [ ] Variáveis preenchidas na Vercel e redeploy feito
- [ ] Webhook do Mercado Pago cadastrado com segredo
- [ ] Pedido de teste com token `TEST-...` aprovado, licença ativada e status conferido em `retorno.html`
- [ ] Bot definitivo criado, hospedado 24h e lendo `bot_licenses` (ou ativação manual combinada)
- [ ] Preço final do bot confirmado
- [ ] Backup do banco ativado no Supabase
