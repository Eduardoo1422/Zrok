# AUDITORIA_MISSAO_4 — Homologação PostgreSQL / Supabase do Zrok

Data: 2026-12-10
Escopo: somente auditoria. Nenhum código, configuração, credencial, banco ou migration foi alterado.

---

## 1. Arquivos inspecionados

| Arquivo | Motivo |
|---|---|
| `backend/prisma/schema.prisma` | Provider, `url`, `directUrl`, modelos, enum de status |
| `backend/package.json` | Versões de `prisma` / `@prisma/client`, scripts reais |
| `backend/src/db/index.ts` | Instância única do `PrismaClient` |
| `backend/src/config/index.ts` | Validação de `DATABASE_URL` (Zod) |
| `backend/src/services/license.service.ts` | 26 chamadas `db.*` (dependência de licenciamento) |
| `backend/src/tests/setup.ts` | Variáveis de ambiente de teste e comentário sobre mocks |
| `backend/src/tests/*.test.ts` (10 arquivos) | Presença/ausência de `jest.mock` e de `import '../db'` |
| `backend/src/tests/mocks.ts` | Mock do Prisma usado por 5 suítes |
| `backend/.env`, `.env.bak`, `.env.example` | Apenas **nomes** de variáveis e metadados (porta/host/sslmode); credenciais não impressas |
| `backend/docker-compose.yml` | Orquestração local (PostgreSQL 15-alpine, porta 5432) |
| `ZROK_BACKEND_INFRASTRUCTURE.md` | Documentação de infraestrutura |
| `.github/workflows/*` | Busca por comandos Prisma/Render (nenhum encontrado) |

---

## 2. Comandos executados e resultados reais

| Comando | Resultado |
|---|---|
| `pg_isready` / `psql --version` | Binários ausentes no PATH (`não encontrado`) |
| `ps aux \| grep postgres` | **PostgreSQL em execução** (processos ativos) |
| `netstat -tlnp \| grep 5432` | Porta **5432 escutando** (0.0.0.0 e :::) |
| `./node_modules/.bin/prisma validate` | **Schema válido** (carregou `.env`) |
| `./node_modules/.bin/prisma version` | `prisma 5.22.0`, `@prisma/client 5.22.0`, `debian-openssl-1.1.x`, Node v22.23.4 |
| Script Node (leitura) com `PrismaClient.$queryRawUnsafe(information_schema)` | **CONEXAO REAL OK** — tabelas públicas: `AppConfig, AuditLog, Category, Device, Feature, LicenseKey, Resource, ResourceVersion, User, UsernameToken`; contagens: `licenseKey=0`, `device=0` |
| `npm test` (suíte completa) | **9 suítes / 112 testes PASS** |
| `npm test src/tests/license.test.ts` | **55 testes PASS** em 12.9s (banco real local) |
| `grep -oE '^[A-Z_]+' .env*` | Variáveis: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `API_PORT`, `STORAGE_PATH`, `TELEGRAM_*` |
| Metadados da URL do `.env.bak` (sem credenciais) | porta **5432**, host `aws-0-sa-east-1.pooler.supabase.com`, **`sslmode` ausente** (0 ocorrências) |
| `getent hosts aws-1-ca-central-1.pooler.supabase.com` | **DNS resolve** (2 IPs: 3.97.240.24, 3.98.197.182) |
| `grep -rl 'pooler.supabase'` | Apenas `.env.bak` + relatórios de auditoria anteriores |
| `ls render.yaml` / `grep render .github/workflows` | **Inexistente** — sem configuração de Render no repositório |
| `grep 'prisma' .github/workflows/*` | **Nenhum** comando Prisma nos workflows (só `ios-build.yml`, `ios-share.yml`) |
| `ls prisma/migrations` | **Diretório não existe** — sem histórico de migrations |
| `grep 'db push\|migrate' backend/package.json docs/` | **Nenhum script** de migration/push registrado |
| `git check-ignore backend/.env backend/.env.bak` | Ambos **ignorados** pelo `.gitignore`; só `.env.example` rastreado |

