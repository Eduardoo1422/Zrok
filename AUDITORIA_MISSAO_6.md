# AUDITORIA_MISSAO_6 — Preparação do Ambiente de Homologação do Zrok External

Data: 2026-12-10
Diretório: `/home/guest/Zrok-primeira-versão`
Escopo: auditoria e planejamento. Nenhuma implementação foi realizada.

Legenda de marcações: **CONFIRMADO** · **PARCIALMENTE CONFIRMADO** · **NÃO CONFIRMADO** · **RECOMENDAÇÃO**

---

## 1. Resumo executivo

- Estado do Git **inalterado** em relação ao fim da Missão 5 (21 modificados + 5 não rastreados).
- O iOS **já suporta** configuração de URL de backend em 3 níveis (`ZrokAPIUrl` no Info.plist → env `ZROK_API_URL` → fallback de produção), o que torna staging viável **sem alteração de código** (**CONFIRMADO** por código).
- O painel web é parametrizável por `VITE_API_URL` (**CONFIRMADO** por código).
- O banco **local** está em sincronia exata com o schema (`migrate diff` vazio) — condição verificável de baseline, válida **apenas localmente** (**CONFIRMADO**); produção **NÃO CONFIRMADA**.
- Storage `.3105` é 100% filesystem local, sem nenhuma integração externa (**CONFIRMADO** por código) → no Render depende de disco persistente, **NÃO CONFIRMADO** se existe.
- Não há CI de backend nem deploy automático (**CONFIRMADO** por configuração).
- Esta missão **não** cria staging: é o plano para a Missão 7.

---

## 2. Estado inicial do Git

| Item | Valor |
|---|---|
| Branch | `main` |
| Commit | `afdbb71` |
| Arquivos rastreados modificados | **21** (1423 inserções, 215 remoções) |
| Arquivos não rastreados | **5**: `AUDITORIA_EVIDENCIAS.md`, `AUDITORIA_MISSAO_3.md`, `AUDITORIA_MISSAO_4.md`, `AUDITORIA_MISSAO_5.md`, `PLANO_DE_EXECUCAO.md` |
| Alterações novas desde a Missão 5 | **Nenhuma** (contagens e diff idênticos) |
| Relatórios anteriores presentes | Sim, todos |

Estado registrado para comparação final na Seção 14.

---

## 3. Arquitetura atual comprovada

| Componente | Como funciona hoje | Evidência | Marcação |
|---|---|---|---|
| Backend API | Express em `zrok-api.onrender.com` (URL de fallback do iOS) | `RemoteAppConfigSyncService.swift:18` | CONFIRMADO (código) |
| URL do iOS | 3 níveis: Info.plist `ZrokAPIUrl` → env `ZROK_API_URL` → fallback produção | `ZrokEnvironment.baseURL` (`RemoteAppConfigSyncService.swift:19-33`); usado por `LicenseValidationService.validateLicense` (`App.swift:178`) | CONFIRMADO (código) |
| Painel web | `VITE_API_URL` com fallback `http://localhost:3000/api/v1` | `web/src/services/api.ts:3` | CONFIRMADO (código) |
| CORS | Permite `localhost:5173` e `https://3105-teal.vercel.app` | `backend/src/app.ts:14-19` | CONFIRMADO (código) |
| Banco | Prisma 5.22.0 → `DATABASE_URL`; `DIRECT_URL` só para CLI | `schema.prisma:5-9`; teste empírico Missão 4 | CONFIRMADO (teste) |
| Bot Telegram | `initBot()` incondicional; depende de `TELEGRAM_BOT_TOKEN`/`TELEGRAM_ADMIN_IDS` | `app.ts:48`, `bot/bot.ts:8-13` | CONFIRMADO (código) |
| Storage `.3105` | Filesystem local em `STORAGE_PATH` (default `./uploads`), gravação atômica UUID+SHA-256 | `data.service.ts:75-135`; `backend/uploads/` com 2 arquivos | CONFIRMADO (código) |
| Deploy | Manual no Render (sem `render.yaml`, sem workflow de deploy) | Missão 5 | CONFIRMADO (configuração) |
| Testes | 112 testes; 59 exigem PostgreSQL local real; 5 suítes com mock; 2 não tocam banco | Missões 3–4 | CONFIRMADO (teste) |

