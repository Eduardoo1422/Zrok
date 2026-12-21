# Guia de homologação do armazenamento no Render (Missão 23 — Etapa 6)

> **Somente Dashboard (Missão 24):** todos os passos abaixo usam **exclusivamente
> o Dashboard do Render** (abas *Environment*, *Disk* e *Logs*). **Nenhum passo
> exige Shell/SSH** — o usuário não dispõe de acesso ao Shell, e nada aqui
> depende dele.
>
> **Escopo:** procedimento operacional de **configuração manual** para o
> operador. **NENHUMA alteração foi feita aqui no Render, no Supabase ou em
> qualquer serviço de produção** — este guia é o passo a passo a ser executado
> *pelo operador*, com autorização, quando a homologação for realizada.
> **Nenhuma credencial, variável, ID ou caminho foi inventado**: tudo abaixo é
> valor existente no código (`backend/src/config/index.ts`,
> `backend/src/services/storage/driver.ts`, `backend/src/app.ts`) ou um
> *exemplo* marcado como tal (mesmos exemplos de
> `docs/STORAGE_PERSISTENTE_RENDER.md`).
>
> **Base técnica:** `docs/STORAGE_PERSISTENTE_RENDER.md` (Missão 22 — Etapa 5).
> Solução escolhida: **Render Persistent Disk + `STORAGE_DRIVER=local`**.

---

## 1. Identificar o serviço

1. Dashboard do Render → conta do projeto → lista de serviços → identificar o
   **serviço do backend** (o que roda o `npm start`/`node` do diretório
   `backend/`; é ele que recebe `POST /api/v1/admin/resource` e
   `POST /api/v1/client/resource/:id/download`).
2. Anotar (para uso interno do operador, **não publicar**):
   - nome/ID do serviço no Render;
   - branch/região em que ele roda;
   - se já existe algum **Disk** anexado (menu *Disk* do serviço).
3. Confirmar que se trata do ambiente de homologação pretendido antes de
   qualquer alteração. **Este guia não identifica nem acessa ambientes por você.**

## 2. Configurar o armazenamento (disco persistente)

1. No serviço do backend → **Disk** → *Add Disk*.
2. Definir um **nome** para o disco e um **tamanho** (a tabela de preços
   atual está em render.com/pricing — verificar; os planos típicos começam
   em 1 GB). O disco é **separado do deploy do serviço**: deploys e restarts
   futuros **não apagam** o que estiver nele.
3. O Render monta o disco automaticamente no boot do serviço no **mount
   path** definido no passo 3.
4. **Alternativa documentada (não recomendada):** manter o serviço *sem* disco
   — nesse caso o filesystem continua efêmero e os pacotes são perdidos a
   cada deploy/restart (é exatamente o estado atual descrito em
   `docs/STORAGE_PERSISTENTE_RENDER.md` §2).

## 3. Definir o caminho (mount path)

1. Escolher o mount path do disco. **Exemplo documentado**
   (o mesmo de `docs/STORAGE_PERSISTENTE_RENDER.md` §4 — o valor final é
   **decisão do operador**): `/data/uploads`.
2. Regras obrigatórias:
   - **Não** apontar para o diretório de trabalho do serviço (efêmero);
   - **Não** usar `/tmp`, `/var/tmp` ou `/private/tmp` (efêmeros — o boot
     emite aviso explícito, item 6);
   - Usar o **mesmo** caminho em todo o ciclo (upload, download e restarts)
     — as referências do banco (`storageKey` em `resourceVersion`) continuam
     válidas apenas se o **mesmo** diretório persistente for usado.

## 4. Configurar as variáveis de ambiente

No serviço do backend (Dashboard do Render → aba **Environment** → *Environment Variables*), definir:

| Variável | Valor | Origem comprovada |
|---|---|---|
| `STORAGE_DRIVER` | `local` | `backend/src/config/index.ts` (padrão `local`); driver `s3` lança erro explícito até ser implementado |
| `STORAGE_PATH` | o mount path do passo 3 (exemplo: `/data/uploads`) | `backend/src/config/index.ts` (padrão `./uploads`, efêmero no Render) |

Observações:
- Se `STORAGE_DRIVER` for omitido, o padrão é `local` — mas **declare-o
  explicitamente** para que a configuração fique visível na homologação.
- **Não** definir nenhuma outra variável para o driver local: ele não usa
  credenciais. (Variáveis S3 (`S3_BUCKET`, `AWS_*`, etc.) **só** entram em
  jogo se/ quando o driver S3 for implementado — `STORAGE_PERSISTENTE_RENDER.md` §6.)
