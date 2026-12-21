# AUDITORIO — Bot Telegram (Missão 17.3) — Etapa 2

**Data:** 16/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Arquivo auditeado:** `backend/src/bot/bot.ts`
**Inventário de referência:** `INVENTARIO_BOT_17_3.md`

---

## 1. Escopo e método

Auditoria da implementação do bot Telegram em `backend/src/bot/bot.ts`, lendo o código, os testes (`backend/src/tests/bot.test.ts`) e a documentação de continuidade das Missões 17/17.1/17.2. Nenhuma alteração foi feita nesta etapa.

## 2. Mapa da arquitetura atual

### 2.1 Inicialização

- `src/app.ts` → `startBackgroundTasks()` (chamado após `app.listen`) → `initBot()`.
- `initBot()`:
  - Se `config.telegramBotToken` ausente → log `Telegram bot disabled: ...` e retorna `null` (bot não inicia). No ambiente atual o token não está configurado (ver inventário).
  - Caso contrário cria `new Telegraf(token)`, registra handlers e chama `bot.launch()` (polling). Retorna a instância do bot.
- O bot é inicializado em background separado do servidor HTTP: falha no bot não derruba a API.

### 2.2 Identificação de administradores

- Allowlist via `TELEGRAM_ADMIN_IDS` (lista separada por vírgula; padrão vazio).
- Middleware `adminMiddleware` aplicado a **todos** os comandos, ações e ao handler de texto. Usuário cujo ID não está na allowlist recebe `ACCESS DENIED` e nenhuma operação.
- Defesa em profundidade: rate limit por usuário (30 ações / 60 s) em `allowAction`.

### 2.3 Recepção de interações

Tipos de entrada:
1. Comando: `/start`.
2. Callbacks de botões inline (`bot.action`).
3. Mensagem de texto (handler `bot.on('text')`): se o texto for um UUID de licença, busca a licença e mostra os detalhes.

### 2.4 Encaminhamento das operações

O bot **não chama HTTP**; importa `LicenseService` e o `db` (mesmo processo/backend). Todas as regras de negócio são do backend central (serviços + Prisma/PostgreSQL). Nada é simulado: as operações reais são delegadas aos services.

### 2.5 Tratamento de erros e segurança

- `guard` em todo handler: exceção vira mensagem amigável (`⚠️ Action could not be completed.`) + botão de volta; nunca deixa o usuário preso.
- `bot.catch` para erros globais (callbacks expirados etc.).
- `escapeHtml` em todos os textos que entram em mensagens `parse_mode: 'HTML'`.
- Chaves: o bot nunca exibe a key completa, apenas `maskedKey`; ao gerar/rotar, a nova key é mostrada **uma única vez** (contrato de segurança).

## 3. Mapa de handlers (callbacks e comandos)

| Gatilho | Ação | Operação |
|---|---|---|
| `/start` | menu principal | — |
| `menu_home` | home | — |
| `menu_search` | pergunta o ID da licença | — |
| texto UUID | busca por ID | detalhes da licença |
| `menu_gen` | escolher duração | criação |
| `gen_<dur>` | duração escolhida | cria licença (`createLicense`) |
| `menu_users` | lista (8/página) | paginação `users_p<N>` |
| `user_view_<id>` | detalhes da licença | ações de ciclo de vida |
| `user_suspend_<id>` | — | `pauseIndividual` |
| `user_resume_<id>` | — | `resumeIndividual` |
| `user_revoke_ask_<id>` | confirmação | — |
| `user_revoke_confirm_<id>` | confirmação | `revoke` |
| `user_rotate_ask_<id>` | confirmação | — |
| `user_rotate_confirm_<id>` | confirmação | `rotateLicense` (renovação) |
| `menu_stats` | métricas | `getUsageStats` |
| `menu_logs` | logs de auditoria | `db.auditLog.findMany` |

Principais botões no detalhe de cada licença (conforme status):
- `⏸️ Suspend` (status ACTIVE)
- `▶️ Reactivate` (status PAUSED)
- `🚫 Revoke` (qualquer status ≠ REVOKED)
- `🔁 Rotate` (status ACTIVE/PAUSED/EXPIRED)
- `◀️ Back to List`

Revogar e Renovar exigem confirmação explícita (ações destrutivas/irreversíveis).

## 4. Lacunas encontradas e correções (Missão 17.3)

| # | Lacuna | Correção |
|---|---|---|
| 1 | Busca por ID não existia | Adicionado menu `🔍 Search` + handler de texto que aceita UUID e mostra os detalhes (mesma renderização compartilhada). |
| 2 | Renovação/rotate (`LicenseService.rotateLicense`) não estava exposta | Adicionados `🔁 Rotate` no detalhe, `user_rotate_ask_<id>` (confirmação) e `user_rotate_confirm_<id>` (executa a rotação; a nova key é mostrada uma única vez). |
| 3 | Alguns handlers tinham apenas `adminMiddleware` (menu_home, menu_search, menu_gen, comando /start) | Adicionado `guard` a todos os handlers, garantindo tratamento de erros em todo callback (contrato dos testes). |
| 4 | Render de detalhes duplicado (user_view e busca por texto) | Fatorada em `buildLicenseDetail(lic)` (compartilha mensagem, botões e regras por status). |
| 5 | Comparação de status por string solta | Passou a usar `LicenseStatus` (enum) para os critérios de botões. |

Nenhum comando/menu/operação existente foi removido.

## 5. Contrato de keys (auditoria da Missão anterior, referência)

- Formato gerado: `ZROK-XXXX-YYYYY` (4+5 caracteres; alfabeto sem 0/1/I/O).
- `keyIdentifier` = HMAC-SHA256 da key (nunca a key digitável); `keyHash` = bcrypt do segredo; `maskedKey` armazenado para exibição parcial.
- Validação (`validateLicense`): rejeita chave inexistente/inválida (código tipado), licença REVOKED/INACTIVE/PAUSED/EXPIRED; ativa dispositivo; idempotente para revalidação do mesmo device.
- Os testes de contrato (`key_contract.test.ts`) cobrem: formato, colisão, HMAC, bcrypt, fluxo criar→validar, estados bloqueando ações, rejeição de payload antigo do IPA.

## 6. Resultado

O bot, uma vez configurado com `TELEGRAM_BOT_TOKEN` e `TELEGRAM_ADMIN_IDS`, cobre: criar licença (menu de durações), listar usuários (paginado), buscar por ID (menu + texto UUID), consultar detalhes, pausar, reativar, revogar (com confirmação) e renovar (com confirmação). As operações são delegadas ao backend (LicenseService → PostgreSQL). Autenticação por allowlist em cada handler e rate limit por usuário.

## 7. O que não pôde ser validado aqui

- Inicialização real com token (sem credenciais no ambiente) e interação real com o Telegram (sem token/conexão). Ver `RELATORIO_INTEGRACAO_SUPABASE_17_3.md` e `RELATORIO_MISSAO_17_3.md`.
