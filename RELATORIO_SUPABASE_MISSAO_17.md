# Relatório — Supabase / Conectividade de Banco (Missão 17)

**Data:** 15/12/2026 · **Classificação final:** **BLOQUEADA** (causa raiz identificada;
correção depende de credencial que só o operador possui).

---

## 1. Diagnóstico de rede — APROVADO

| Verificação | Resultado |
|---|---|
| DNS do host do pooler | resolve |
| TCP porta 5432 | conecta |
| TLS/SSL | handshake ok |
| PostgreSQL handshake | ok |

**Conclusão:** **não** é problema de rede, DNS, porta ou serviço.

## 2. Reprodução do erro de produção

Mensagem real do bot/backend em produção:

```
Can't reach database server at aws-1-ca-central-1.pooler.supabase.com:5432
```

- Reproduzido com `prisma db execute` → **P1001**, que é a **tradução do Prisma** da
  recusa do pooler (o TCP conecta, mas o tenant recusa a sessão).
- Probes de conexão direta:
  - `ENOIDENTIFIER` — usuário sem `?ref=`.
  - `ENOTFOUND tenant/user postgres.kycnhphfjpdiynxkwlub not found` —
    **único ref presente no repo** e **inexistente** em `ca-central-1` **e** `sa-east-1`.

## 3. Causa raiz

**Configuração/tenant inexistente** — o ref `kycnhphfjpdiynxkwlub` não corresponde a um
projeto Supabase válido nas regiões testadas. **Não** é rede, DNS, porta nem serviço.

## 4. Ambiente local — APROVADO

`.env` local aponta para `localhost:5432/zrokdb` (PostgreSQL local). Toda a suíte de
testes roda contra ele — **219/219 aprovados**, sem tocar em produção.

## 5. Por que não foi corrigido

Corrigir exige a **URL válida do projeto Supabase** (tenant + credencial), que é de
posse do operador. **Não inventar URL/tenant** é regra da missão.
→ **PENDENTE / BLOQUEADA**, registrada aqui como tal.

## 6. Evidências de teste

| Comando | Resultado | O que validou | O que não validou |
|---|---|---|---|
| probes DNS/TCP/TLS/PG | OK | rede íntegra | — |
| `prisma db execute` (prod) | P1001 | recusa do pooler reproduzida | — |
| `npm test` (local) | 219/219 | todo o caminho de dados com DB real | produção de forma alguma |

**Classificação:** **BLOQUEADA** (dependência externa de credencial).
