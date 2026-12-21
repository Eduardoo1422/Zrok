# Armazenamento persistente de pacotes `.3105` (Missão 22 — Etapa 5)

> **Escopo:** preparação e documentação. **NENHUMA alteração foi feita no
> Render, no Supabase ou em qualquer serviço de produção.** Nenhuma
> credencial foi criada, inventada ou modificada.

## 1. Estado atual do código (como está hoje)

| Item | Estado |
|---|---|
| Driver | `backend/src/services/storage/driver.ts` — interface `StorageDriver` (M21) |
| `STORAGE_DRIVER` | variável de ambiente, padrão `local` (`backend/src/config/index.ts`) |
| `STORAGE_PATH` | variável de ambiente, padrão `./uploads` (relativo ao cwd do serviço) |
| Upload | `StorageService.save()` → escrita atômica (`.tmp` + `rename`) + SHA-256 calculado |
| Download | `GET/POST` de download relê o arquivo, recalcula SHA-256 e compara com o registrado (`INTEGRITY_ERROR` em divergência; `STORAGE_ERROR` se ausente) |
| Remoção | `StorageService.deleteFile()` (idempotente) |
| Validação de chave | `validateStorageKey()` — UUID, sem separadores de caminho; `resolve()` ancora o caminho no base dir (anti path-traversal) |
| Persistência das referências | `storageKey` gravado em `resourceVersion` no banco — arquivos e referências continuam válidos sem migração desde que o **mesmo** diretório persistente seja usado |
| Prontidão no boot (M22) | `verifyStorageReady()` chamado por `startServer()` **antes** de `listen`: driver mal configurado → **erro explícito e boot interrompido**; sonda gravar→ler→SHA→remover; aviso explícito se `STORAGE_PATH` estiver em diretório efêmero conhecido (`/tmp`, `/var/tmp`, `/private/tmp`) |
| `STORAGE_DRIVER=s3` | **erro explícito** na primeira operação (`s3 não está habilitado…`) — nunca fallback silencioso |
| `STORAGE_DRIVER` desconhecido | erro explícito (`valores aceitos: local`) |

**Regra mantida:** upload e download usam **o mesmo** driver/resolução
(`getStorageDriver()` memoizado), não há como um passo gravar num storage e
outro ler de outro.

## 2. Por que o storage atual é efêmero no Render

No Render, o filesystem do serviço (o diretório de trabalho) é **efêmero**:
é recriado a cada deploy e perdido a cada restart. Com `STORAGE_PATH=./uploads`
(os valores atuais), todo pacote `.3105` enviado é apagado nessas operações,
mantendo-se no banco referências (`storageKey`) a arquivos que não existem
mais — resultando em `STORAGE_ERROR` no download e bloqueio de publicação.

## 3. Comparação: Render Persistent Disk vs S3

| Critério | **Persistent Disk (Render)** | **S3 (ou compatível)** |
|---|---|---|
| **Custo** | Valor fixo mensal por tamanho alocado (tabela atual em render.com/pricing — verificar; típicos planos de 1 GB em diante) + tráfego de rede | Pago por armazenamento + requisições + transferência (custo variável; camada grátis limitada) |
| **Simplicidade** | **Máxima:** monta um disco, aponta `STORAGE_PATH` para o ponto de montagem, `STORAGE_DRIVER=local` continua igual. Zero código novo | Requer instalar `@aws-sdk/client-s3`, implementar `S3StorageDriver`, configurar credenciais, região, bucket e política de acesso |
| **Durabilidade** | Discos gerenciados do provedor (replicação do provedor; verificar SLA) | Alta (objetos replicados por padrão; versionamento opcional) |
| **Compatibilidade com o código atual** | **Total** — o driver `local` já é o comportamento byte a byte (escrita atômica, mesmas chaves) | **Nenhuma hoje** — o driver `s3` lança erro explícito até ser implementado; `path()` também não se aplica (pontos de serviço que usam caminho estão no relatório M21 §8) |
| **Backup/migração** | Cópia simples de arquivos | Export/import via ferramentas (rclone/aws cli) |
| **Risco de operação** | Baixo (sem novas credenciais a rotacionar) | Médio (novas chaves AWS: rotação, vazamento, custo acidental) |
| **Perda em updates** | **Não perde**: o disco é separado do deploy do serviço | Não perde (objeto externo) |

