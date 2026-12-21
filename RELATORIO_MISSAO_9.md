# RELATORIO_MISSAO_9 — Correção dos Problemas Críticos do Zrok External

Data: 2026-12-10
Diretório: `/home/guest/Zrok-primeira-versão`
Branch: `fix/missao-9-licencas-e-estabilidade` (partida de `afdbb71`, sem commits)
Backup de referência: `/home/guest/Zrok-backups/missao-8-20261210-144722/`

Marcações: **PROBLEMA CONFIRMADO** · **CORREÇÃO IMPLEMENTADA** · **TESTE APROVADO** · **INTEGRAÇÃO REAL NÃO COMPROVADA** · **RECOMENDAÇÃO**

---

## 1. Resumo das correções

| # | Problema (Missão 7) | Correção | Status |
|---|---|---|---|
| 1 | Backend retornava **401 genérico** para todos os erros de licença; iOS apagava a chave em qualquer 401/403 (inclusive *device limit*) | Contrato tipado de erros com códigos estáveis (`licenseErrors.ts`), status HTTP distintos por causa, e iOS passou a decidir **somente pelo campo `code`** | **CORREÇÃO IMPLEMENTADA** (backend testada; iOS **INTEGRAÇÃO REAL NÃO COMPROVADA**) |
| 2 | `NODE_ENV=test` em produção impediria o `app.listen` silenciosamente | Guarda mudada para `JEST_WORKER_ID`; servidor, bot e tarefas separados em funções; falha do bot não derruba a API | **CORREÇÃO IMPLEMENTADA** |
| 3 | Rate limit por instância, sem `Retry-After`, bucket único podendo bloquear dashboard legítimo | Limitador reescrito em fábrica: buckets separados leitura/escrita, `Retry-After`, `code: RATE_LIMITED`, teto de memória (10k chaves) | **CORREÇÃO IMPLEMENTADA** (limitação distribuída documentada como pendência) |
| 4 | **Zero testes de rota** para `check-availability`, `migrate`, `rotate` | 18 testes HTTP (auth, não-admin, parâmetros inválidos, inexistente, conflito de estado, happy path, rate limit) + 7 testes do contrato de validação | **TESTE APROVADO** (137/137) |
| 5 | Conta Keychain `rawSecret`→`licenseKey` sem migração; `ZrokKeyIdentifier` órfão | Análise completa: **sem usuários existentes → nenhuma migração necessária**; nenhum código Swift restante referencia o identificador antigo (nenhuma remoção necessária) | **PROBLEMA CONFIRMADO como não aplicável** — nenhuma alteração (evitou mudança desnecessária) |
| 6 | `cleanupInactiveBackups` sem chamadores | Verificado: sem referências, sem chamada dinâmica possível, sem rotina equivalente; consta como tarefa **TF-PATCH-06** no `PLANO_DE_EXECUCAO.md` → **preservado e documentado** | **Decisão: preservar** (conforme missão: não remover sem segurança) |

---

## 2. Arquivos modificados pela Missão 9

**Backend (6):**

| Arquivo | Mudança |
|---|---|
| `backend/src/utils/licenseErrors.ts` | **NOVO** — tipo `LicenseErrorCode`, classe `LicenseError`, mapeamento HTTP e forma JSON do contrato |
| `backend/src/services/license.service.ts` | `validateLicense` agora lança `LicenseError` com código estável (mensagens originais preservadas) |
| `backend/src/controllers/api.controller.ts` | `validate` mapeia `LicenseError`→status correto, guarda de corpo ausente (400 `INVALID_REQUEST`) e catch-all→500 `INTERNAL_ERROR` (arquivo estava **limpo** antes — 22º modificado) |
| `backend/src/app.ts` | Guarda `JEST_WORKER_ID`, `startServer()`/`startBackgroundTasks()` separados, erros do bot isolados |
| `backend/src/middleware/rateLimit.ts` | Reescrito com fábrica compartilhada (ver §6) |
| `backend/src/tests/license.test.ts` | +25 testes (ver §8) |

**iOS (3):**

| Arquivo | Mudança |
|---|---|
| `ThreeOneOSFive/App.swift` | Enum com `.deviceLimit`; `LicenseValidationService` decide por `code` (nunca por mensagem); banner "Device Limit Reached"; reset de estados em todos os caminhos |
| `ThreeOneOSFive/Zrok/ZrokKeyAuthView.swift` | Mensagens da tela de ativação por `code` (10 casos + fallback) |
| `ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift` | Só códigos explícitos de invalidação apagam a sessão; comentários atualizados |

**Nenhum outro arquivo foi alterado.** Os 21 arquivos modificados da Missão 8 permanecem (8 deles também receberam estas mudanças).

---

## 3. Contrato final de licença

Módulo fonte: `backend/src/utils/licenseErrors.ts`. O iOS decide **exclusivamente** pelo campo `code`; `error` é apenas texto para a interface.

