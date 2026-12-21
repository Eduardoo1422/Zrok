# MATRIZ DE TESTES — Bot Telegram (Missão 17.3)

**Data:** 16/12/2026
**Backend de testes:** `/home/guest/Zrok-primeira-versão/backend`
**Categorias:** A = unitários (Telegraf mockado, db e LicenseService mockados/espiados); B = integração (PostgreSQL local real, services reais); C = infraestrutura real (Telegram real, banco/operador) — **PENDENTE**.

## Itens da Etapa 7 e cobertura

| # | Item | Teste(s) | Arquivo | Categoria | Status |
|---|---|---|---|---|---|
| 1 | Inicialização do bot | registra comando /start e todos os callbacks do menu | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 2 | Autenticação de administradores | autorização (allowlist de admins) | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 3 | Usuário não autorizado | /start de usuário não autorizado; usuário não autorizado NÃO executa callbacks | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 4 | Menu principal | /start de admin recebe o menu principal com botões | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 5 | Navegação e callbacks | lista/detalhe/paginação/menu_home/analytics/activity | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 6 | Criação de licença | gen_1d cria a licença...; duração em horas | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 7 | Consulta de licença | detalhe da licença oferece suspend/revoke conforme status | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 8 | Busca | menu_search registrado; texto com UUID mostra detalhes; texto não-UUID ignorado | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 9 | Pausa | suspender e reativar chamam o service | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 10 | Reativação | suspender e reativar chamam o service | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 11 | Revogação | revogação exige confirmação; confirmação chama o service | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 12 | Renovação | confirmação de rotate exige confirmação; confirmação chama o service e mostra a nova key uma única vez | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 13 | Erros do banco | erro na listagem; erro no detalhe da licença; falha do service (create) | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 14 | Callbacks expirados | callback expirado (editMessageText falha) | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 15 | Operações duplicadas | bloqueia usuário admin acima do limite; licença revogada não oferece revogar; licença revogada não oferece Rotate | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 16 | Falhas do Telegram | bot.catch responde a erro global | `src/tests/bot.test.ts` | A | CONCLUÍDO |
| 17 | Sessões administrativas independentes | usuário não autorizado NÃO executa callbacks; allowlist vazia nega a todos | `src/tests/bot.test.ts` | A | CONCLUÍDO |

## Cobertura por arquivo

| Arquivo | Testes | Categoria |
|---|---|---|
| `src/tests/bot.test.ts` | 40 | A (unitário: Telegraf mockado; db e LicenseService mockados/espiados) |
| `src/tests/key_contract.test.ts` | 22 | B (integração real: PostgreSQL local, services reais) |
| `src/tests/license.test.ts` | 80 | B (integração real: PostgreSQL local, services reais) |

## Pendências (categoria C)

- **Telegram real** (token, polling, botões reais no Telegram): PENDENTE — sem `TELEGRAM_BOT_TOKEN` no ambiente.
- Inicialização real com token: PENDENTE no ambiente (o token não está configurado); coberto apenas no mock.
- Interação real (Etapa 8): PENDENTE.

## Resultado da suíte

- `backend: npm test` → **239/239** (18 suites), incluindo `bot.test.ts` com **40/40**.
- `backend: npx tsc --noEmit` → OK.