**Decisão documentada (recomendação, sem aplicar em produção):**
**Render Persistent Disk** — é a única opção que resolve a perda de arquivos
**sem alterar código nem inventar credenciais**, preservando a abstração
`StorageDriver` já existente. O driver S3 fica como opção futura quando
houver necessidade multi-região/objeto externo e credenciais reais fornecidas
pelo operador.

## 4. Configuração manual no Render (procedimento — NÃO executado aqui)

1. Dashboard do Render → serviço do backend → **Disk** → *Add Disk*
   (nome + tamanho, ex. 1 GB; ver tabela de preços atual).
2. Definir o **mount path** do disco, por exemplo `/data/uploads`
   (o Render monta o disco nesse caminho no boot do serviço).
3. No serviço, adicionar as variáveis de ambiente:
   - `STORAGE_DRIVER=local` (default; pode ficar ausente)
   - `STORAGE_PATH=/data/uploads`
4. **Não** apontar `STORAGE_PATH` para o diretório de trabalho do serviço
   (efêmero). Não usar `/tmp`.
5. Fazer deploy/restart do serviço (somente com autorização do operador).

### 4.1 Verificação de persistência após reinicialização

Após montar o disco e reiniciar:

1. Enviar um `.3105` de teste pelo painel (ou `curl` autenticado em
   `POST /api/v1/admin/resource`) e anotar o `storageKey`/SHA-256.
2. Reiniciar o serviço (Render → *Manual Deploy* ou *Restart*).
3. Conferir o log de boot: `[storage] driver=local basePath=/data/uploads status=ok (sonda write/read/sha/remove)` e **sem** o aviso de efêmero.
4. Baixar o mesmo recurso (`POST /api/v1/client/resource/:id/download`) e
   conferir que o SHA-256 devolvido é idêntico ao registrado.
5. Listar o disco (SSH do Render): `ls -la /data/uploads` — o arquivo da etapa 1 deve continuar lá.
6. Repetir o passo 4 após **um novo deploy** (não só restart).

## 5. Migração de arquivos existentes (se houver)

Se já existirem pacotes válidos no disco efêmero **antes** de migrar:

1. Montar o disco novo.
2. Copiar os arquivos: `cp -a <antigo>/uploads/* /data/uploads/` (ou
   re-upload de cada `.3105` pelo painel, o que recria os arquivos com
   novas `storageKey` e exige republicar).
3. Conferir cada arquivo: `sha256sum` deve bater com `resourceVersion.sha256`
   no banco. Divergência → re-upload + republicação (o download já recusa com
   `INTEGRITY_ERROR`, então nada quebrado é servido).
4. Não alterar o layout dos arquivos (nome = `storageKey` UUID puro) — as
   referências do banco continuam válidas.

Se o disco efêmero já perdeu os arquivos: não há recuperação automática —
re-upload dos `.3105` de origem pelo painel e republicação (pendência
declarada na Missão 21 para os 6 pacotes históricos).

## 6. Caminho S3 (o que seria necessário — NÃO implementado, sem credenciais)

1. `npm i @aws-sdk/client-s3` no backend.
2. Implementar `S3StorageDriver implements StorageDriver` em
   `services/storage/` (save/read/exists/remove; `path()` lança erro
   explícito — os pontos de serviço que usam caminho local precisam migrar
   para `read()`).