---

## 4. Arquitetura de staging recomendada

| Ambiente | Backend | Banco | Painel | Bot | iOS aponta para | Storage |
|---|---|---|---|---|---|---|
| **Local (dev)** | `localhost:3000` | PostgreSQL local (docker/host) | `localhost:5173` | bot de teste opcional | `ZROK_API_URL` no scheme | `./uploads` |
| **Homologação (staging)** | Service Render separado (ex.: `zrok-api-staging`) | **Projeto Supabase separado** | Deploy Vercel separado ou build local com `VITE_API_URL` de staging | **Bot Telegram separado** (token próprio) | `ZrokAPIUrl`/`ZROK_API_URL` de staging | Disco persistente do serviço staging |
| **Produção** | `zrok-api.onrender.com` | Projeto Supabase de produção | `3105-teal.vercel.app` | bot principal | fallback hardcoded (sem mudança) | Disco persistente de produção |

**Princípio:** staging deve ser um **clone funcional completo**, nunca um subconjunto compartilhado com produção.

---

## 5. Plano de isolamento dos serviços

| Componente | Estado atual (evidência) | Precisa separar | Variáveis/configs necessárias | Risco se compartilhar com produção | Configuração manual futura |
|---|---|---|---|---|---|
| Backend | 1 serviço Render (**NÃO CONFIRMADO** detalhes do painel) | Sim, 2º service | `DATABASE_URL` staging, `JWT_SECRET`/`ZROK_HMAC_SECRET` **distintos**, `STORAGE_PATH`, `PORT` | Testes destrutivos atingem produção; vazamento de dados reais | Criar service no Render (ação externa) |
| PostgreSQL/Supabase | Dois hosts históricos de regiões diferentes; produção **NÃO CONFIRMADA** | Sim, projeto separado | `DATABASE_URL` (pooler, `sslmode=require`), `DIRECT_URL` (direto) | Migrations/testes apagam dados reais | Criar projeto Supabase (ação externa) |
| Painel web | `VITE_API_URL` parametrizável (**CONFIRMADO**) | Sim, build/deploy separado | `VITE_API_URL` apontando para staging | Admin opera em produção sem perceber | Deploy Vercel separado (ação externa) |
| Bot Telegram | Token via env (**CONFIRMADO**) | Sim, **outro bot** | `TELEGRAM_BOT_TOKEN`/`TELEGRAM_ADMIN_IDS` próprios | Revogar/pausar licenças reais por engano | Criar bot via @BotFather (ação externa) |
| Storage `.3105` | Local, gitignored (**CONFIRMADO**) | Sim, disco por ambiente | `STORAGE_PATH` em disco persistente | Sobrescrita/perda de arquivos de produção | Disco no Render (ação externa) |
| Segredos | `.env*` gitignored (**CONFIRMADO**) | Sim, 100% distintos | Todos os secrets separados | Comprometimento total | Painéis dos serviços (ação externa) |
| iOS | URL em 3 níveis (**CONFIRMADO**) | Não exige código; exige build/config | `ZROK_API_URL` de staging no scheme/Xcode ou plist | App de teste validando contra produção | Build específico para staging (ação externa) |

---

## 6. Estratégia de PostgreSQL e migrations

### Estado verificado
| Verificação | Resultado | Marcação |
|---|---|---|
| `prisma/migrations` existe? | Não, e **nunca existiu no Git** | CONFIRMADO (Missão 5) |
| Scripts `migrate`/`db push` no npm? | Nenhum | CONFIRMADO |
| Banco **local** sincronizado com schema? | `prisma migrate diff --from-url <local> --to-schema-datamodel schema.prisma --script` → **"-- This is an empty migration."** (EXIT 0) | CONFIRMADO (teste somente leitura) |
| Produção sincronizada com schema? | Impossível verificar daqui | NÃO CONFIRMADO |
| Como o schema foi aplicado originalmente | Provável `db push` manual; método exato desconhecido | NÃO CONFIRMADO |

