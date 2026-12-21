# MATRIZ DE TESTES — Bot Telegram e Backend (Missão 17.5)

**Data:** 16/12/2026
**Ambiente:** `/home/guest/Zrok-primeira-versão/backend`

---

## 1. Suíte de testes automatizados (`npm test`)

- **Total de suítes:** 18
- **Total de testes:** 239 passed / 239 total
- **Suíte do bot (`bot.test.ts`):** 40 / 40 passed (Telegraf mockado, db mockado, LicenseService espiado).
- **TypeScript (`npx tsc --noEmit`):** OK (exit 0).

## 2. Diferenciação de testes

| Categoria | Descrição | Status na Missão 17.5 |
|---|---|---|
| **A. Testes com mocks** | `bot.test.ts` (40 testes cobrindo handlers, allowlist, rate limit, busca por ID, rotate, erros, paginations) | Aprovados (40/40) |
| **B. Testes de integração real (banco local)** | `key_contract.test.ts`, `license.test.ts`, `catalog_states.test.ts`, etc. | Aprovados (239/239 total) |
| **C. Testes de infraestrutura real (Telegram / Supabase)** | Conexão real com a API do Telegram (`getMe`) e banco PostgreSQL local | Confirmada a autenticação real com Telegram (`KeysZrokBot`) e conexão real com o PostgreSQL local (2 registros, 3 migrations) |

## 3. Teste funcional real com o Telegram (parcial)

- **Autenticação (`getMe`):** Aprovada (bot reconhecido como `KeysZrokBot`).
- **Comandos / Interação:** PENDENTE porque `TELEGRAM_ADMIN_IDS` não está configurada (allowlist vazia no `.env`), o que bloqueia o acesso de qualquer usuário ao bot.
