# RELATÓRIO DE AUDITORIA — BOT TELEGRAM (Missão 17)

**Data:** 13/12/2026
**Escopo:** `/home/guest/Zrok-primeira-versão/backend/src/bot/bot.ts` (era 168 linhas; agora 268)
**Biblioteca:** Telegraf **4.12.2** (`backend/package.json`)
**Inicialização:** `app.ts:51-67` → `startServer()` chama `initBot()` dentro de `try/catch`; no-op se `TELEGRAM_BOT_TOKEN` ausente; **não inicia sob Jest** (`JEST_WORKER_ID`).

---

## 1. Estado anterior (auditoria inicial)

- **Nenhum teste cobria o bot** — `jest.config.js` excluía `src/bot/**` da cobertura e `src/tests/` só definia env vars.
- Botão-operado via `Markup.inlineKeyboard` + `bot.action(...)` — já era orientado a botões (sem `/createkey`).
- Allowlist `TELEGRAM_ADMIN_IDS` aplicada por `adminMiddleware` em **todos** os handlers (autorização no callback, não só escondendo botões).

## 2. Problemas confirmados por teste antes da correção

| # | Problema | Evidência | Impacto |
|---|---|---|---|
| 1 | **`MarkdownV2` malformado** na mensagem de key gerada: parênteses e pontos não escapados (`(tap to copy)`, `2.0` etc.) | teste `resultado gerado usa parse_mode seguro` **falhou** | O Telegram rejeitaria a mensagem (400 *can't parse entities*): **a key era criada no banco e o admin não via a resposta** |
| 2 | Callback de duração inválida respondia com **silêncio total** (`if (!dur) return;`) | teste `callback de duração inválida é respondido` **falhou** | Botão preso em "carregamento" para sempre |
| 3 | Handlers de leitura (`menu_users`, `user_view`, `menu_stats`, `menu_logs`) sem `try/catch` | leitura de código | Falha de banco → erro não tratado, tela travada |
| 4 | Sem `bot.catch` global | leitura de código | Callback expirado/mensagem repetida → exceção sem tratamento |
| 5 | Sem `answerCbQuery` na maioria dos handlers | leitura de código | Spinner pendurado no Telegram |
| 6 | Sem paginação (`take: 20` fixo) | leitura de código | Mais de 20 licenças → inacessíveis |
| 7 | Sem rate limiting | leitura de código | Ausência de defesa em profundidade |
| 8 | Leituras diretas no Prisma (`db.licenseKey.findMany` etc.) fora dos services | leitura de código | Acesso a dados fora da fonte central de verdade |
| 9 | **Zero testes** do bot | `jest.config` + `src/tests/` | Nenhuma garantia de comportamento |

## 3. Correções implementadas (Etapa 6)

| # | Correção | Como |
|---|---|---|
| 1 | **HTML seguro** no lugar de MarkdownV2 | helper `escapeHtml()` + `parse_mode: 'HTML'` com `<code>` |
| 2 | Duração inválida responde | `answerCbQuery('Invalid duration selected.', { show_alert: true })` |
| 3 | Erros tratados em todo handler | wrapper `guard()` → `answerCbQuery` + mensagem com botão **◀️ Back** |
| 4 | Erros globais | `bot.catch()` — ignora *message is not modified*, responde o resto |
| 5 | Todo callback responde | `answer()` (try/catch próprio) chamado nos handlers |
| 6 | Paginação | `USERS_PAGE_SIZE = 8`, botões ◀️ Prev / ▶️ Next (`users_p<N>`), cabeçalho `page X/Y` |
| 7 | Rate limiting por usuário | 30 ações/min por `user_id` (in-memory), dentro do `adminMiddleware` |
| 8 | Leituras centralizadas | novos métodos em `LicenseService`: `listLicenses`, `countLicenses`, `getLicenseById`, `getUsageStats` |
| 9 | Testes | **`src/tests/bot.test.ts` — 31 testes** (antes: 0) |

O bot continua **orientado a botões**: menu inicial → durações/geração, usuários → detalhe → suspender/reativar/revogar (com **confirmação**), analytics, atividade, e **◀️ Back/Cancel** em todos os fluxos. Nenhum comando administrativo por texto.

## 4. Segurança (Etapa 6.3)

| Verificação | Resultado | Evidência |
|---|---|---|
| Allowlist de administradores | **APROVADO** | `adminMiddleware` compara `ctx.from.id` com `config.telegramAdminIds` em **todos** os handlers |
| Autorização **em cada callback** (não só escondendo botões) | **APROVADO** | teste "usuário não autorizado NÃO executa callbacks" — chamada direta a `menu_gen` por estranho → `ACCESS DENIED` |
| Allowlist vazia nega a todos | **APROVADO** | teste dedicado |
| Proteção contra callbacks forjados | **APROVADO** | mesmo mecanismo: todo `bot.action` exige `adminMiddleware` |
| Rate limiting | **APROVADO** | 30/min por usuário; teste excede o limite e espera `429`-like com alerta |
| Confirmação de operação irreversível | **APROVADO** | revogação exige `user_revoke_ask` → **Confirm/Cancel**; teste garante que `revoke` **não** é chamado antes da confirmação |
| Proteção contra execução duplicada | **PARCIAL** | `LicenseService.revoke` é idempotente (grava `REVOKED` de novo); clique duplo não causa dano, mas gera `AuditLog` extra |
| Validação de parâmetros | **PARCIAL** | duração inválida tratada; IDs recebidos do callback passam direto ao service (que valida existência/status) |
| Tratamento seguro de exceções | **APROVADO** | `guard()` + `bot.catch()`; testes "erro na listagem" e "erro no detalhe" |
| Rate limit distribuído (multi-instância) | **PENDENTE** | in-memory por processo (mesma limitação já documentada do backend) |
| Testes com token real / mensagens a usuários reais | **NÃO APLICÁVEL** | sem `TELEGRAM_BOT_TOKEN` de teste — **nenhuma mensagem real foi enviada**; testes usam Telegraf mockado |

## 5. Testes executados

`npx jest src/tests/bot.test.ts` → **31/31 APROVADO**, cobrindo:
inicialização/registro de handlers; autorização (4 casos); geração de keys (parâmetros, expiração, duração inválida, falha de service, parse_mode seguro); lista/detalhe/ciclo de vida (listar, vazio, detalhe, status, confirmação, cancelar, suspender, reativar); métricas e atividade; navegação (nunca preso); rate limit (2); paginação (3); falhas de serviço (2).

## 6. Pendências do bot

| Item | Classificação |
|---|---|
| Execução real com token (menus manuais) | **PENDENTE** — exige token/ambiente de teste; não executado |
| Busca/filtro de licenças e paginação por offset no service | **PARCIAL** — paginação implementada; busca por texto não existe |
| Listagem de logs via service (hoje `db.auditLog` direto) | **PENDENTE** — não há `AuditService` no projeto |
| Suspender/reativar **todas** as licenças (`pauseAll`/`resumeAll`, já existentes no service) | **PENDENTE** — não há botão para elas |
| Rate limit persistido (Redis etc.) | **PENDENTE** |
