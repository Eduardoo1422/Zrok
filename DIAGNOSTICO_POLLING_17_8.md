# DIAGNOSTICO_POLLING_17_8 — Diagnóstico da execução do bot Telegram

**Data:** 17/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Branch:** `fix/missao-9-licencas-e-estabilidade` @ `afdbb71c33265b4cbf65caceafdfc547e5a8a9f5`
**Bot:** `@KeysZrokBot` (id `8872170288`)
**Escopo:** responder às 10 perguntas da Etapa 2 e identificar a causa raiz do "bot não responde a nenhuma mensagem".

> Nenhum valor de `.env`, token, senha ou URL com credencial foi exibido ou registrado.

---

## 1. Resposta às 10 perguntas da Etapa 2

| # | Pergunta | Resposta | Evidência |
|---|---|---|---|
| 1 | `initBot()` é realmente chamado? | **SIM** | `backend/src/app.ts` → `startBackgroundTasks()` chama `initBot()` dentro do callback de `app.listen` |
| 2 | O `bot.launch()` é executado? | **SIM** | `backend/src/bot/bot.ts` → `await bot.launch({}, onLaunch)`; log `ZROK Control Bot started` emitido via callback `onLaunch` (disparado após `getMe` OK) |
| 3 | A inicialização é aguardada corretamente? | **ANTES: NÃO / AGORA: SIM** | Antes: `initBot()` era síncrono e `bot.launch()` (Promise) era chamado sem `await` nem `.catch` — falhas viravam *unhandled rejection* invisível. Agora: `initBot()` é `async` e o `launch` é aguardado em `try/catch` |
| 4 | Existe algum erro antes de iniciar o polling? | **NÃO observado** | Logs de inicialização limpos; `getMe` OK; nenhum `[bot] polling failed` ou `[background] failed to initialize bot` |
| 5 | O processo Node permanece ativo? | **SIM enquanto roda** | Uptime de 15+ min no processo corrigido; o polling mantém o event loop vivo. **Porém não há mecanismo de persistência** (ver §4) |
| 6 | Há processos duplicados do backend? | **NÃO** | `ps`/`pgrep`: uma única instância (`sh -c node dist/app.js` + `node dist/app.js`); nenhuma outra porta em escuta. O PID extra visto no `pgrep` era artefato do próprio `pgrep` (padrão na linha de comando) |
| 7 | Existe outro processo usando o mesmo bot token? | **NÃO** | Nenhum processo do projeto rodava; webhook vazio; `pending_update_count` permanecia >0 (ou seja, **ninguém** consumia as atualizações — nem local nem remoto) |
| 8 | Existe conflito 409 em `getUpdates`? | **NÃO comprovado / NÃO ocorrido** | Sem consumidor concorrente não há 409; `last_error_message` do webhook vazio; 0 erros `409` nos logs durante toda a execução corrigida |
| 9 | O bot está usando o `.env` correto? | **SIM** | `config/index.ts` carrega `backend/.env` (validado na Missão 17.5); token presente (não vazio) e aceito pela API (`getMe`) |
| 10 | O polling é interrompido por encerramento do processo? | **SIM (antes sem tratamento)** | Nenhum handler de sinal existia no projeto **nem no Telegraf** (grep `SIGINT`/`SIGTERM` vazio em `node_modules/telegraf/lib`). Qualquer `kill`/fechar terminal matava o polling sem log e sem parada limpa |

## 2. Causa raiz (comprovada)

**Causa principal: não havia processo de polling ativo quando as mensagens foram enviadas — o bot só funciona enquanto `node dist/app.js` roda, e esse processo não estava em execução (não é persistente).**

Evidências obtidas **antes** de iniciar o backend (Etapa 3):

1. **Nenhum processo** do backend/bot rodando (`ps`/`pgrep`) e **nenhuma porta em escuta** (3000 livre).
2. **`pending_update_count = 1`** — o Telegram retenia **exatamente uma atualização nunca consumida**.
3. A sonda `getUpdates` (com `offset=0`, que **não confirma/consome**) revelou o conteúdo retido:
   - `update_id=185216730`, `type=message`, `from_id=8371261523`, **texto `/start`** — ou seja, o `/start` do usuário chegou ao Telegram e ficou enfileirado porque **não havia quem fizesse polling**.
4. A mesma sonda provou que **`allowed_updates=[]` (parâmetro usado pelo Telegraf) retorna atualizações normalmente** — logo, esse parâmetro **não** era o problema.
5. `getWebhookInfo`: `url=""` (**sem webhook**) e `last_error_message` ausente — descarta webhook mal configurado e falha anterior.

Sem processo consumindo, o Telegram enfileira as atualizações indefinidamente e **nenhuma resposta é enviada** — explicando o sintoma "não responde a nenhuma mensagem, inclusive `/start`".

**Fatores agravantes encontrados (corrigidos nesta missão):**