### Recomendação segura de baseline (RECOMENDAÇÃO — não executada)
**Condição prévia obrigatória:** provar que o banco alvo está em sincronia com `schema.prisma` via `migrate diff` (como foi feito localmente). Sem isso, a baseline é **insegura**.

1. **Nunca** usar `migrate dev`/`db push` contra produção.
2. Gerar a baseline sem aplicar SQL: `prisma migrate diff --from-url <banco> --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/0_init/migration.sql` (somente geração de arquivo).
3. Registrar como já aplicada: `prisma migrate resolve --applied "0_init"` (escreve apenas na tabela `_prisma_migrations`; não altera tabelas de dados).
4. **Validar antes e depois:** repetir `migrate diff` (deve continuar vazio) e `prisma migrate status` (deve listar `0_init` como aplicada).
5. Para produção: executar passos 2–4 **somente após** `migrate diff --from-url <produção> --to-schema-datamodel` provar sincronia (leitura; exige ambiente autorizado). Se o diff mostrar divergência → **parar** e reconciliar manualmente (decisão humana).
6. Futuro: `prisma migrate deploy` (idempotente) no build do Render, apenas após staging validar a migration.
7. **Evitar perda de dados:** migrations somente aditivas no início; nunca `migrate reset` fora de ambiente descartável; revisão de SQL gerado antes de aplicar.

---

## 7. Estratégia de armazenamento `.3105`

### Estado verificado
- Escrita: `admin.controller.ts:132` → `StorageService.saveFile` (atómica: tmp + rename, UUID, SHA-256) — **CONFIRMADO**.
- Leitura: `api.controller.ts:84` (download) e `admin.controller.ts:200` — **CONFIRMADO**.
- Nenhuma integração S3/objeto/blob no código (grep vazio) — **CONFIRMADO**.
- Caminho 100% local via `STORAGE_PATH` — **CONFIRMADO**.
- Persistência no Render: **NÃO CONFIRMADO** (filesystem efêmero é o padrão de services sem disco).

### Comparação de alternativas
| Alternativa | Vantagens | Limitações | Impacto no código | Impacto financeiro | Risco de perda | Complexidade |
|---|---|---|---|---|---|---|
| **1. Disco persistente do Render** | **Zero mudança de código** (só `STORAGE_PATH`); arquitetura atual intacta | Ligado a 1 instância/serviço; backups próprios | Nenhum | Custo adicional de disco (valor a confirmar no painel) | Baixo se disco configurado; **alto se não configurado** | Muito baixa |
| **2. S3-compatível** | Durável, independente de instância, escalável | Exige mudança em `StorageService` (put/get/presigned), credenciais novas, latência | Média-alta (refatorar `saveFile`/`getFilePath`/`getFileBuffer` + controllers) | Custo por armazenamento+transferência | Muito baixo | Alta |
| **3. Solução já usada pelo projeto** | Não existe (grep vazio) | — | — | — | — | — |

**Recomendação:** **disco persistente do Render** para staging e produção primeiro — é a única que preserva o código atual sem refatoração e resolve o risco imediato. S3 fica como evolução futura se houver múltiplas instâncias ou requisito de backup gerenciado. *Não foram consultados preços atuais — valores a verificar nos painéis (ação externa).*

---

## 8. Matriz de testes de homologação

Legenda: **A** = automatizável · **M** = manual