| Causa | HTTP | `code` | iOS (`LicenseValidationService`) | Sessão/chave |
|---|---|---|---|---|
| Licença válida | 200 | — (`status: "ACTIVE"`) | `.active` | mantida |
| Licença pausada | 403 | `LICENSE_PAUSED` | `.paused` (banner) | **mantida** |
| Licença revogada | 403 | `LICENSE_REVOKED` | `.revoked` | **apagada** + reativação |
| Licença expirada | 403 | `LICENSE_EXPIRED` | `.expired` | **apagada** + renovação |
| Limite de dispositivos | **409** | `DEVICE_LIMIT_REACHED` | `.deviceLimit` (banner) | **mantida** (nunca é revogação) |
| Chave inválida | 401 | `LICENSE_INVALID` | `.revoked` (ativação) | apagada |
| Licença inativa | 403 | `LICENSE_INACTIVE` | mensagem (ativação) | mantida |
| Corpo ausente/inválido | 400 | `INVALID_REQUEST` | mensagem | mantida |
| Rate limit | 429 | `RATE_LIMITED` | mensagem/espera | mantida |
| Erro interno | **500** | `INTERNAL_ERROR` | `.networkError` | **mantida** |
| Falha de rede/timeout | — | — | `.networkError` | **mantida** |

**Exemplos de resposta (sem dados sensíveis):**

```json
// 200 — válida
{ "licenseId": "…", "status": "ACTIVE", "expiresAt": "…", "username": null, "needsUsername": true, "usernameToken": "…" }

// 403 — pausada
{ "error": "License paused", "code": "LICENSE_PAUSED" }

// 409 — limite de dispositivos (licença continua válida)
{ "error": "Device limit reached", "code": "DEVICE_LIMIT_REACHED" }

// 401 — chave inválida
{ "error": "Invalid license", "code": "LICENSE_INVALID" }

// 500 — falha inesperada (antes: 401!)
{ "error": "Internal error", "code": "INTERNAL_ERROR" }

// 429 — rate limit
{ "error": "Too many requests, please try again later.", "code": "RATE_LIMITED" }
```

**Regras da missão atendidas:**
1. ✅ Device limit ≠ revogação (409 + estado próprio + sem `deleteSecret`).
2. ✅ Erro de rede não apaga a chave (`.networkError` preserva).
3. ✅ Erro interno (500) não apaga a chave.
4. ✅ Pausada preserva sessão e bloqueia recursos (banner existente mantido).
5. ✅ Revogada invalida sessão e pede nova ativação.
6. ✅ Expirada = expiração (não é tratada como rede).
7. ✅ Chave inválida → mensagem clara e previsível por `code`.
8. ✅ **Nenhuma decisão por comparação de string de mensagem** — apenas `code`.

---

## 4. Alterações no Keychain

- **Nenhuma alteração de código** (Etapa 2): conta `licenseKey` já é consistente em `save/load/delete`; **sem usuários existentes** → migração `rawSecret` seria complexidade inútil (autorizado pela missão).
- `rawSecret`/`ZrokKeyIdentifier`: **zero referências em Swift** (resíduo apenas em `UserDefaults` de instalações inexistentes; no backend/web `rawSecret` é campo do contrato da API com o painel — não é órfão).
- Quem apaga a chave agora: **somente** códigos `LICENSE_INVALID`/`LICENSE_REVOKED`/`LICENSE_EXPIRED` (3 pontos: revalidação, tela de ativação, download de patch) — antes eram 6 pontos com 401/403 genérico.

## 5. Alterações na inicialização do backend

- Guarda: `NODE_ENV !== 'test'` → **`JEST_WORKER_ID`** (só o runner de testes real impede o listen). `NODE_ENV=test` mal configurado em produção **não derruba mais o servidor silenciosamente**.
- `startServer()` e `startBackgroundTasks()` separados; `initBot()` com try/catch (falha do bot não afeta a API; bot já é opcional e loga quando sem token).
- Configurações obrigatórias: `config/index.ts` (zod) **já falha explicitamente** sem `DATABASE_URL`, `JWT_SECRET` (<32) ou `ZROK_HMAC_SECRET` (<32) — verificado, sem alteração necessária.
- Scripts verificados: `dev` (ts-node-dev), `start` (dist), `test` (jest) — todos corretos com a nova guarda.

## 6. Alterações no rate limiting

- Fábrica `createRateLimiter` (remove duplicação dos dois middlewares).
- Buckets separados **leitura (GET/HEAD/OPTIONS) vs escrita**: admin agora permite **120 leituras/min e 30 escritas/min por IP** — carregamento de dashboard não consome mais o orçamento de mutações (risco de bloqueio legítimo reduzido).
- `Retry-After` (segundos) + `code: RATE_LIMITED` no 429.
- **Teto de memória**: máx. 10.000 chaves por mapa, evicção de expiradas e depois da mais antiga (evita crescimento sem limite por inundação de IPs).
- `validateRateLimiter` mantido em **20/min** (comportamento dos testes 15 preservado); timers continuam com `.unref()`.
- Identificação por `req.ip` (com `trust proxy 1` no app → IP real atrás do proxy do Render) ✓.
- **PENDÊNCIA DOCUMENTADA (Etapa 5):** limite é **por instância** — com múltiplas instâncias Render cada uma conta separadamente (contorno possível). Exige infraestrutura compartilhada (Redis) — **não autorizada nesta missão**.

