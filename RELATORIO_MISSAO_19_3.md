# RELATÓRIO — MISSÃO 19.3: CORREÇÃO DA ATIVAÇÃO DE LICENÇAS PONTA A PONTA

**Data:** 2026-12-18
**Diretório:** `/home/guest/Zrok-primeira-versão`
**Branch / HEAD:** `build/missao-19-ipa` @ `93c4e66abddb511565b33e4bd1f919672fd0d394` (inalterado — nenhum commit/push)
**Classificação final:** **B** — correção completa e validada localmente; produção e IPA pendentes de autorização

---

## 1. Objetivo

Eliminar o erro `Invalid prismaTx.licenseKey.findUnique()` / `keyIdentifier: undefined` na ativação de licenças Zrok External (Telegram → Backend → PostgreSQL → iOS) e deixar de expor detalhes internos do backend na interface do app.

## 2. Preservação (etapa 1)

- Inventário Git antes de qualquer modificação: 4 arquivos modificados (relatórios da Missão 19) + 5 não rastreados (relatórios 19.1/19.2). Branch `fix/missao-9-licencas-e-estabilidade` intacta em `afdbb71`.
- Backup em `/home/guest/Zrok-backups/missao-19-3-20261218/`: **11 arquivos** (`license.service.ts/js`, `api.routes.ts/js`, `licenseErrors.ts`, `validation.ts`, `App.swift`, `ZrokKeyAuthView.swift`, `api.controller.ts`, `key_contract.test.ts`, `ZrokRegisterUsernameView.swift`) + `SHA256SUMS` verificado **11/11 OK**.
- Nenhum `git reset --hard`, `git clean`, descarte de alterações, sobrescrita de backup, commit ou push. `.env` não exibido/alterado. Nenhuma funcionalidade não relacionada modificada.

## 3. Causa-raiz

O backend **em produção** (`zrok-api.onrender.com`) roda o commit antigo `354ce23` com assinatura `validateLicense(keyIdentifier, rawSecret, deviceIdentifier)`, enquanto o iOS envia `{key, deviceIdentifier}` → `findUnique({ where: { keyIdentifier: undefined } })` → o controller antigo devolvia `e.message` cru (stack do Prisma) como 401 → o iOS antigo ecoava na tela. Detalhamento completo e evidências (sondas ao payload antigo/novo, divergência de banco, segundo poller) em **`DIAGNOSTICO_VALIDACAO_LICENSE_19_3.md`**.

## 4. Correções implementadas

| # | Arquivo | Alteração |
|---|---|---|
| 1 | `backend/src/services/license.service.ts` | **Guarda centralizada** em `validateLicense()`: `key` e `deviceIdentifier` precisam ser `string` não-vazia (com `trim()`) **antes de qualquer consulta Prisma** → `LicenseError('INVALID_REQUEST')`. `findUnique()` jamais recebe identificador indefinido — garantia no serviço, mesmo fora do controller. |
| 2 | `backend/src/controllers/api.controller.ts` | `registerUsername`: erros de negócio da whitelist (`KNOWN_REGISTER_ERRORS`, 11 mensagens) → 400 legível; `LicenseError` → status/código tipados; resto → `500 { error: 'Internal error', code: 'INTERNAL_ERROR' }` com log no servidor. **Nunca mais `e.message` cru.** |
| 3 | `backend/src/controllers/api.controller.ts` | `download`: o antigo `401 { error: e.message }` (vazava I/O, Prisma etc.) → `LicenseError` tipado ou `500 INTERNAL_ERROR` (o iOS trata 5xx como temporário e preserva a sessão). |
| 4 | `ThreeOneOSFive/Zrok/ZrokKeyAuthView.swift` | Branch `default` deixa de ecoar `message` cru do servidor: todo `code` conhecido já é tratado acima; corpo sem `code` (ex.: stack do Prisma legado) ou código desconhecido → mensagem genérica com HTTP status. Variável `message` não utilizada removida. |
| 5 | `ThreeOneOSFive/Zrok/ZrokRegisterUsernameView.swift` | Exibe `json["error"]` apenas quando é texto de negócio (`code == nil`/`INVALID_REQUEST` e sem `\n`, `prisma`, `invocation`); caso contrário mensagem genérica. |
| 6 | `backend/src/tests/missao19_3_contract.test.ts` | **Novo** — 12 testes fixando: guard antes do Prisma (undefined/vazio/tipo errado), normalização por trim, 400 tipado no HTTP, 500 `INTERNAL_ERROR` sem vazamento em validate/register-username/download, whitelist de negócio, fluxo feliz preservado. |

