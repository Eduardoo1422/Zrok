# DIAGNÓSTICO DE INSTÂNCIAS DO BOT — Missão 19.2

**Bot:** `@KeysZrokBot` (id `8872170288`) · **Token:** lido de `backend/.env`, nunca exibido.

## 1. Varredura local

| Fonte | Resultado |
|---|---|
| Processos com `node` / `app.js` / `bot` | Apenas: PID 74692 (`node dist/app.js`, cwd `backend`), Vite (PID 77902), gemini/MCP |
| Hash do token no `/proc/*/environ` | Nenhum processo encontrado (token é carregado por `dotenv`, não fica no environment) |
| Porta 3000 | PID 74692 (antes) → PID 163288 → **PID 3982** (atual) |
| systemd | Nenhum serviço zrok/bot/node/telegram |
| PM2 | Não instalado |
| Docker | Apenas `postgres:15-alpine` (banco), nenhum container do bot |
| cron | Nenhuma tarefa do bot |
| SSH / scripts de deploy remoto | Nenhum |
| GitHub Actions | Apenas `iOS Build` (ios-build.yml/ios-share.yml); nenhum workflow executa o bot |
| Webhook do Telegram | `url=""` (sem webhook) |

## 2. Erro 409 — origem

- Log `/tmp/opencode/backend_179.log` (21:43:37): `polling failed: 409: Conflict: terminated by other getUpdates request` e `[background] failed to initialize bot: 409`.
- O erro é gerado **no consumidor existente** quando outro cliente chama `getUpdates` com o mesmo token. Logo, houve um **segundo consumidor transitório** às 21:43.
-Esse consumidor não estava mais presente na varredura: nenhum processo, serviço, container ou workflow fundamenta uma segunda instância persistente. Não foi possível atribuí-lo a um PID具体 (origem provável: sonda manual/`getUpdates` pontual).
- Consequência: o polling local foi encerrado e o Telegram reteve 1 atualização (`/start`, `update_id=185216779`) até o reinício.

## 3. Instâncias ao longo da missão

| PID | Início | Ação / destino |
|---|---|---|
| 74692 | 17/12 12:35:32 | Processo antigo, polling morto por 409. **Encerrado** via SIGTERM (gracioso) |
| 163288 | 17/12 22:12:48 | Instância recompilada; encerrada por restart do servidor do ambiente |
| **3982** | 17/12 23:44:07 | **Única instância ativa**, sem 409, `pending_update_count=0` |

Nenhum outro processo foi encerrado. Vite (77902) e serviços do sistema permaneceram intactos.

## 4. Conclusão

A disputa foi causada por consumidor transitório e não por instância permanente. A recuperação garantiu **uma única instância** com `dist/` recompilado; monitoramento pós-reinício: 12 atualizações reais processadas, **0** erros 409.
