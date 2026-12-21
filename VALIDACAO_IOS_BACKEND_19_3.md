# VALIDAÇÃO iOS ↔ BACKEND (Missão 19.3)

**Data:** 2026-12-18
**Diretório:** `/home/guest/Zrok-primeira-versão`
**Branch / HEAD:** `build/missao-19-ipa` @ `93c4e66` (inalterado)
**Escopo:** validação do contrato de ativação de licenças entre o app iOS e o backend (local), incluindo o cenário do bug.

---

## 1. Contrato verificado

### iOS → Backend (payload de ativação)

`ZrokKeyAuthView.swift` envia:

```json
POST /api/v1/license/validate
{ "key": "ZROK-XXXX-YYYYY", "deviceIdentifier": "<uuid-do-dispositivo>" }
```

### Backend → iOS (resposta)

| Situação | HTTP | Corpo |
|---|---|---|
| Sucesso | 200 | `{ licenseId, status, expiresAt, username, needsUsername, usernameToken }` |
| Campos ausentes/tipo errado | 400 | `{ error, code: "INVALID_REQUEST" }` |
| Key inválida/inexistente | 401 | `{ error, code: "LICENSE_INVALID" }` |
| Estado (revogada/expirada/suspensa) | 403 | `{ error, code: "LICENSE_REVOKED" \| "LICENSE_EXPIRED" \| "LICENSE_SUSPENDED" }` |
| Limite de dispositivos | 409 | `{ error, code: "DEVICE_LIMIT_REACHED" }` |
| Rate limit | 429 | `{ error, code: "RATE_LIMITED" }` |
| Falha inesperada | 500 | `{ error: "Internal error", code: "INTERNAL_ERROR" }` |

O iOS decide exclusivamente pelo campo **`code`** (mapeamento em `App.swift` / `LicenseValidationService`).

## 2. Testes automatizados (suíte completa)

| Verificação | Resultado |
|---|---|
| `npm test` | **255/255 testes aprovados** (243 anteriores + 12 novos da Missão 19.3) |
| `npx tsc --noEmit` | **0 erros** |
| Cobertura do contrato (`key_contract.test.ts` + `missao19_3_contract.test.ts` + `license.test.ts`) | payload novo aceito; payload antigo `keyIdentifier/rawSecret` rejeitado 400; estados; limite de dispositivos; compatibilidade legada; vazamento interno |

## 3. Validação em ambiente REAL (endpoint ao vivo)

Ambiente: backend local compilado (`dist/`), PostgreSQL local, PID único (6909), porta 3000.

```bash
POST http://localhost:3000/api/v1/license/validate
```

| # | Cenário | Resultado |
|---|---|---|
| 1 | Geração de key via serviço (mesmo caminho do bot) | ✅ `ZROK-B3DA-PZRDX` |
| 2 | Validação via serviço | ✅ `ACTIVE` |
| 3 | **HTTP com payload do iOS `{key, deviceIdentifier}`** | ✅ **HTTP 200** `{licenseId, status:"ACTIVE", expiresAt, needsUsername:true, usernameToken}` |
| 4 | **HTTP com payload ANTIGO `{keyIdentifier, rawSecret}`** (o que causava o bug) | ✅ **400** `{error:"key and deviceIdentifier are required", code:"INVALID_REQUEST"}` |
| 5 | **HTTP com corpo vazio** (o cenário `keyIdentifier: undefined`) | ✅ **400** `INVALID_REQUEST` — nunca mais `findUnique(...)` |
| 6 | Key inexistente | ✅ **401** `{error:"Invalid license", code:"LICENSE_INVALID"}` |
| 7 | Varredura de vazamento (`findUnique`, `prismaTx`, `at Object`, `/app/dist`, `invocation`) em todas as respostas | ✅ **NENHUM** |

> O cenário 4/5 reproduz exatamente o request que, no backend de produção, gerava o stack trace do Prisma — agora respondido com erro tipado.

## 4. Guarda centralizada (defesa em profundidade)

`LicenseService.validateLicense()` agora valida **antes de qualquer consulta Prisma**:

```ts
if (typeof key !== 'string' || !key.trim() ||
    typeof deviceIdentifier !== 'string' || !deviceIdentifier.trim()) {
  throw new LicenseError('INVALID_REQUEST', 'key and deviceIdentifier are required');
}
```

- `findUnique()` **nunca** é chamado com identificador indefinido — garantia no serviço, não apenas no controller.
- `key`/`deviceIdentifier` são normalizados com `trim()` (compatibilidade com espaços acidentais).
- O fluxo feliz não foi afetado (key gerada → validada → `ACTIVE`, cenário 3).

## 5. Sanitização da interface iOS

| Arquivo | Antes | Depois |
|---|---|---|
| `ZrokKeyAuthView.swift` (branch `default`) | `serverErrorMsg = message ?? ...` — ecoava qualquer texto cru (incl. stack do Prisma) | Só mensagem genérica `"Invalid key, expired, or device limit reached (HTTP <status>)"`; `code` continua sendo a única fonte de decisão |
| `ZrokRegisterUsernameView.swift` | `serverErrorMsg = json["error"]` cru | Exibe texto de negócio apenas quando `code == nil`/`INVALID_REQUEST` **e** o texto não contém `\n`, `prisma` ou `invocation`; caso contrário mensagem genérica |

Nenhum visual funcional foi alterado além da origem da mensagem de erro.

> ⚠️ Estas alterações Swift **só terão efeito no dispositivo após nova compilação IPA** (não gerada nesta missão — exige autorização).

## 6. Paridade `dist/` == `src/`

- `npm run build` (`tsc`) → exit 0.
- Recompilação para diretório temporário + `diff -r` → **`PARIDADE_OK: dist == recompilação de src`**.
- Instância reiniciada: somente o PID 3982 (antigo) foi encerrado; nova instância única **PID 6909** servindo o build novo (`node dist/app.js`); health `{"status":"ok"}`.

## 7. Pendências de validação (bloqueadas por autorização)

1. **Endpoint de produção** (`zrok-api.onrender.com`) segue com o código antigo — deploy manual pendente.
2. **Nova compilação IPA** para as correções Swift valerem no dispositivo.
3. **Teste do fluxo Telegram ao vivo com o bot local** — bloqueado pelo segundo poller externo (`409 Conflict`, pré-existente; ver `DIAGNOSTICO_VALIDACAO_LICENSE_19_3.md` §3.4). A lógica de geração de key usada pelo bot (`LicenseService.createLicense`) foi validada via serviço E2E.

## 8. Classificação

**B** — Contrato iOS↔backend corrigido e **totalmente validado em ambiente local real** (255 testes + 7 cenários E2O + paridade `dist/==src/`), mas **produção ainda roda o código antigo** e o app do usuário não foi recompilado.

---
*Relatórios complementares:* `RELATORIO_MISSAO_19_3.md`, `DIAGNOSTICO_VALIDACAO_LICENSE_19_3.md`.