**Formato da key mantido:** `ZROK-XXXX-YYYYY` (compatível com licenças existentes). Nenhuma migração para 5+5. `rawSecret` continua nunca armazenado em texto puro.

## 5. Validação executada

| Verificação | Resultado |
|---|---|
| `npm test` | ✅ **255/255** (243 anteriores + 12 novos) |
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` + paridade `dist/ == src/` (recompilação em diretório temporário + `diff -r`) | ✅ `PARIDADE_OK` |
| Endpoint real `POST /api/v1/license/validate` (localhost, `dist/`, PostgreSQL local) | ✅ **7/7 cenários** — inclui payload do iOS (200), payload antigo (400 `INVALID_REQUEST`), corpo vazio (400), key inexistente (401 `LICENSE_INVALID`), varredura de vazamento (nenhum) |
| Reinício | ✅ somente o PID 3982 encerrado; nova instância única **PID 6909**; health `{"status":"ok"}`; sem nova instância do bot (botão único) |

Detalhamento em **`VALIDACAO_IOS_BACKEND_19_3.md`**.

## 6. Descoberta relevante: segundo poller do bot em outro host

O log mostra `409: Conflict: terminated by other getUpdates request` — **pré-existente** (já ocorria antes do restart). Processos locais confirmam **uma única** instância. Mensagem `/start` enviada via API do Telegram foi entregue ao `@KeysZrokBot` mas **não** apareceu no log local → um segundo polling do mesmo token roda em **outro host** (provável backend de produção no Render). Enquanto isso durar, o bot local não recebe updates (a API local segue operante) e o usuário no Telegram conversa com a instância antiga. Nada foi feito a respeito — não é desta missão matar o poller externo.

## 7. Key de teste criada (não-destrutiva)

| Key | Origem | Observação |
|---|---|---|
| `ZROK-B3DA-PZRDX` | fluxo E2E desta missão (30 dias, 1 dispositivo, nota `missao-19-3-e2e`) | válida no banco local; pode ser ignorada ou removida pelo operador |
| `ZROK-AFKZ-NUY5L` | sonda de diagnóstico (nota `missao-19-3-diag`) | mesma condição |

Nenhuma licença real foi alterada ou revogada.

## 8. Pendências (aguardando autorização)

1. **Deploy no Render** (manual — sem `render.yaml`/workflow de deploy, confirmado em `AUDITORIA_MISSAO_6.md`) para a produção deixar de expor o stack trace. **Sem autorização.**
2. **Push dos commits** (nenhum feito desde a Missão 19). **Sem autorização.**
3. **Nova compilação IPA** — as correções Swift não valem no dispositivo do usuário sem build novo. Nenhum IPA gerado. **Sem autorização.**

## 9. Classificação

**B** — Bug corrigido em todas as camadas de código, com guarda defensiva no serviço, sanitização em duas rotas do controller e na interface iOS, 255 testes aprovados e validação ponta a ponta em ambiente real. **Não é A** porque: (a) produção ainda roda o código antigo (deploy manual pendente) e (b) o app do usuário não foi recompilado — logo, o erro continua visível no dispositivo até o deploy + novo IPA.

---
*Relatórios complementares:* `DIAGNOSTICO_VALIDACAO_LICENSE_19_3.md`, `VALIDACAO_IOS_BACKEND_19_3.md`.
