# AUDITORIA — Inicialização e Validação Real do Bot Telegram (Missão 17.5)

**Data:** 16/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Arquivos inspecionados:** `backend/.env`, `backend/src/config/index.ts`, `backend/src/app.ts`, `backend/src/bot/bot.ts`, `backend/dist/bot/bot.js` (build local, não rastreado)

---

## 1. Estado preservado (Etapa 0)

- Diretório: `/home/guest/Zrok-primeira-versão` (branch `fix/missao-9-licencas-e-estabilidade`, HEAD `afdbb71c33265b4cbf65caceafdfc547e5a8a9f5`).
- `git status --porcelain`: 101 alterações (43 modificadas, 58 não rastreadas), 0 deleções.
- Backup criado: `/home/guest/Zrok-backups/missao-17-5-20261216/` (estado, status, diff, não-rastreados, head, SHA256SUMS).

## 2. Auditoria das variáveis de ambiente (`backend/.env`)

| Variável | Existe | Vazia | Obrigatória | Módulo que a usa | Consequência da ausência |
|---|---|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | SIM | não | não (opcional) | `config` → `initBot` | Sem token o bot não inicia (`Telegram bot disabled`) |
| `TELEGRAM_ADMIN_IDS` | NÃO | sim | não (default `''`) | `config` → `adminMiddleware` | Allowlist vazia → todos bloqueados |
| `DATABASE_URL` | SIM | não | **sim** (z.string().url()) | Prisma (schema datasource) | Backend/Prisma falham ao conectar |
| `DIRECT_URL` | SIM | não | não (opcional no schema) | Prisma (`directUrl`) | Não bloqueia a conexão |
| `JWT_SECRET` | SIM | não | **sim** (min 32) | `config` → jsonwebtoken | Config loader lança ZodError |
| `ZROK_HMAC_SECRET` | **NÃO** (adicionada nesta missão) | — | **sim** (min 32) | `config` (`hmacSecret`) e `LicenseService.computeFingerprint` | Backend não carrega (ZodError) sem ela |
| `API_PORT` | SIM | não | não (default 3000) | `config` (port) | Sem ela, porta 3000 |

### `ZROK_HMAC_SECRET` (detalhe)

- Onde é exigida: `backend/src/config/index.ts:8` (`z.string().min(32)`) e `backend/src/services/license.service.ts:12` (`computeFingerprint` lança erro se ausente).
- É obrigatória para inicializar o backend: sem ela, `require('./dist/config')` lança `ZodError` (verificado antes da correção).
- Não é necessária para o bot em si, mas o bot importa `config`; logo, sem a variável o backend nem carrega.
- Como configurar: foi adicionada em 16/12/2026 um valor de 48 caracteres gerado aleatoriamente (não foi possível usar stub — o `.env` agora contém um segredo real gerado localmente).

## 3. Validação da inicialização

- `backend/dist` recompilado localmente (`npx tsc`) para refletir o código atual (dist não é rastreado pelo git).
- Subida de `node dist/app.js` a partir de `backend/`:
  - Log: `Backend API running on port 3000`
  - Log: `ZROK Control Bot started (Inline Menu version)`
  - Apenas **uma** ocorrência da linha de inicialização do bot (sem duplicação).
- Handlers presentes no build (`dist/bot/bot.js`): `menu_search`, `user_rotate_ask_`, `user_revoke_ask_`, `user_suspend_`, `users_p`, `menu_users`, `menu_gen`, `menu_stats`, `menu_logs`, handler de texto (`bot.on('text')`), além dos flows de revogação e renovação.
- Observação: não há handler de encerramento/SIGTERM no backend; o processo de validação foi encerrado externamente (kill).

## 4. Conclusão

A inicialização real do bot foi confirmada (backend + bot, sem stub). A ausente `TELEGRAM_ADMIN_IDS` continua bloqueando a validação de acesso de administradores reais.
