# DIAGNÓSTICO — MENU ANTIGO DO BOT TELEGRAM (Missão 19.1)

**Data:** 2026-12-18
**Branch:** `build/missao-19-ipa` @ `93c4e66abddb511565b33e4bd1f919672fd0d394`
**Restrições respeitadas:** diagnóstico apenas — nenhum código foi modificado, nenhum processo foi encerrado, nenhum commit/push foi feito.

---

## 1. Processos encontrados

| PID | Comando | cwd | Observação |
|---|---|---|---|
| 74692 | `node dist/app.js` | `/home/guest/Zrok-primeira-versão/backend` | Backend do bot; escuta a porta 3000 (socket fd 22). Início: 17/12 12:35:32 |
| 77889 | `npm run dev` | `/home/guest/Zrok-primeira-versão/web` | Frontend (Vite) |
| 77902 | `node /home/guest/Zrok-primeira-versão/web/node_modules/.bin/vite` | `/home/guest/Zrok-primeira-versão/web` | Vite; porta 5173 |
| 21754 / 21762 | `node .../gemini` | `/home/guest` | Ferramenta de IA (não relacionada) |
| 108428 | `node .../rea mcp` | `/home/guest` | MCP (não relacionado) |

Não há nenhum outro processo com `dist/app.js`. Nenhuma outra instância visível do bot.

## 2. Diretórios e arquivos executados

- Arquivo executado: `/home/guest/Zrok-primeira-versão/backend/dist/app.js` (cwd do processo é o diretório `backend`; o comando `node dist/app.js` resolve relativo a esse cwd).
- `backend/dist/app.js` faz `require("./bot/bot")` → `/home/guest/Zrok-primeira-versão/backend/dist/bot/bot.js`.
- Mtimes: `backend/dist/bot/bot.js` = 2026-12-17 12:35:15; PID 74692 iniciou-se às 12:35:32 (bot.js atualizado ~17s antes do processo).
- Logs relevantes: `/tmp/opencode/backend_179.log` (processo atual) e `/tmp/opencode/backend_178.log` (run anterior, encerrada por SIGTERM).

## 3. Handlers `/start`

- **Source:** `backend/src/bot/bot.ts:117` — `bot.command('start', guard((ctx) => {...})`.
- **Dist:** `backend/dist/bot/bot.js:103` — `bot.command('start', guard((ctx) => {...}))`.
- Apenas **um** handler `/start` em cada arquivo (nenhum duplicado).
- O handler atual (src e dist) aplica `guard` (restrito a `telegramAdminIds`) e responde com `mainMenu()` — o menu novo.

## 4. Comparação source vs dist

- **`mainMenu` (src, `bot.ts:108-113`)** e **`mainMenu` (dist, `bot.js:~95-101`)** são idênticos: botões `🔑 Generate Keys`, `👥 Users` + `📊 Analytics`, `🔍 Search`, `📜 Activity` (menu novo, 5 itens).
- **`/start` handler** em src e dist são equivalentes (guard + reply com `mainMenu()`).
- O menu antigo **não existe** em src nem em dist (busca por `controlMenu`, `menu_licenses`, `'Licenses'`, `'Resources'`, `'Devices'`, `'System'` como rótulos de menu não encontrou nada no working tree).

## 5. Diferenças entre branches (histórico do git)

- **Commit `354ce23`** (`Update ZROK backend and deployment`): introduziu o menu antigo via `controlMenu` com rótulos `🔑 Licenses`, `📦 Resources`, `📱 Devices`, `📊 Analytics`, `📜 Activity`, `⚙️ System`; o `/start` usava `controlMenu`.
- **Commit `afdbb71`** (HEAD da branch original `fix/missao-9-licencas-e-estabilidade` e base da branch `build/missao-19-ipa`): substituiu por `mainMenu` (Generate Keys, Users+Analytics, Activity); o `/start` passou a responder com `mainMenu()`.
- **Commit `93c4e66`** (branch `build/missao-19-ipa`): adicionou `🔍 Search` ao `mainMenu` (agora 5 itens).
- Ou seja: o menu antigo existe **apenas** no commit `354ce23` (histórico); não está no working tree nem nas branches atuais.

## 6. Causa raiz (hipótese — não confirmada por reinício, que é proibido nesta missão)

Evidências:
1. O código do menu antigo existe apenas no commit `354ce23` (`backend/src/bot/bot.ts`, `controlMenu`).
2. O código atual (`backend/src/bot/bot.ts` e `backend/dist/bot/bot.js`) contém apenas o menu novo.
3. O log do processo atual (`/tmp/opencode/backend_179.log`) mostra: um bot iniciado (`ZROK Control Bot started (Inline Menu version)`), vários updates recebidos, e depois `polling failed: 409: Conflict: terminated by other getUpdates request` (linhas 25–26) seguido de `[background] failed to initialize bot: 409`.
   - O erro 409 indica que **duas** tentativas de `initBot()` / duas instâncias de bot tentaram abrir o mesmo `getUpdates` (token do Telegram). A segunda falhou; a primeira permaneceu ativa.
4. Nenhuma outra cópia de `bot.js` existe em disco (apenas no repo e em backups de missões anteriores).

Hipóteses para a causa da observação (menu antigo no `/start`):
- **(H1)** O processo está executando uma instância em memória obsoleta do `bot.js` (código do commit `354ce23`), porque o módulo foi carregado antes da atualização do menu e o processo não recarregou o código (Node não faz reload de módulos).
- **(H2)** Existe uma segunda instância do bot (código antigo) disputando o `getUpdates`; a que responde ao Telegram é a que tem o menu antigo.
- A causa exata (H1 vs H2) não pode ser distinguida sem reiniciar o processo (proibido). O que é confirmado: o menu antigo não existe no código atual.

## 7. Correção recomendada

- Reiniciar o processo do backend (`node dist/app.js`) para carregar o código atual (menu novo), garantindo também que não haja duas instâncias do bot (o 409 em log indica conflito de getUpdates).
- Verificar se `backend/dist/bot/bot.js` está sincronizado com `backend/src/bot/bot.ts` (hoje sim, para o menu e `/start`).
- Não remover handlers nem alterar menus (fora do escopo desta missão).

---

**Backup dos arquivos examinados:** `/home/guest/Zrok-backups/missao-19-1/` (bot.ts, bot.js, app.ts, app.js + SHA256SUMS).
