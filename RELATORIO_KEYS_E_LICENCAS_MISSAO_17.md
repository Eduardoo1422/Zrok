# Relatório — Chaves e Licenças (Missão 17)

**Data:** 15/12/2026 · **Escopo:** contrato de keys, estados de licença, gates de autorização.
**Classificação final:** **CONCLUÍDA** (correções reais implementadas e comprovadas por teste).

---

## 1. Contrato real do backend (fonte da verdade)

O backend gera a chave no formato **`ZROK-XXXXX-YYYYY`** (alfabeto sem `0/1/I/O`) e devolve:

```json
{ "key": "ZROK-...", "keyIdentifier": "<HMAC>", "maskedKey": "ZROK-…-…", "rawSecret": "<segredo>" }
```

O iOS envia **`{ key, deviceIdentifier }`** (nunca `keyIdentifier`/`rawSecret`).

**Evidência (teste):** `backend/src/tests/key_contract.test.ts` → payload antigo
`{ keyIdentifier, rawSecret }` recebe **400 `INVALID_REQUEST`**; fluxo
criar → validar → registrar username com `{ key, deviceIdentifier }` retorna **200**.

## 2. Estados de licença tratados no backend

`LicenseService.validateLicense` trata **todos** os estados, nesta ordem:

| Estado | Comportamento | Código |
|---|---|---|
| `REVOKED` | recusa imediata | 403 `LICENSE_REVOKED` |
| `INACTIVE` | recusa | 403 |
| `PAUSED` | recusa | 403 `LICENSE_PAUSED` |
| `EXPIRED` | recusa (+ flip lazy) | 403 `LICENSE_EXPIRED` |
| expiração por data | flip lazy para `EXPIRED` | 403 |

**Bug corrigido (flip lazy):** o `throw` era feito **dentro** da `$transaction`, o que
derrubava a gravação do status — o `EXPIRED` nunca persistia. Corrigido com
`expiredLicenseId` + escrita/audit **fora** da transação (try/catch após `tx()`).

## 3. Contrato de erro tipado no download (iOS)

O catch do download devolvia **401 genérico sem `code`**, e o iOS caía no `default`
mantendo a sessão local viva com licença revogada.

**Correção:** `LicenseError.httpStatus/toJSON` — contrato tipado que o iOS já esperava:
`LICENSE_REVOKED` / `LICENSE_EXPIRED` → o app **descarta a sessão**.

## 4. Registro de username

**Bug corrigido:** `registerUsername` não chechava o status — um token de 15 min podia
concluir o registro com licença **pausada/revogada**. Adicionado:
`status !== LicenseStatus.ACTIVE` → recusa.

## 5. Revalidação no iOS

- `validateStoredLicense` no **launch** e no **foreground** (`App.swift`, `scenePhase`).
- Revalidação **por download** (envia a key do Keychain).
- Notificação `zrokLicenseInvalidated` → descarta a sessão.
- Gates mapeados: `validateLicense` só em `/license/validate` e
  `/client/resource/:id/download`; `bootstrap`, `config/published`, `device/sync-status`
  são públicos por decisão (ver §6).

## 6. Decisão: `device/sync-status` público

Endpoint de **escrita de telemetria** (`syncStatus`), usado pelo iOS
(`RemoteAppConfigSyncService.swift:282`), **rate-limitado** (30/min,
`rateLimit.ts:122`), não concede privilégio e não expõe dado sensível.
→ **Documentado como público intencionalmente** (não corrigido).

## 7. Testes

| Suíte | Testes | Comando | Resultado |
|---|---|---|---|
| `key_contract.test.ts` | 18 | `npx jest src/tests/key_contract.test.ts --forceExit` | **18/18 APROVADO** |
| `license.test.ts` (pré-existente) | — | `npm test` | APROVADO (PAUSED/REVOKED 403 via HTTP) |

- **Validou:** formato, payload, todos os estados, flip lazy persistido, contrato de erro,
  registro com status.
- **Não validou (NÃO COMPROVADO):** comportamento em dispositivo iOS real (exige build
  + aparelho; o IPA disponível é de `afdbb71`, sem estas correções — ver
  `RELATORIO_IOS_MISSAO_17.md`).

**Classificação:** **CONCLUÍDA** no backend · **NÃO COMPROVADO** no dispositivo.