---

## 3. Diagnóstico do erro original

Erro relatado: `Can't reach database server at aws-1-ca-central-1.pooler.supabase.com:5432` durante `licenseKey.create()`.

**Fatos comprovados:**
1. O erro é de **nível TCP** ("Can't reach"), não de autenticação/SSL — a conexão nunca chegou ao servidor.
2. O host do erro **resolve DNS atualmente** (2 IPs) → DNS **não** é causa atual (comprovado agora; pode ter sido no momento do erro).
3. O `.env.bak` apontava para **outra região** (`aws-0-sa-east-1`) na porta 5432 **sem `sslmode`**, enquanto o erro cita `aws-1-ca-central-1` → houve troca de URL entre tentativas (host possivelmente desatualizado ou incorreto).
4. Não há `render.yaml` nem configuração de Render no repositório → a configuração de produção é **100% externa** (painel Render).

**Hipóteses (NÃO confirmadas — exigem teste a partir do ambiente Render):**
- H1: Regra de firewall / restrição de rede no Supabase (IP allowlist / Network Restrictions) bloqueando a saída do Render.
- H2: Porta 5432 bloqueada ou não roteada entre Render → pooler (a porta 5432 do pooler Supabase é *session mode*; 6543 é *transaction mode*).
- H3: Host da URL desatualizado (região trocada) no momento do erro.
- H4: Ausência de `sslmode=require` causando rejeição (menos provável para "Can't reach", que precede handshake SSL).

**Não foi possível testar:** conectividade TCP real do Render ao pooler (proibido acessar produção nesta missão).

---

## 4. Situação do PostgreSQL local

- PostgreSQL **real em execução** na porta 5432 (compatível com `docker-compose.yml`: usuário/senha/banco `zrokdb`).
- O `.env` atual aponta para `localhost:5432/zrokdb`.
- Schema Prisma **já aplicado** neste banco: as 10 tabelas existem e foram consultadas com sucesso.
- Nenhum `psql`/`pg_isready` no PATH (diagnóstico feito via Prisma/Node).

---

## 5. Situação do Supabase

- **Configuração encontrada no código:** `schema.prisma` usa `url = env("DATABASE_URL")` e `directUrl = env("DIRECT_URL")` (o `directUrl` é usado pelo Prisma CLI para migrations/push, **não** pelas queries em runtime).
- **Configuração local:** `localhost:5432` (`.env`) — funcional.
- **Configuração de produção anterior (`.env.bak`):** pooler Supabase, porta 5432, sem `sslmode`.
- **Configuração de produção atual:** **não verificável** — valores atuais só existem no painel do Render (fora do repositório).
- **Conexão real com produção:** **NÃO FOI POSSÍVEL VALIDAR** (sem credenciais/autorização; acesso a produção proibido).

---

## 6. Compatibilidade do Prisma com o pooler

- Prisma **5.22.0** compatível com PostgreSQL e com poolers Supabase.
- Porta **5432** no pooler Supabase = *Session mode* → compatível com Prisma **sem** `pgbouncer=true`.
- Porta **6543** = *Transaction mode* → exige `?pgbouncer=true&connection_limit=1` na URL.
- `sslmode=require` é recomendado/obrigatório na prática do Supabase; a URL antiga **não** o continha.
- **VALIDADO ESTATICAMENTE**: schema e versões compatíveis; **VALIDADO COM POSTGRESQL REAL**: apenas local.

---

## 7. Classificação por item