### 8.1 Licenças
| # | Teste | Pré-condições | Procedimento (alto nível) | Resultado esperado | Evidência de aprovação | A/M |
|---|---|---|---|---|---|---|
| L1 | Ativação de licença válida | Key criada em staging | POST ativação via API/iOS | Status ACTIVE, token emitido | Registro em `LicenseKey`+`Device` no banco staging | A |
| L2 | Licença expirada | Key com `expiresAt` no passado (criada com duração mínima) | Validar | Erro "License expired", status EXPIRED | Resposta 4xx + estado EXPIRED no DB | A |
| L3 | Licença pausada | Key pausada via admin | Validar | Bloqueio + aviso "License Paused" no iOS | Estado PAUSED no DB + UI no app | A+M |
| L4 | Licença revogada | Key revogada | Validar | Erro, iOS volta à tela "Enter Your Key" com "License Revoked" | Chave removida do Keychain (verificação no app) | A+M |
| L5 | Reativação de pausada | Key pausada | Reativar via admin/bot | Status ACTIVE com tempo restante preservado | `expiresAt` coerente no DB | A |
| L6 | Erro de rede | Staging desligado ou bloqueio de rede | Validar licença | Mensagem de rede; **licença local não apagada** | Estado do Keychain/UserDefaults preservado (app) | M |
| L7 | Persistência e revalidação | Licença ativa | Reabrir app / mudar de cena | Revalidação automática (`validateStoredLicense`) | Log/estado sem logout indevido | M |
| L8 | Estados ponta a ponta (6 estados) | Todos os cenários | Percorrer ACTIVE→PAUSED→REVOKED→EXPIRED→NETWORK ERROR | Consistência iOS↔API↔DB↔Telegram | Mesmo status observado nas 3 camadas | A+M |

### 8.2 Patches `.3105`
| # | Teste | Procedimento | Resultado esperado | Evidência | A/M |
|---|---|---|---|---|---|
| P1 | Upload | Enviar `.3105` válido via painel | Criado com `storageKey`+`sha256` | Registro em `Resource`/`ResourceVersion` | A |
| P2 | Validação | Enviar arquivo sem magic `3105PATCH\0` | Rejeição 4xx | Erro de validação, nada salvo | A |
| P3 | Download | Baixar resource publicado | Bytes íntegros | SHA-256 bate com o registrado | A |
| P4 | Integridade | Verificar bplist/codec | Pacote válido | `patch_package_codec` PASS em staging | A |
| P5 | Falha em transação | Interromper criação (ex.: erro simulado) | Rollback | Sem registro órfão de `Resource` sem versão | A |
| P6 | Recuperação | Repetir após falha | Sucesso na nova tentativa | Dados consistentes | A |
| P7 | **Persistência após reinício/redeploy** | Upload → reiniciar service → download | Arquivo continua disponível | Download OK após restart (**teste crítico, NÃO CONFIRMADO hoje**) | A |

### 8.3 Backend e banco
| # | Teste | Resultado esperado | Evidência | A/M |
|---|---|---|---|---|
| B1 | Conexão PostgreSQL de staging | `SELECT` funciona | Health + query real | A |
| B2 | Consultas Prisma | CRUD correto | Logs sem erro P1001/P2022 | A |
| B3 | Criação/leitura de registros | Persistência real | Dados visíveis após novo processo | A |
| B4 | Indisponibilidade do banco | Erro tratado, sem crash em loop | Log de erro + health degradado (não morte silenciosa) | A |
| B5 | Compatibilidade schema↔migrations | `migrate status` limpo + `migrate diff` vazio | Saída dos comandos Prisma | A |

### 8.4 Painel web
| # | Teste | Resultado esperado | Evidência | A/M |
|---|---|---|---|---|
| W1 | Login admin | Token JWT de staging | Sessão funcionando | A |
| W2 | Comunicação com staging | `VITE_API_URL` correta | Requisições vão ao staging (verificar no log do backend) | A |
| W3 | Operações admin | CRUD de licenças/recursos | Registros alterados no DB de staging | A |
| W4 | Tratamento de erros | Mensagens amigáveis, sem stack trace | UI sem vazamento de erro interno | M |

### 8.5 Telegram
| # | Teste | Resultado esperado | Evidência | A/M |
|---|---|---|---|---|
| T1 | Inicialização do bot de staging | Bot responde `/start` | Mensagem do bot **de teste** | M |
| T2 | Separação de token | Bot distinto do de produção | Token diferente configurado (sem exibir) | M |
| T3 | Permissões | Não-admin bloqueado | Resposta "ACCESS DENIED" | M |
| T4 | Operações de licença | Pausar/revogar altera DB de **staging** | Estado no DB de staging; **produção intocada** | M |
| T5 | Proteção acidental | Nenhuma operação atinge produção | Bot/token/DB 100% de staging | M |

