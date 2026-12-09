# INFRA-CHECK — Theus Systems (GitHub + Vercel)

Investigação **somente leitura** feita em 2026-12-09. Nenhum write, deploy ou
leitura de segredo foi feito. Contexto: usuário autorizou GitHub + Vercel +
Supabase no padrão Titans; Mercado Pago fica para depois (fora desta checagem,
assim como o Supabase).

## GitHub

- `github status`: **connected** (OAuth + MCP ok).
- `github accounts`: 1 conta, login `Matheus01891`, padrão, `needs_reauth: false`.
- `get_me` confirma a identidade `Matheus01891`.
- Repo alvo existe e é legível: **Matheus01891/Theus-Systems0**
  - público, branch padrão `main`, sem PRs abertos;
  - head de `main`: `5d3fcd8deb61b230e03ebaa0fa2a23221b5c2c30`
    (commit "Atualizar o index.html v2");
  - raiz contém **só `index.html`** (15.011 bytes, blob
    `37d1af88c3ded31fd4ba87813bf025e58d6716ee`);
  - campo homepage do repo aponta para `https://theus-systems0.vercel.app`
    (ver divergência na seção Vercel);
  - permissões do usuário no repo: admin/push/pull = true.
- **Ressalva importante:** como o repo é público, a leitura bem-sucedida NÃO
  prova que o Muse GitHub App tenha esse repo selecionado na instalação, nem
  que escrita funcione. Isso só se confirma na primeira escrita (cada
  `call-tool` de escrita pede aprovação nova). Se a primeira escrita falhar
  com acesso negado/não encontrado, o passo é o usuário selecionar
  `Theus-Systems0` na instalação do App — sem refazer OAuth.

### Ferramentas de escrita disponíveis (catálogo ao vivo: 46 tools)

Relevantes para publicar (nenhuma foi chamada):

| Tool | Obrigatórios | Opcionais úteis |
|---|---|---|
| `create_branch` | owner, repo, branch | from_branch (padrão: branch padrão) |
| `push_files` | owner, repo, branch, files[{path, content}], message | — |
| `create_or_update_file` | owner, repo, path, content, message, branch | sha (obrigatório se o arquivo já existe) |
| `create_pull_request` | owner, repo, title, head, base | body, draft |
| `merge_pull_request` | owner, repo, pullNumber | merge_method (merge/squash/rebase), expectedHeadSha |
| `delete_file` | owner, repo, path, message, branch | — (evitar; não é necessário) |
| `create_repository` | name | private, autoInit — **não usar**, o repo já existe |

Para upload de arquivos locais, o caminho correto é o CLI
`github push-files --owner ... --repo ... --branch ... --message ... --source-dir ... --paths-file ...`
(manifesto NUL-delimitado fora do source-dir), conforme
`references/snapshot-push.md`. Limites do snapshot: só UTF-8, até 2.000
arquivos e 16 MiB, **sem** deleções, binários, symlinks, modos de arquivo ou
histórico local. Arquivos de sync `*.muse-github-snapshot-sync.json` são
excluídos sempre. Se a loja tiver imagens/binários locais, eles **não** cabem
no snapshot — precisariam de URL externa ou outra rota combinada antes.

## Vercel

- `vercel status`: **connected**.
- `list_teams`: 1 time — "Matheus Santos' projects",
  slug `matheus-santos-projects-ce0a727e`,
  id `team_qyXffbEhVTqFMM7gITtYce94`.
- `list_projects` (time acima, limite 50): **1 projeto só** —
  `titans-studio` (`prj_DaeyiZLLTwgkWYEoftlP9LTx2Unj`, framework null,
  Node 24.x, último deploy de produção READY, domínios
  `titans-studio.vercel.app` etc.).
- Buscas `search=theus`, `search=fac-calc` e filtro `repo=Theus-Systems0`:
  **0 projetos**. `get_project` para `theus-systems0` e para
  `fac-calc-00-lider`: **404 not_found**. `list_deployments`
  `app=theus-systems0`: 0 deployments.
  - Ou seja: **não há projeto Theus/fac-calc neste time** — criar um novo não
    duplica nada aqui. A homepage cadastrada no GitHub
    (`theus-systems0.vercel.app`) e o site demo `fac-calc-00-lider.vercel.app`
    não correspondem a projetos visíveis nesta conta/time (podem ser de outra
    conta ou já removidos). Só dá para afirmar sobre o time conectado.
- `search_repo` (provider github, query `Theus-Systems0`) **encontrou** o repo
  `Matheus01891/Theus-Systems0` (mesmo id do GitHub, branch padrão `main`):
  a integração GitHub da Vercel enxerga o repo, então vincular projeto novo a
  ele deve funcionar.
- Pegadinha de schema encontrada: em `list_projects` o `limit` é **string**
  (`"20"`); em `list_deployments` é **number**. Passar o tipo errado retorna
  erro de validação (foi o único erro da investigação, já contornado).