- **Não** alterar `.env` do repositório: variáveis de produção são
  configuradas **no Render**, não no arquivo.

## 5. Permissões

1. O processo do serviço precisa de **leitura e escrita** no mount path — o
   driver faz `mkdirSync(recursive)` e escrita atômica (`.tmp` + `rename`),
   portanto exige permissão de criação de arquivos e de renomeação no
   diretório.
2. Após montar o disco e reiniciar, se as permissões estiverem erradas a
   sonda de boot falha com o erro do sistema (`EACCES`/`EPERM`) e o serviço
   **não sobe** — a mensagem aparece no log (item 10). Corrigir permissões do
   diretório/ponto de montagem e reiniciar.
3. Não há etapa de "permissão de arquivo" adicional: os `.3105` são servidos
   pelo próprio processo (download relê o arquivo e confere SHA-256), não por
   servidor de arquivos estático.

## 6. Validação da inicialização (init)

Após deploy/restart com as variáveis do passo 4, o serviço executa
`verifyStorageReady()` **antes** de aceitar conexões (`backend/src/app.ts`).
As linhas de log ficam visíveis na aba **Logs** do Dashboard (filtro por
`[storage]`):

1. **Log esperado (sucesso):**
   ```
   [storage] driver=local basePath=<mount path> status=ok (sonda write/read/sha/remove)
   ```
2. **Aviso (não bloqueia, mas exige atenção):**
   ```
   [storage] AVISO: STORAGE_PATH (...) está em diretório EFÊMERO (...) — os pacotes .3105 serão PERDIDOS a cada deploy/restart...
   ```
   Se esse aviso aparecer, o disco **não** está configurado (passos 2–4)
   — voltar e corrigir antes de homologar.
3. **Falha (serviço NÃO sobe):**
   ```
   [storage] FATAL — armazenamento não utilizável: <motivo>
   ```
   O processo termina com `exit(1)`. Nunca deve haver backend "no ar" com
   armazenamento inutilizável.
4. Critério de aceite do init: **linha `status=ok` presente, aviso de efêmero
   ausente, nenhum `FATAL`.**

## 7. Persistência pós-reinicialização

1. Enviar um `.3105` de teste pelo painel (ou `curl` autenticado em
   `POST /api/v1/admin/resource`) e anotar `storageKey` e SHA-256.
2. Reiniciar o serviço (Render → *Restart*) e repetir a verificação do
   item 6 (o log deve continuar `status=ok`, sem aviso efêmero).
3. Baixar o mesmo recurso (`POST /api/v1/client/resource/:id/download`) e
   conferir que o SHA-256 devolvido é **idêntico** ao registrado.
4. Repetir o passo 3 após um **novo deploy** (não só restart) — é o teste
   que comprova que o disco sobrevive ao deploy.
5. **Sem Shell/SSH:** a verência de persistência se faz 100% pelo Dashboard
   (enviar → reiniciar → baixar e conferir SHA-256 nos passos 2–4 acima; o
   arquivo sobreviveu ao restart é provado pelo download idêntico). Se o
   operador quiser inspeção extra de arquivos, usar apenas o que o próprio
   Dashboard expõe (aba *Logs* do serviço) — **nenhum passo deste guia
   exige Shell do Render**.
6. **Critério de aceite:** upload → restart → deploy → download, com SHA-256
   conferido em todas as etapas.

## 8. Mesmo storage em upload e download

1. O backend resolve o driver **uma única vez** (`getStorageDriver()`
   memoizado) e usa a mesma resolução em upload e download — não há como um
   passo gravar num storage e outro ler de outro.
2. Prova operacional: repetir o ciclo do item 7 e conferir que o arquivo
   enviado é exatamente o baixado (bytes + SHA-256).
3. Confirmar no log do boot que `basePath` é o mesmo valor em todas as
   execuções (itens 6.1 e 7.2).

## 9. Recuperação de arquivos

Cenários e procedimentos (todos documentados em
`docs/STORAGE_PERSISTENTE_RENDER.md` §5):

1. **Disco recém-montado, arquivos antigos no disco efêmero antigo:**
   copiar para o disco novo (`cp -a <antigo>/uploads/* <mount path>/`) e
   conferir cada arquivo com `sha256sum` contra `resourceVersion.sha256` no
   banco. Alternativa: re-upload de cada `.3105` pelo painel + republicação.
2. **Arquivos já perdidos (efêmero apagou):** não há recuperação automática
   — re-upload dos `.3105` de origem pelo painel e republicação (pendência
   declarada na Missão 21 para os 6 pacotes históricos).