### 8.6 iOS
| # | Teste | Resultado esperado | Evidência | A/M |
|---|---|---|---|---|
| I1 | Configuração de homologação | `ZROK_API_URL`/`ZrokAPIUrl` de staging ativo | Requests no log do backend de staging | M |
| I2 | Comunicação com staging | Ativação funciona contra staging | L1 aprovado a partir do app | M |
| I3 | Ativação e validação | Estados corretos no app | UI reflete estado real do DB | M |
| I4 | Download de patches | Patch baixado íntegro | SHA-256 conferido no app | M |
| I5 | Indisponibilidade de rede | Sem apagar licença local | L6 aprovado | M |

---

## 9. Plano de CI/CD e observabilidade

### Estado verificado (Missão 5 — CONFIRMADO)
- Apenas `ios-build.yml` e `ios-share.yml` (disparo manual por tag/`workflow_dispatch`).
- Nenhum `npm test` de backend em CI; nenhum deploy automático; sem `render.yaml`.

### Pipeline futura proposta (RECOMENDAÇÃO — não criada)
| Job | Conteúdo | Serviços |
|---|---|---|
| `backend-typecheck` | `npm ci` + `npm run build` (tsc) | — |
| `backend-test-mock` | Suítes com mock (não exigem DB) | — |
| `backend-test-integration` | Suítes reais (`license`, `live_integration_flow`) | `postgres:15` service + env de teste |
| `prisma-validate` | `prisma validate` + `migrate diff` contra service PG (deve ser vazio) | `postgres:15` |
| `web-build` | Build Vite do painel | — |
| Deploy staging | **Manual** (após aprovação); produção continua manual | — |

### Observabilidade e rollback
- **Logs:** health `/api/health`; logs de erro com código de exceção Prisma (P1001 = conexão) **sem** imprimir URLs/credenciais; alerta para falhas consecutivas de conexão.
- **Monitoramento:** verificar erro "Can't reach database server" como métrica de falha de rede/SSL.
- **Rollback de deploy:** Render mantém deploys anteriores — promover versão anterior (ação no painel); rollback de banco: migrations somente aditivas + backup antes de `migrate deploy`.
- **Critérios de promoção staging→produção:** (a) matriz da Seção 8 100% aprovada em staging; (b) `migrate diff` vazio em staging; (c) testes CI verdes; (d) nenhum P0 por 24h; (e) backup de produção confirmado.

---

## 10. Plano de execução por fases (futura Missão 7+)

| Fase | Objetivo | Arquivos/serviços envolvidos | Pré-requisitos | Riscos | Validação | Critério de conclusão | Ação externa? |
|---|---|---|---|---|---|---|---|
| **1. Segurança e isolamento** | Contas/secrets de staging separados | Painéis Render/Supabase/GitHub | Autorização do dono | Vazamento cruzado de secrets | Checklist de variáveis distintas | Nenhum secret compartilhado | **Sim** (Supabase, Render) |
| **2. Banco e migrations** | Baseline versionada | `backend/prisma/` (nova pasta `migrations`) | `migrate diff` vazio no alvo | Baseline incorreta se schema divergir | `migrate status` + diff vazio | Migrations versionadas e aplicadas em staging | **Sim** (criar DB de staging) |
| **3. Persistência de arquivos** | Disco em `STORAGE_PATH` | Config do Render (env) | Plano escolhido (disco) | Perda de arquivos | Teste P7 (upload→restart→download) | Arquivos sobrevivem a redeploy | **Sim** (disco no Render) |
| **4. Backend de staging** | Service Render separado | `backend/` (sem mudança de código) | Fases 1–3 | Apontar para DB errado | Health + B1–B5 | API de staging estável 24h | **Sim** |
| **5. Painel e Telegram de staging** | Builds/bots separados | `web/` (`VITE_API_URL`), bot novo | Backend de staging | Bot errado operando produção | W1–W4, T1–T5 | Painel e bot de staging operacionais | **Sim** (Vercel, BotFather) |
| **6. Integração iOS** | Build apontando para staging | `ZROK_API_URL` no scheme/plist | Backend de staging | App de produção apontando p/ staging | I1–I5 | Ativação real funcionando via staging | **Sim** (build/assinatura) |
| **7. E2E** | Matriz completa | Todos | Fases 1–6 | Falsa aprovação | Seção 8 inteira aprovada | Relatório de homologação assinado | Não |
| **8. Promoção** | Staging→produção | Produção | Fases 1–7 | Regressão em produção | Critérios Seção 9 | Decisão humana registrada | **Sim** |

