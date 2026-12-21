# RELATORIO — Integração Supabase (Missão 17.3) — Etapa 3

**Data:** 16/12/2026
**Projeto:** `/home/guest/Zrok-primeira-versão/`
**Arquivos envolvidos:** `backend/.env`, `backend/.env.bak`, `backend/prisma/schema.prisma`

---

## 1. Erro registrado

`Can't reach database server at aws-1-ca-central-1.pooler.supabase.com:5432`

## 2. Verificação feita (sem imprimir credenciais)

| Item | Resultado |
|---|---|
| DNS de `aws-1-ca-central-1.pooler.supabase.com` | **Resolve** (vários IPs) |
| TCP porta 5432 para `aws-1-ca-central-1.pooler.supabase.com` | **Aberta** (conexão TCP possível) |
| Host de `DATABASE_URL` em `.env` | `localhost:5432` |
| Conexão Prisma (`SELECT 1`) com `DATABASE_URL` de `.env` | **OK** (`DB_CONNECT_OK`) |
| Host de `DATABASE_URL` em `.env.bak` | `aws-0-sa-east-1.pooler.supabase.com:5432` |

## 3. Divergências encontradas

1. **Dois hosts diferentes**: `.env.bak` usa `aws-0-sa-east-1.pooler.supabase.com`, enquanto o erro reportado menciona `aws-1-ca-central-1.pooler.supabase.com`. Isso indica divergência histórica de região/endpoint entre ambientes, não prova que o projeto não existe.
2. **`.env` atual aponta para localhost**: o ambiente local (PostgreSQL) está funcionando; os testes e a integração local usam esse banco.
3. **Sem `sslmode`** nas URLs de `.env.bak` (apontam para pooler; documentação anterior indica que pooler do Supabase exige SSL).
4. **Credenciais do projeto Supabase não disponíveis** para validação de auth/db/tenant. O tenant aparece em `.env.bak` e em documentos anteriores; sem as credenciais não é possível verificar a existência do projeto.

## 4. Conclusão

- A falha registrada **não é comprovada como "projeto Supabase inexistente"** no ambiente atual: o hostname do erro resolve e a porta 5432 está aberta; a divergência é de host (região) e de qual URL está em uso (`.env` local vs `.env.bak` Supabase).
- Com as credenciais corretas do projeto (URL válida do Supabase), a integração pode ser revalidada; isso requer o operador fornecer a URL/credenciais — não alteradas por esta missão.
- A configuração Prisma (`schema.prisma`) usa `env("DATABASE_URL")` e `directUrl = env("DIRECT_URL")`; nenhuma URL foi inventada ou modificada.

## 5. Impacto no bot

O bot usa o mesmo backend/processo; com o `.env` atual (localhost) o acesso ao banco funciona. A inicialização do bot em runtime real continua dependente de `TELEGRAM_BOT_TOKEN` (não disponível).
