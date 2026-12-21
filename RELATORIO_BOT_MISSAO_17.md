# Relatório — Bot Telegram (Missão 17)

**Data:** 15/12/2026 · **Classificação final:** **PARCIAL** (lógica de botão/menu,
allowlist e services centrais comprovados por teste; execução real com Telegram
**PENDENTE** de token).

---

## 1. Requisitos atendidos

| Requisito | Estado | Evidência |
|---|---|---|
| Keys/licenças/usuários **exclusivamente no bot** | **OK** | fluxo inteiro via bot |
| Só por **botões/menus** (slash não é requisito) | **OK** | teclado inline |
| Autorização por **allowlist em cada callback** | **OK** | `TELEGRAM_ADMIN_IDS` (`config/index.ts`, CSV) checado **em todo** callback |
| Operações via **services centrais** (sem regra duplicada) | **OK** | `LicenseService` para leituras/escritas |

## 2. Correções da M17 (preservadas)

- Bot **reescrito**: HTML + **escape** (injeção via nome de usuário), guard contra
  estados inválidos, **paginação**, **rate limit**, leituras via `LicenseService`.
- Allowlist verificada **por callback**, não só na inicialização.

## 3. Operações cobertas (Etapa 6 — bot)

| Operação | Teste |
|---|---|
| init | init/navegação |
| navegação | menus |
| criação | criação de licença |
| consulta | consulta de status |
| pausa | pausa |
| reativação | reativação |
| revogação | revogação |

## 4. Testes

| Comando | Resultado | Validou | Não validou |
|---|---|---|---|
| `npm test` (31 testes de bot incluídos) | **219/219** | init, navegação, criação, consulta, pausa, reativação, revogação, allowlist | envio real de mensagem |
| `npx jest src/tests/key_contract.test.ts` | 18/18 | contrato usado pelo bot | — |

**Garantias do ambiente de teste:**
- Sem `TELEGRAM_BOT_TOKEN`, **nenhum teste envia mensagem real**.
- O backend só inicia o bot fora de `JEST_WORKER_ID`.
- Banco de teste = `localhost:5432/zrokdb` (**não** produção).

## 5. PENDENTE

- **Execução real com Telegram** (interação com botão em chat de verdade) — exige
  `TELEGRAM_BOT_TOKEN` válido + rede. **Não disponível** no ambiente.
- Erro de produção do bot (`Can't reach database server…`) = Supabase — ver
  `RELATORIO_SUPABASE_MISSAO_17.md` (**BLOQUEADA**).

**Classificação:** **PARCIAL** — lógica comprovada; E2E com Telegram real **PENDENTE**.