| # | Problema | Consequência |
|---|---|---|
| A | `dist/` **desatualizado** (build de 16/12 16:20, enquanto `src/bot/bot.ts` foi alterado em 17/12 10:27) — não continha as mudanças da Missão 17.7 (`/start` compilado ainda com `adminMiddleware`) | `npm start` executava código antigo; rebuild era obrigatório antes de qualquer teste |
| B | `bot.launch()` chamado **sem `await` e sem `.catch`** | Falha fatal posterior (token, 409, rede) viraria *unhandled rejection* invisível; o log "started" era emitido mesmo antes de o polling conectar |
| C | **Sem log de recebimento** de atualizações | Impossível comprovar nos logs que uma mensagem chegou (a 17.7 não conseguiu provar) |
| D | **Sem handlers de sinal** no projeto (e nenhum no Telegraf) | Encerramento não parava o bot de forma limpa/não havia registro da parada |
| E | `app.listen` **sem tratamento de erro** | Se a porta 3000 estivesse ocupada (instância duplicada), o bot simplesmente nunca iniciaria o polling — sem mensagem clara no log (risco de 409 se houvesse dupla execução) |

**Descartados como causa:** token inválido (`getMe` OK), webhook (vazio), `allowed_updates=[]` (sonda provou que funciona), `.env` errado (config carrega), processos duplicados (nenhum), conflito 409 (nenhum consumidor concorrente), handler `/start` da 17.7 (íntegro no `src`; o problema era o build desatualizado + polling inativo).

## 3. Mecanismo de execução verificado

- **Script correto:** `npm start` → `node dist/app.js` (`backend/package.json`).
- **Ordem de inicialização:** `app.listen` → callback → `startBackgroundTasks()` → `initBot()` (assíncrono) → registro de handlers → `await bot.launch({}, onLaunch)`.
- **`launch` do Telegraf (v4.12):** chama `getMe` → `deleteWebhook` (sem `drop_pending_updates`, portanto **preserva** atualizações enfileiradas) → `startPolling` → `Polling.loop` (long polling com `timeout=50`, mantém o processo vivo).
- **Encerramento:** novo `handleShutdown` (SIGINT/SIGTERM) → `stopBot()` → `bot.stop(reason)` → log → `process.exit(0)`.

## 4. Persistência (Etapa 6)

- O bot fica ativo **somente enquanto o processo `node dist/app.js` estiver em execução**.
- **Não existe** mecanismo de persistência automática: sem PM2, sem systemd, sem reinício automático em caso de crash ou reboot.
- Na validação desta missão o processo foi iniciado com `setsid` (sobrevive ao fechamento do shell), mas **não há garantia de restart**.
- **Nenhum serviço (PM2/systemd) foi instalado** — conforme orientação, apenas documentado. Para manter o bot no ar é necessário executar `npm start` em `backend/` e manter o processo vivo (ou instalar um gerenciador de processos, caso o operador deseje).
- Instância duplicada: com a correção, segunda instância na porta ocupada recebe `EADDRINUSE` logado claramente e **encerra** (a primeira permanece) — evita duplo polling/409.

## 5. Correções aplicadas (menor escopo possível)

| Arquivo | Alteração |
|---|---|
| `backend/src/bot/bot.ts` | `initBot()` agora é `async` e retorna `Promise<Telegraf \| null>`; guarda de **inicialização única** (`activeBot`); middleware de **log de recebimento** de atualizações (sem credenciais); `await bot.launch({}, onLaunch)` dentro de `try/catch` com log de falha; novo `stopBot()` para parada graciosa |
| `backend/src/app.ts` | `startBackgroundTasks()` trata a Promise de `initBot()` (`.catch` com log); `server.on('error')` loga falha de listen (clara em `EADDRINUSE`); handlers `SIGINT`/`SIGTERM` → `stopBot()` → exit |
| `backend/src/tests/bot.test.ts` | Mock `FakeTelegraf` ganhou `use()`, `stop()` e `middlewares`; `beforeEach` passou a `await initBot()`; **+3 testes** (init assíncrono com middleware de log, middleware de log repassa o controle, `stopBot` não lança sem instância ativa) |

**Preservado:** handler `/start` da Missão 17.7 (sem tocar), allowlist (`TELEGRAM_ADMIN_IDS`), rate limit, regras de licenciamento, `.env`, todos os backups anteriores.

## 6. Estado final

- Backend + bot **ativos** (uptime 15+ min no momento da coleta), porta 3000 escutando.
- **20 atualizações reais recebidas**, **0 erros** (`[bot] error`, `[bot] handler error`, `[bot] polling failed`, `[background] failed to initialize bot`).
- `pending_update_count`: **1 → 0** (a mensagem retida foi consumida).
- Testes: **242/242** (18 suites); `npx tsc --noEmit`: OK.
