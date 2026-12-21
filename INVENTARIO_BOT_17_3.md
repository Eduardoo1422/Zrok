# INVENTÁRIO — Missão 17.3 (Etapa 1: preservação)

**Data:** 16/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Branch:** `fix/missao-9-licencas-e-estabilidade`
**HEAD:** `afdbb71c33265b4cbf65caceafdfc547e5a8a9f5`

---

## 1. Regras respeitadas

- Nenhuma alteração foi feita nesta etapa (somente inventário/consulta).
- Regra geral da missão: sem `git reset --hard`, sem `git clean`, sem commit/push/merge/deploy, sem publicação de IPA, sem alteração de credenciais.

## 2. Estado do repositório

| Item | Valor |
|---|---|
| Alterações rastreadas (modified) | 43 |
| Alterações não rastreadas | 52 |
| Total de alterações | 95 (43 + 52) |
| Deleções | 0 |
| HEAD | `afdbb71c33265b4cbf65caceafdfc547e5a8a9f5` |
| Branch | `fix/missao-9-licencas-e-estabilidade` |

## 3. Backups existentes

Diretório: `/home/guest/Zrok-backups/`

- missao-8-20261210-144722
- missao-10-20261210
- missao-11-20261210, missao-11-20261210-b
- missao-13-20261210
- missao-14-20261211
- missao-15-20261211, missao-15-20261211-final
- missao-16-20261211, missao-16-20261211-v2, missao-16-20261213
- missao-17-1-20261216, missao-17-20261213, missao-17-20261213-final
- missao-17-2-20261216

## 4. Bot Telegram — arquivos identificados

| Arquivo | Papel |
|---|---|
| `backend/src/bot/bot.ts` | Inicialização do Telegraf, middleware de admin (allowlist + rate limit), handlers de comandos/callbacks/menus, text input para busca por UUID |
| `backend/src/tests/bot.test.ts` | Testes do bot (Telegraf mockado, db mockado, LicenseService espiado) |
| `backend/src/app.ts` | Chama `initBot()` em `startBackgroundTasks()` após o listen |
| `backend/src/config/index.ts` | Schema zod das variáveis de ambiente (`TELEGRAM_BOT_TOKEN` opcional, `TELEGRAM_ADMIN_IDS` opcional) |

## 5. Processos

Nenhum processo do bot (node/npm) em execução no momento da inventário.

## 6. Variáveis de ambiente (`backend/.env`)

Variáveis presentes: `DATABASE_URL`, `DIRECT_URL`, `API_PORT`, `JWT_SECRET`.

**Faltam:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_IDS`.

Consequência: `initBot()` não cria o bot (`Telegram bot disabled: TELEGRAM_BOT_TOKEN not configured`). O bot real não inicia no ambiente atual.

## 7. Banco / Supabase (diagnóstico parcial desta etapa)

- `DATABASE_URL`/`DIRECT_URL` atuais em `.env` apontam para `localhost:5432`; conexão TCP na porta 5432 funciona (`DB_CONNECT_OK` via Prisma).
- O erro registrado (`Can't reach database server at aws-1-ca-central-1.pooler.supabase.com:5432`) corresponde a uma URL de pooler em `.env.bak` / relatórios anteriores. O hostname `aws-1-ca-central-1.pooler.supabase.com` hoje **resolve** (DNS) e a porta 5432 está aberta; a verificação completa (auth/db/tenant) não é possível sem credenciais do projeto Supabase.

## 8. Referências de continuidade

- `RELATORIO_MISSAO_17.md`, `CONTINUIDADE_MISSAO_17.md`
- `RELATORIO_MISSAO_17_1.md`, `CONTINUIDADE_MISSAO_17_1.md`
- `RELATORIO_MISSAO_17_2.md`, `CONTINUIDADE_MISSAO_17_2.md`
- `RELATORIO_CONTRATO_CATALOGO_17_2.md`

## 9. Situação encontrada (resumo)

- O bot Telegram existe em `backend/src/bot/bot.ts` com menus inline e callbacks; está coberto por testes mockados (`bot.test.ts`).
- Nenhum token de bot configurado → o bot real não inicia.
- Banco local (localhost) está acessível; Supabase não verificável a partir das credenciais disponíveis.
- O código do bot ainda não cobre: busca por ID (menu + texto) e renovação/rotate de chave com confirmação.