Ordem priorizada conforme exigido (isolamento → banco → storage → backend → painel/bot → iOS → E2E → promoção).

---

## 11. Riscos e bloqueadores

| # | Risco/Bloqueador | Marcação |
|---|---|---|
| 1 | 21 arquivos modificados **não commitados** — risco de perda total do trabalho acumulado | RISCO IDENTIFICADO (ação humana: commit é proibido nas missões) |
| 2 | Produção Supabase nunca verificada (host, porta, SSL, sincronia de schema) | NÃO CONFIRMADO / DEPENDE DE AÇÃO EXTERNA |
| 3 | Persistência de disco no Render nunca verificada | NÃO CONFIRMADO |
| 4 | Sem migrations versionadas → qualquer atualização futura é arriscada | CONFIRMADO (ausência) |
| 5 | `.env.example` incompleto (`ZROK_HMAC_SECRET`, `DIRECT_URL`) → novo ambiente falha no startup | RISCO IDENTIFICADO (Missão 5) |
| 6 | Sem CI de backend → regressões podem passar despercebidas | CONFIRMADO (ausência) |
| 7 | Custos de novos recursos (disco, projeto Supabase) não consultados | DEPENDE DE AÇÃO EXTERNA |

---

## 12. Decisões que dependem de autorização humana

1. Criar projeto Supabase de homologação e obter as URLs (sem expor credenciais).
2. Criar/configurar service Render de staging + disco persistente.
3. Criar bot Telegram de teste (@BotFather) e definir `TELEGRAM_ADMIN_IDS`.
4. Deploy separado do painel web (Vercel) com `VITE_API_URL` de staging.
5. Executar a baseline de migrations (gerar pasta + `migrate resolve`) — exige aprovação explícita.
6. Commitar os 21 arquivos modificados (proibido nas missões; decisão do usuário).
7. Escolha final disco vs. S3 (recomendação: disco; confirmar custos).
8. Definir quando promover staging→produção.

---

## 13. Evidências e comandos de inspeção utilizados

Todos somente leitura:
- `pwd`, `git branch --show-current`, `git log -1`, `git status --short`, `git diff --stat`
- `grep` por URLs no iOS (`RemoteAppConfigSyncService.swift`, `App.swift`), no web (`api.ts`) e no backend (`app.ts`)
- `grep` por `initBot`, `STORAGE_PATH`, `saveFile`/`getFilePath`/`getFileBuffer`
- `grep -riE "s3|aws-sdk|minio|blob|bucket"` em `backend/src` (vazio)
- `ls backend/uploads`, `grep uploads .gitignore`
- `prisma validate` (Missão 4), `prisma migrate diff --from-url <local> --to-schema-datamodel` (exit 0, SQL vazio)
- Resultados de testes das Missões 3–4 (112 PASS; 59 com banco real)

---

## 14. Limitações da auditoria e verificação de integridade

### Limitações
- Sem acesso aos painéis Render/Supabase/GitHub/Telegram → configuração de produção **NÃO CONFIRMADA**.
- Sem dispositivo iOS/macOS → testes de app **não executados**.
- Nenhum teste que altere dados persistentes foi executado nesta missão.
- Custos de serviços não consultados.

### Verificação de integridade (estado final)
| Item | Estado inicial | Estado final | Confirmação |
|---|---|---|---|
| Branch / commit | `main` / `afdbb71` | `main` / `afdbb71` | ✅ idêntico |
| Modificados rastreados | 21 (1423+/215-) | 21 (1423+/215-) | ✅ preservados |
| Não rastreados | 5 | 5 + `AUDITORIA_MISSAO_6.md` = 6 | ✅ único arquivo criado |
| Banco/serviços externos | — | nenhum comando modificador executado | ✅ |
| Credenciais expostas | — | nenhuma | ✅ |

*Missão 6 concluída: apenas planejamento. Staging NÃO está pronto — esta missão produziu o plano para a Missão 7.*
