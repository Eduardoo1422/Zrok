# VALIDAÇÃO DE KEYS — Missão 19.2

## 1. Contrato do projeto

- Formato implementado: `ZROK-XXXX-YYYYY` (4 + 5 caracteres do alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, sem 0/1/I/O). A notação `ZROK-XXXXX-YYYYY` da missão é ilustrativa; o formato atual foi **preservado** (restrição: não alterar).
- `keyIdentifier` = HMAC-SHA256 da key crua com `ZROK_HMAC_SECRET` (64 hex). Nunca é a key digitável.
- `rawSecret` = key entregue ao usuário; `maskedKey` preserva apenas o primeiro bloco (`ZROK-XXXX-*****`).
- Persistência via Prisma (`db.licenseKey`).

## 2. Teste direto ao LicenseService

Key gerada (mascarada): `ZROK-AD6L-*****`

| Verificação | Resultado |
|---|---|
| Regex `^ZROK-[A-Z2-9]{4}-[A-Z2-9]{5}$` | PASS |
| `keyIdentifier` com 64 hex | PASS |
| `keyIdentifier !== key` (hash, não texto) | PASS |
| Persistida no banco, status ACTIVE | PASS |
| `maskedKey` = `ZROK-AD6L-*****` | PASS |
| `checkKeyAvailability(key)` após criação | `false` (correto) |

## 3. Key gerada pelo Telegram (fluxo real)

Registro no banco criado durante a interação do operador:

```
createdAt: 2026-12-18T02:45:00.318Z
status: ACTIVE
maskedKey: ZROK-2BV6-*****
notes: Created via Bot (12 Hours)
keyIdentifier: a02e3dff0301... (HMAC, truncado)
```

A key completa **não** foi registrada em lugar algum.

## 4. Testes automatizados

`npx jest src/tests/key_contract.test.ts --runInBand` → **18/18** aprovados:
- formato `ZROK-XXXX-YYYYY`, alfabeto sem ambiguidade;
- `rawSecret` é exatamente a key, `keyIdentifier` é o HMAC;
- `maskedKey` preserva só o primeiro bloco;
- criação ativa, validação idempotente, rejeição de key inexistente;
- **rejeição do payload legado** `{ keyIdentifier, rawSecret }` e aceitação do payload atual `{ key, deviceIdentifier }`;
- expiração, revogação e bloqueio de download.

`npm test`: 243/243 aprovados (18 suítes). `npx tsc --noEmit`: OK.