## 7. Testes administrativos adicionados

Suíte `Admin License Routes — HTTP contract (Supertest + JWT)` em `license.test.ts` (18 testes):

| Rota | Cobre |
|---|---|
| `POST /admin/license/check-availability` | 401 sem token · 403 não-admin · 200 existente/livre · 400 sem key · erro interno (mock `jest.spyOn` — **não é integração real**) |
| `POST /admin/license/:id/migrate` | 401 · 403 · 400 inexistente · 400 id inválido · 400 não-legacy · 400 status REVOKED · **200 happy path** (troca de fingerprint verificada no banco) |
| `POST /admin/license/:id/rotate` | 401 · 403 · 400 inexistente · 400 REVOKED · **200 happy path** (keyHash novo verificado) |
| rate limit | 429 + `RATE_LIMITED` + `Retry-After` após exceder orçamento |

Todos os demais usam **PostgreSQL local real** (mesmo padrão das Missões 3–4; `beforeEach` limpa as tabelas) — marcados como **integração com banco local**, não com produção.

## 8. Testes executados e resultados

| Verificação | Comando | Resultado |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **0 erros** |
| Prisma schema | `npx prisma validate` | **válido** |
| Suíte completa | `npm test` | **137/137 APROVADOS, 9 suítes, 0 falhas** (eram 112 → **+25 novos**) |
| Testes reprovados | — | **0** (nenhum desativado ou contornado) |
| Testes **não** executados | Compilação iOS · app em dispositivo · integração ponta a ponta com staging · bot Telegram | **Motivo:** ambiente Linux sem Xcode/Swift (`swiftc`/`xcodebuild` ausentes); sem dispositivo; sem ambiente de staging — **INTEGRAÇÃO REAL NÃO COMPROVADA** |

## 9. Riscos restantes

1. **ALTO — iOS não compilado:** alterações Swift revisadas manualmente (sintaxe, chaves, contratos) mas **sem compilador** — erro de compilação só aparecerá no Xcode.
2. **MÉDIO — Integração iOS↔backend não testada ponta a ponta** (códigos novos batem por inspeção, não por execução).
3. **MÉDIO — Rate limit por instância** (ver §6).
4. **BAIXO — Erros internos das rotas admin retornam 400** (padrão existente dos controllers; ideal seria 500 tipado como no `validate`) — não alterado para não ampliar escopo.
5. **BAIXO — 401/403 sem `code` no download de patch** → tratado conservadoramente como `.serverError(status)` (preserva sessão, mensagem "Erro no servidor (código 401)" pode confundir).
6. **BAIXO — `LICENSE_INACTIVE`** preserva sessão sem UX própria (pode precisar de estado dedicado).
7. **BAIXO — `cleanupInactiveBackups`** segue sem chamadores (TF-PATCH-06 pendente no plano).

## 10. Funcionalidades ainda não comprovadas em integração real

- Revalidação no launch do iOS, banners (pausado/device-limit), troca de licença e logout em dispositivo físico.
- Comportamento do contrato novo entre app e backend em produção/staging.
- Escalonamento com múltiplas instâncias (rate limit).
- Bot Telegram (não inicializado em testes, por desenho).

## 11. Estado final do Git

| Item | Valor |
|---|---|
| Branch atual | `fix/missao-9-licencas-e-estabilidade` @ `afdbb71` |
| Branch `main` | `afdbb71` (inalterada) |
| Branch de segurança | `backup/pre-missao-8-2026-12-10` @ `afdbb71` (íntegra) |
| Modificados | **22** (21 originais + `api.controller.ts`) — `1913 inserções, 258 remoções` |
| Não rastreados | **9** (8 anteriores + `backend/src/utils/licenseErrors.ts`) |
| Commits/push/deploy | **NENHUM** |
| Backup Missão 8 | SHA-256 **7/7 SUCESSO** (revalidado) |
| Credenciais no código | **Nenhuma** (varredura das linhas novas) |

## 12. Recomendações para a Missão 10

1. **Compilar no Xcode** e testar em dispositivo: ativação, revalidação com cada `code`, banners, logout/switch de licença.
2. **Teste ponta a ponta** backend+iOS (staging conforme plano da Missão 6).
3. Integrar **ou** remover `cleanupInactiveBackups` (TF-PATCH-06) — decisão humana.
4. Padronizar **500 tipado** nos controllers admin (reaproveitar `LicenseError`).
5. Avaliar **Redis** para rate limit quando houver mais de uma instância Render.
6. Localizar textos PT hardcoded do `ZrokPublishedTabsView` (fora do escopo desta missão).
7. Antes de push: commits por cluster conforme §3 da Missão 7 (A → B+E → C → D), com `npm test` entre grupos.

---

*Missão 9 concluída: correções implementadas e testadas no backend (137/137), contrato tipado backend↔iOS sem decisões por string de erro, nenhuma funcionalidade anterior removida, nenhum commit/push/deploy.*