| Item | Classificação | Evidência |
|---|---|---|
| Schema Prisma válido (`prisma validate`) | **VALIDADO ESTATICAMENTE** | Saída: "The schema at prisma/schema.prisma is valid" |
| Backend + Prisma consultando PostgreSQL **real** | **VALIDADO COM POSTGRESQL REAL** | `$queryRawUnsafe(information_schema)` retornou as 10 tabelas; contagens lidas |
| 112 testes aprovados | **VALIDADO COM POSTGRESQL REAL (parcial)** | 59 testes (`license` 55 + `live_integration_flow` 4) rodam contra o banco real local; os demais 53 usam `jest.mock` ou não tocam o banco |
| Testes com mocks | **VALIDADO SOMENTE COM MOCK** | `config`, `editor_workflow`, `integration_audit`, `patch_replacement`, `resource` (5 suítes com `jest.mock`) |
| Criação/ativação/pausa/revogação de licenças | **VALIDADO COM POSTGRESQL REAL (local)** | `license.test.ts` opera sobre `db.licenseKey`/`db.device` reais; script de leitura confirmou tabelas |
| Conexão com Supabase de produção | **NÃO FOI POSSÍVEL VALIDAR** | Sem credenciais; acesso a produção proibido |
| Causa do erro "Can't reach ... :5432" | **HIPÓTESE (não confirmada)** | DNS atual resolve; TCP do Render não testável daqui |
| Presença de `sslmode=require` na URL de produção | **DEPENDE DE AUTORIZAÇÃO OU CONFIGURAÇÃO** | `.env.bak` não tinha; valor atual só existe no painel Render |
| Existência de migration history | **FALHOU (ausência comprovada)** | Sem `prisma/migrations` e sem scripts `migrate`/`db push` |
| Configuração de Render no repositório | **NÃO COMPROVADO (inexistente)** | Sem `render.yaml` e sem menção a Render nos workflows |
| Exposição de segredos no git | **VALIDADO ESTATICAMENTE (seguro)** | `.env` e `.env.bak` ignorados pelo `.gitignore` |

---

## 8. Riscos encontrados

1. **Sem histórico de migrations** — schema aplicado provavelmente por `db push` manual; risco de *schema drift* entre ambientes e impossibilidade de auditar mudanças.
2. **URL de produção fora do repositório** — impossível reproduzir/verificar a configuração atual do Render por código; dependência total de configuração manual externa.
3. **`sslmode` ausente na URL antiga** — se a configuração atual do Render não o inclui, conexão pode falhar ou trafegar sem TLS.
4. **Região divergente** (`sa-east-1` no `.env.bak` vs `ca-central-1` no erro) — sinais de URL trocada/incorreta em algum momento.
5. **59 dos 112 testes dependem do PostgreSQL local ativo** — em CI sem serviço PostgreSQL, essas suítes falharão (nenhum workflow de backend existe hoje).
6. **`DIRECT_URL` exigida pelo schema** — se ausente no ambiente de produção, comandos de migration falham (queries em runtime não a usam).

---

## 9. Próximas ações recomendadas (nenhuma executada nesta missão)

1. **Ação externa:** no painel do Render, confirmar `DATABASE_URL`/`DIRECT_URL` atuais com host/porta corretos do Supabase e `sslmode=require` — sem expor valores.
2. **Ação externa:** testar conectividade TCP/psql do ambiente Render para o pooler (única forma de fechar o diagnóstico H1–H4).
3. Criar **ambiente de homologação isolado** (projeto Supabase separado) para testes de integração reais fora de mocks — exige autorização.
4. Introduzir `prisma migrate` para establish histórico de migrations — exige autorização (migrations são proibidas nesta missão).
5. Adicionar serviço PostgreSQL em CI (ou separar testes mock vs. real) para que os 59 testes de banco não dependam de ambiente local.

---

## 10. Condição de conclusão

- **Validado:** conexão real do backend+Prisma com PostgreSQL **local** (schema completo, leituras reais, 59 testes contra banco real); schema Prisma válido; ausência de segredos versionados.
- **Falhou / ausente:** histórico de migrations; configuração de Render no repositório.
- **Depende de acesso externo:** validação da conexão Supabase de produção, diagnóstico definitivo do erro "Can't reach", configuração `sslmode`/porta no Render, ambiente de homologação.
- **Não pode ser afirmado:** que o backend funciona em produção com Supabase — **NÃO COMPROVADO**.

*Missão concluída sem alterar nenhum arquivo de código-fonte, credencial, configuração ou banco de dados. Único arquivo criado: este relatório (`AUDITORIA_MISSAO_4.md`).*
