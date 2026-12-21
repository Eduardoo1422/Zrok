# DIAGNÓSTICO — VALIDAÇÃO DE LICENÇA (Missão 19.3)

**Data:** 2026-12-18
**Diretório:** `/home/guest/Zrok-primeira-versão`
**Branch / HEAD:** `build/missao-19-ipa` @ `93c4e66abddb511565b33e4bd1f919672fd0d394` (inalterado)
**Escopo:** causa-raiz do erro `Invalid prismaTx.licenseKey.findUnique()` / `keyIdentifier: undefined` na ativação de licenças Zrok External.

---

## 1. Sintoma reportado

Ao ativar uma key gerada pelo bot no app iOS, o usuário via:

```
Invalid `prismaTx.licenseKey.findUnique()` invocation
```

(com stack trace do Prisma), em vez de uma mensagem de erro de licença limpa — ou falha de ativação em geral.

## 2. Causa-raiz (confirmada em 4 camadas)

### 2.1 O backend em produção roda código ANTIGO

O app iOS aponta para `https://zrok-api.onrender.com/api/v1` (Info.plist `ZrokAPIUrl`).

O código lá implantado é o commit antigo `354ce23`, com assinatura:

```js
// /app/dist/services/license.service.js (produção)
async validateLicense(keyIdentifier, rawSecret, deviceIdentifier) { ... }
```

Enquanto o iOS **atual** envia o contrato NOVO:

```json
{ "key": "ZROK-XXXX-YYYYY", "deviceIdentifier": "..." }
```

### 2.2 Mapeamento de parâmetros → `undefined` no Prisma

O controller de produção preenche `keyIdentifier` a partir do campo `keyIdentifier` do corpo (inexistente no payload novo):

| Parâmetro da função | Valor recebido (payload novo) |
|---|---|
| `keyIdentifier` | `undefined` ← `body.keyIdentifier` não existe |
| `rawSecret` | `undefined` |
| `deviceIdentifier` | `undefined` ← o iOS envia, mas o controller antigo lê outro formato |

Resultado, dentro da transação:

```js
prismaTx.licenseKey.findUnique({ where: { keyIdentifier: undefined } })
```

→ o Prisma lança erro de validação **com o texto completo do `where` e do stack**.

### 2.3 O controller antigo devolve `e.message` cru

```js
// controller de produção
catch (e) { res.status(401).json({ error: e.message }); }
```

→ o stack trace do Prisma vai **integro** para o cliente como `error`, HTTP 401.

### 2.4 O iOS antigo ecoava o texto cru na interface

No branch `default` de `ZrokKeyAuthView.swift` (antes da correção desta missão):

```swift
default:
    serverErrorMsg = message ?? "Invalid key, expired, or device limit reached (HTTP ...)"
```

`message` = `json["error"]` cru → **o stack trace do Prisma aparecia na tela do usuário**.

## 3. Evidências coletadas (não-destrutivas)

### 3.1 Sonda do endpoint remoto

| Payload enviado | Resposta de produção |
|---|---|
| `{key, deviceIdentifier}` (contrato novo, iOS atual) | `401` com `e.message` cru |
| `{keyIdentifier, rawSecret, deviceIdentifier}` (contrato antigo) | `401 "Invalid license"` — aceita o formato antigo |

**Produção responde ao formato antigo** → confirma o código `354ce23`.

### 3.2 Divergência de banco de dados

Sonda com uma key criada no PostgreSQL **local** (HMAC válido calculado com o mesmo segredo) → `401` em produção.

**O Render não compartilha o banco local** (`localhost:5432`): são dois bancos distintos. Keys criadas pelo bot local não existem em produção e vice-versa.

### 3.3 O backend local (working tree) já estava correto

O controller local já validava campos e respondia `INVALID_REQUEST` (400) — mas o **serviço** não tinha guarda defensiva, e o iOS mantinha os branches que ecoavam texto cru. Corrigido nesta missão (ver `RELATORIO_MISSAO_19_3.md`).

### 3.4 Segundo poller do bot ativo em outro host (descoberta nova)

| Evidência | Resultado |
|---|---|
| Log local | `409: Conflict: terminated by other getUpdates request` — **pré-existente** (antes do restart desta missão) |
| Processos locais | apenas **1** instância `node dist/app.js` (a nova, PID 6909) |
| Mensagem `/start` enviada via API do Telegram | `HTTP 200` (entregue ao `@KeysZrokBot`) |
| Update registrado no log local | **não** (contador 13 → 13) |

**Conclusão:** há um segundo polling do mesmo token em **outro host** — com forte indício de ser o próprio backend de produção no Render (único outro lugar conhecido com o mesmo token). Efeitos:

1. O usuário no Telegram está interagindo com o bot **de produção** (código antigo).
2. Keys geradas "pelo bot" nos testes do usuário real são criadas no **banco do Render**.
3. O bot local não recebe updates enquanto o conflito durar (a API local segue operante — `initBot()` falha sem derrubar o servidor).

> Nota: o 409 **não foi causado** por esta missão — já existia no log anterior ao restart. Nenhuma segunda instância foi iniciada localmente.

## 4. Por que o formato `ZROK-XXXX-YYYYY` não é o problema

O formato da key é **compatível** entre geração e validação (gerada `ZROK-B3DA-PZRDX` validada com sucesso nesta missão). O bug era do **lado do contrato de request** (payload `{key}` × assinatura `(keyIdentifier, rawSecret, ...)`), não da key em si.

## 5. Mapa de correções (esta missão)

| Camada | Arquivo | Correção |
|---|---|---|
| Serviço | `backend/src/services/license.service.ts` | Guarda centralizada: `key`/`deviceIdentifier` precisam ser `string` não-vazia **antes** de qualquer `findUnique` → `LicenseError('INVALID_REQUEST')` |
| Controller | `backend/src/controllers/api.controller.ts` | `registerUsername` e `download` deixam de devolver `e.message` cru: erros de negócio conhecidos → 400 legível; demais → `500 { error: 'Internal error', code: 'INTERNAL_ERROR' }` (whitelist `KNOWN_REGISTER_ERRORS`) |
| iOS | `ThreeOneOSFive/Zrok/ZrokKeyAuthView.swift` | Branch `default` não ecoa mais texto cru do servidor (só mensagem genérica com HTTP status) |
| iOS | `ThreeOneOSFive/Zrok/ZrokRegisterUsernameView.swift` | Só exibe mensagens de negócio; descarta corpos com `prisma`/`invocation`/múltiplas linhas |
| Testes | `backend/src/tests/missao19_3_contract.test.ts` | 12 testes fixando as garantias |

## 6. O que NÃO resolve este bug no dispositivo do usuário

1. **Deploy no Render** (manual — não há `render.yaml` nem workflow de deploy; confirmado em `AUDITORIA_MISSAO_6.md`) — **exige autorização**.
2. **Nova compilação iOS** para o branch `default` novo ter efeito no app — **exige autorização**.
3. Enquanto o deploy não ocorrer, produção continua com o stack trace exposto.

## 7. Classificação do diagnóstico

**A — Causa-raiz identificada e comprovada** (payloads produzidos, código de produção confirmado, divergência de banco demonstrada, descoberta do segundo poller).

---
*Relatórios complementares:* `RELATORIO_MISSAO_19_3.md`, `VALIDACAO_IOS_BACKEND_19_3.md`.
