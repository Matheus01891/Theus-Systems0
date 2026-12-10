# Theus Systems — Loja

Loja da Theus Systems: site estático + funções serverless na Vercel, dados no Supabase e pagamento pelo Mercado Pago (Pix e cartão via Checkout Pro). Comprar pelo Discord abrindo ticket continua como alternativa: https://discord.gg/EgS3J8KBX3

> Estado atual: o código está pronto, mas o pagamento só funciona depois de configurar Supabase + Mercado Pago (passos abaixo). Sem as variáveis, o site mostra honestamente que o pagamento online ainda não foi ativado — ele não finge cobrança.

## Arquitetura

- `index.html`, `retorno.html`, `termos.html`, `privacidade.html`, `assets/` — frontend (tema claro azul Theus, catálogo, carrinho e checkout).
- `api/products.js` — lista produtos do Supabase (ou catálogo reserva só para exibição).
- `admin.html` + `api/admin.js` — painel para cadastrar/editar produtos, preço, categoria, ativo/inativo e estoque (estoque em `metadata.stock`, sem migração nova), protegido pela variável `ADMIN_TOKEN`.
- `api/checkout.js` — cria o pedido no Supabase e a preferência de pagamento no Mercado Pago.
- `api/ticket-order.js` — registra pedido por ticket (status `pending`, sem cobrar): o cliente preenche nome/e-mail/Discord no site, recebe código + resumo e cola no ticket do Discord.
- `conta.html` + `api/auth.js` — contas de cliente (cadastro nome/e-mail/senha, login e-mail/senha; senha com hash scrypt, sessão em cookie HttpOnly com hash no banco). Login não é exigido para pedir por ticket.
- `api/order-status.js` — consulta o status do pedido com token.
- `api/mercadopago-webhook.js` — recebe a confirmação do Mercado Pago, atualiza o pedido e ativa/renova a licença do bot.
- `lib/` — regras de pedido, licença, assinatura do webhook, clientes Supabase/Mercado Pago.
- `supabase/schema.sql` — tabelas `products`, `orders`, `order_items`, `bot_licenses`, `webhook_events`, `customers`, `customer_sessions`, com RLS e seed dos produtos. Banco já existente: rode `supabase/migration-contas.sql` e exponha `customers`/`customer_sessions` na Data API.
- São 7 funções em `api/` (limite do plano gratuito da Vercel é 12).

Produtos: Bot de Ticket Theus Systems (R$ 12,90/mês por servidor — preço inicial, fácil de trocar), Painel de Gestão de Facção FiveM e Sistema de Logs e Segurança (sob consulta pelo Discord). A categoria Keys de Jogos aparece como “em breve”, sem preço nem estoque, até as keys serem cadastradas pelo painel.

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
| `ADMIN_TOKEN` | Token do painel admin (valor escolhido por você; nunca pelo chat) |
| `BOT_API_TOKEN` | Token da fila site → bot do Discord (mesmo valor no `.env` do bot; nunca pelo chat) |

Não é necessária chave pública/anon do Supabase nem public key do Mercado Pago neste fluxo (Checkout Pro redireciona para o Mercado Pago). Depois de salvar variáveis, faça um novo deploy para valerem.

## Configurar o Mercado Pago

1. Crie a aplicação no painel de desenvolvedores do Mercado Pago e copie o access token.
2. Em Webhooks, cadastre a URL `https://SEU-DOMINIO/api/mercadopago-webhook` para eventos de pagamento e copie o segredo de assinatura para `MERCADOPAGO_WEBHOOK_SECRET`.
3. Teste primeiro com token `TEST-...` e compradores de teste. Só troque para o token de produção depois de um pedido de teste aprovado de ponta a ponta.

## Como a licença do bot ativa

No checkout o cliente informa o ID do servidor (guild) do Discord. Quando o webhook confirma pagamento aprovado de um pedido com o Bot de Ticket, a tabela `bot_licenses` ganha/renova 30 dias para aquela guild (somando ao vencimento futuro, se houver). O bot vendável precisa ler essa tabela (ou você ativa manualmente com `/licenca ativar` até ligar a leitura automática). Pagamento pendente/recusado não ativa nada; reembolso/chargeback marca o pedido sem renovar.

## Trocar preço e produtos (painel admin)

1. Na Vercel, em Settings → Environment Variables, crie `ADMIN_TOKEN` com um valor longo e aleatório escolhido por você (nunca envie esse valor pelo chat) e faça um novo deploy.
2. Abra `https://SEU-DOMINIO/admin.html`, cole o token e gerencie os produtos: nome, slug, categoria (inclui Keys de Jogos), preço em reais (vazio = sob consulta), cobrança, estoque (vazio = não controlar; 0 = esgotado no site), ordem, ativo/inativo e compra pelo site.
3. Sem `ADMIN_TOKEN` configurado, o painel avisa que ainda não foi ativado e nada pode ser alterado por ele.

O checkout sempre usa o preço do banco. O catálogo reserva em `lib/fallback-products.js` e o texto do site só servem de exibição quando o banco não responde; mantenha o preço igual ao do banco para não confundir.

## Ticket automático no Discord (bot da loja)

1. Aplique `supabase/migration-ticket-bot.sql` no SQL Editor do Supabase (colunas da fila em `orders`).
2. Na Vercel, crie `BOT_API_TOKEN` com um valor longo escolhido por você e faça novo deploy.
3. Hospede o bot da loja no servidor Theus Systems com o mesmo `BOT_API_TOKEN` e `SITE_API_URL` apontando para este site (passo a passo no README do bot).

Com o bot online, cada pedido por ticket do site vira um canal privado de compra/suporte já com o resumo escrito. Sem o bot, o cliente usa o resumo copiável e o link do Discord, como antes. O assistente de dúvidas do site (`assets/assistant.js`) responde pela base fixa da loja e oferece ticket de suporte quando não sabe.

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