3. **Divergência de SHA após cópia:** o download recusa com
   `INTEGRITY_ERROR` — nada quebrado é servido; refazer a cópia/re-upload.
4. **Arquivo ausente mas referência no banco:** download responde
   `STORAGE_ERROR` — re-upload + republicação.
5. **Nunca** "consertar" renomeando arquivos: o nome do arquivo **é** a
   `storageKey` (UUID puro) — renomear quebra a referência do banco.

## 10. Identificação de erros nos logs

Padrões a procurar no log do serviço (todos literalmente do código):

| Padrão no log | Significado | Ação |
|---|---|---|
| `[storage] driver=local basePath=... status=ok (sonda write/read/sha/remove)` | init saudável | — |
| `[storage] AVISO: STORAGE_PATH (...) está em diretório EFÊMERO (...)` | disco não configurado / caminho errado | voltar aos passos 2–4 |
| `[storage] FATAL — armazenamento não utilizável: ...` | boot abortado (`exit(1)`) | ler o motivo após os dois-pontos e corrigir (ex.: permissão `EACCES`, sonda SHA divergente) |
| `Storage driver "s3" não está habilitado: ...` | `STORAGE_DRIVER=s3` sem driver implementado | usar `local` (ou implementar S3 conforme §6 do doc de armazenamento) |
| `Storage driver desconhecido: "<valor>" (valores aceitos: local)` | valor inválido em `STORAGE_DRIVER` | corrigir a variável |
| `Invalid storage key: ...` / `Invalid file path: path traversal detected` | tentativa de chave/caminho inválida (segurança) | verificar o chamador; não é falha de disco |
| `File not found` (download) → resposta `STORAGE_ERROR` | referência no banco sem arquivo | re-upload + republicação (item 9.4) |
| `INTEGRITY_ERROR` (download) | SHA-256 do arquivo difere do registrado | arquivo corrompido/trocado: re-upload + republicação (item 9.3) |
| `sonda de armazenamento falhou na leitura (SHA-256 divergente)` | storage não consegue ler o que escreveu | falha de disco/monitor — investigar antes de aceitar a homologação |

**Coleta segura:** ao compartilhar logs para diagnóstico, incluir apenas as
linhas acima (mensagem + timestamp). **Não** incluir conteúdo de `.3105`,
tokens de API, chaves, `DATABASE_URL`, credenciais do bot ou variáveis
com segredos — os padrões acima não contêm nenhum segredo por construção.

---

## Checklist resumo de aceite (homologação do armazenamento)

- [ ] Serviço do backend identificado (item 1)
- [ ] Disk criado e montado no boot (item 2)
- [ ] `STORAGE_PATH` = mount path, fora de diretórios efêmeros (item 3)
- [ ] `STORAGE_DRIVER=local` e `STORAGE_PATH` declarados no Render (item 4)
- [ ] Permissões OK (sonda de boot sem `EACCES`/`EPERM`) (item 5)
- [ ] Log de init: `status=ok`, **sem** aviso efêmero, **sem** `FATAL` (item 6)
- [ ] Upload → restart → deploy → download com SHA-256 idêntico (item 7)
- [ ] Mesmo `basePath` e mesmo arquivo em upload/download (item 8)
- [ ] Procedimento de recuperação conhecido do operador (item 9)
- [ ] Padrões de erro reconhecidos no log (item 10)

## 5. Storage no Supabase (Missão 25) — alternativa ao Persistent Disk

O backend agora suporta `STORAGE_DRIVER=supabase` (driver `SupabaseStorageDriver`
em `backend/src/services/storage/driver.ts`), mantendo `local` como padrão.
Variáveis a adicionar no Dashboard (somente com `STORAGE_DRIVER=supabase`):

| Variável | Valor esperado |
|---|---|
| `STORAGE_DRIVER` | `supabase` |
| `SUPABASE_URL` | `https://jshkwsajvxawvreuernv.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key do projeto `3105` (Dashboard → API → service_role) |
| `SUPABASE_STORAGE_BUCKET` | `zrok-external-patches` (já criado, privado) |

- NÃO definir `STORAGE_PATH` com driver remoto.
- O bucket é privado, `file_size_limit=52428800` (50 MiB) e aceita apenas
  `application/octet-stream`.
- O service role key nunca é enviada ao iOS/painel; logs sanitizados.
- Detalhes e testes: seção 8 de `docs/STORAGE_PERSISTENTE_RENDER.md`.