3. Variáveis novas (definidas pelo operador, com valores reais — **nada
   inventado**): `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT` (opcional),
   `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.
4. Trocar `resolveStorageDriver('s3')` pelo novo driver. Até lá, a seleção
   continua errando de forma explícita.

## 7. Garantias verificáveis (testes)

- `resolveStorageDriver('s3')` e valores desconhecidos **lançam** —
  `missao21_dynamic_catalog.test.ts` (caso 9).
- Sonda de prontidão gravar→ler→SHA→remover — `verifyStorageReady()`
  (Missão 22, Etapa 5).
- Download: `STORAGE_ERROR` (ausente) e `INTEGRITY_ERROR` (SHA divergente) —
  `missao14_contract.test.ts` (cenário H).
- Path traversal em `storageKey` — `resource.test.ts`.

## 8. Storage no Supabase (Missão 25) — alternativa ao Persistent Disk

O backend já tinha a abstração `StorageDriver` (`backend/src/services/storage/driver.ts`)
com driver `local` (padrão). A Missão 25 adicionou o driver `supabase`
implementado sobre a mesma interface — nenhuma segunda abstração foi criada e
o driver `local` continua funcionando (padrão de desenvolvimento).

### 8.1 O que foi implementado

- `SupabaseStorageDriver` em `backend/src/services/storage/driver.ts`:
  - `save(buffer)` → grava o objeto com nome = `storageKey` (UUID) e
    `upsert: false` (nunca sobrescreve); depois **relê o objeto** e
    confere o SHA-256 — em caso de divergência o objeto é removido e a
    operação falha (sem órfãos).
  - `read(storageKey)` → bytes; chave inexistente lança `File not found`.
  - `exists(storageKey)` → booleano; chaves inválidas nunca existem.
  - `remove(storageKey)` → idempotente.
  - `path(storageKey)` → lança erro explícito (drivers remotos não têm
    caminho local).
- `resolveStorageDriver('supabase')` habilitado; valores inválidos e `s3`
  continuam lançando erro explícito.
- Controllers (`api.controller.ts`, `admin.controller.ts`) e o script
  `run_live_integration.ts` migrados para `StorageService.getFileBuffer()` /
  `fileExists()` quando o driver não tem caminho local; downloads com
  driver local seguem usando `res.download(caminho)`.
- Teto por arquivo: `min(MAX_UPLOAD_SIZE, 50 MiB)` (teto do plano Free).
- Mensagens de erro sanitizadas (credenciais de JWT não vazam nos logs).

### 8.2 Variáveis de ambiente (backend/Render)

| Variável | Descrição | Observação |
|---|---|---|
| `STORAGE_DRIVER` | `local` (default) ou `supabase` | Seleciona o driver |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Obrigatório quando `STORAGE_DRIVER=supabase` |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key do projeto | Exclusiva do backend |
| `SUPABASE_STORAGE_BUCKET` | nome do bucket | Default: `zrok-external-patches` |
| `STORAGE_PATH` | base do driver local | Obrigatório só com `local` |

Nenhuma credencial administrativa é enviada ao iOS ou ao painel web.

### 8.3 Bucket

O bucket **`zrok-external-patches`** foi criado (apenas com a operação
autorizada desta missão) e é **privado**:

- `public: false`
- `file_size_limit: 52428800` (50 MiB, teto do plano Free)
- `allowed_mime_types: ["application/octet-stream"]`

O anon não o lista e não consegue enviar objetos (RLS).

### 8.4 Configuração manual no Render (procedimento — NÃO executado aqui)

1. Dashboard do Render → serviço do backend → *Environment*.
2. Definir (somente com `STORAGE_DRIVER=supabase`):
   - `STORAGE_DRIVER=supabase`
   - `SUPABASE_URL=https://jshkwsajvxawvreuernv.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY=<service role key do projeto 3105>` (copiar
     apenas no Dashboard; nunca em commit/log/relatório)
   - `SUPABASE_STORAGE_BUCKET=zrok-external-patches`
3. NÃO definir `STORAGE_PATH` (o driver remoto não usa caminho local).
4. Deploy/restart (somente com autorização do operador).
5. Verificação no boot: `[storage] driver=supabase ... status=ok (sonda write/read/sha/remove)`.

### 8.5 Testes

- Unitários (mockados): `backend/src/tests/supabase_storage_driver.test.ts`
  (save/read/exists/remove, chaves inválidas, teto de tamanho, erros
  sanitizados, bucket inexistente, sem órfãos).
- Integração real (controlada, com o .3105 da fixture): `backend/src/tests/supabase_storage_driver_real.test.ts`
  (requer `SUPABASE_STORAGE_REAL=1`); executado com sucesso em
  20/12/2026 contra o projeto `3105`.