### Ferramentas de escrita/deploy disponíveis (catálogo ao vivo: 176 tools)

Relevantes (nenhuma foi chamada; toda mudança pede aprovação própria):

| Tool | Obrigatórios | Resumo |
|---|---|---|
| `create_git_project` | repo, teamId | **Preferida**: cria (ou reusa) projeto vinculado ao repo Git, deploy automático a cada push. Opcionais: projectName (padrão: nome do repo em minúsculas), provider (`github`), rootDirectory, deploy (padrão true = cria deployment a partir da branch de produção; usar `false` para só vincular) |
| `create_project` | requestBody.name | Alternativa manual: requestBody aceita gitRepository{repo,type}, framework, rootDirectory, build/install/output commands, environmentVariables[{key,value,target}] |
| `create_deployment` | requestBody.name | requestBody aceita project, target (`production`/preview), gitSource, files, projectSettings. Builds são assíncronos: conferir estado/URL depois |
| `create_project_env` | idOrName, requestBody | requestBody = objeto ou lista de {key, value, type, target[]}; `upsert: "true"` atualiza em vez de duplicar |
| `edit_project_env` | idOrName, id, requestBody | requestBody: key/value/type (`encrypted`/`sensitive`/`plain`/`system`)/target/gitBranch |
| `update_project` | idOrName, requestBody | framework, rootDirectory, comandos, nodeVersion etc. |
| `add_project_domain` | idOrName, requestBody | Só se houver domínio próprio aprovado (compra de domínio é cobrada e exige aprovação explícita separada) |

Valores de variáveis de ambiente **não** foram lidos (`filter_project_envs`
com decrypt não foi chamado) e não devem ir para chat nem para este arquivo —
só os nomes. Supabase/Mercado Pago: valores entram depois, pelo fluxo seguro,
e exigem redeploy para valer.

## Bloqueios e incertezas exatas

1. **Escrita no GitHub não comprovada** (repo público; seleção do App
   desconhecida). Resolve-se na primeira escrita aprovada; se falhar, usuário
   seleciona o repo na instalação do Muse GitHub App.
2. **Nome do projeto Vercel a decidir**: padrão seria `theus-systems0`
   (nome do repo). Se quiserem `theus-systems`, passar `projectName`
   explicitamente no `create_git_project`. Isso define a URL
   `*.vercel.app` inicial.
3. **Sobrescrita do `index.html` antigo**: o snapshot local diverge do remoto
   e não há base de sync conhecida; pela regra do snapshot-push, isso pede
   intenção explícita de sobrescrever esse caminho (a autorização de publicar
   a loja nova cobre, mas registrar no PR).
4. **Binários locais** (se houver imagens na loja) não vão pelo snapshot
   UTF-8 — decidir rota antes do push.
5. **Limite de funções**: no Titans o plano gratuito impôs teto de 12
   funções `api/*`; o plano deste time não foi verificado aqui. Manter a loja
   em ≤12 arquivos em `api/` por segurança até confirmar.
6. Supabase e Mercado Pago fora do escopo desta checagem; checkout só liga
   depois das credenciais/webhook configurados pelo usuário.

## Plano seguro de publicação (preservando o index antigo)

1. Rechecar head de `main`, PRs abertos e projetos Vercel imediatamente antes
   de escrever (estado pode mudar).
2. `create_branch` a partir de `main` (ex.: `loja-theus-systems`).
3. Preservar o site atual de duas formas: o commit
   `5d3fcd8deb61b230e03ebaa0fa2a23221b5c2c30` já guarda o `index.html`
   antigo no histórico; além disso, incluir no snapshot uma cópia legada
   (ex.: `legacy/index-antigo.html`) com o conteúdo atual buscado desse SHA,
   antes de sobrescrever o `index.html` da raiz.
4. Snapshot via `github push-files` com manifesto explícito e revisado
   (sem `.env`, sem segredos, sem arquivos de sync; decidir se `docs/` e
   `tests/` entram no repo ou ficam só locais).
5. Vincular a Vercel **antes** do merge:
   `create_git_project` com repo `Matheus01891/Theus-Systems0`, teamId acima,
   `projectName` decidido e `deploy: false` (para não publicar o site antigo
   como produção). Assim o PR gera preview e o merge publica produção.
6. `create_pull_request` (head = branch nova, base = `main`), revisar o diff,
   `merge_pull_request` com `expectedHeadSha` conferido.
7. Conferir o deployment de produção (`list_deployments`/`get_deployment`):
   estado READY e URL retornada antes de anunciar como no ar; em erro, ver
   `list_deployment_events`/logs antes de tentar de novo.
8. Depois: criar Supabase, cadastrar env vars por nome via
   `create_project_env` (valores pelo fluxo seguro), redeploy
   (`create_deployment` target production ou novo commit) e só então ligar
   Mercado Pago.
