# Relatório de Reconciliação — Missão 26 (FASE 3)

**Data:** 20/12/2026 · **Escopo:** banco (PostgreSQL via Prisma) × storage local × bucket Supabase.

Metodologia: leitura dos registros `Resource`/`ResourceVersion` via Prisma Client
(credenciais apenas do `.env` local, sem alteração de dados), verificação dos
arquivos no storage local (`STORAGE_PATH`, padrão `./uploads`, resolvido em
`backend/uploads`) e listagem dos objetos do bucket `zrok-external-patches`
(listagem via service role, leitura apenas). Nenhum objeto foi criado, removido
ou sobrescrito; nenhum registro foi alterado.

## 1. Dados do banco

- 105 registros em `Resource`, 105 versões em `ResourceVersion` (todas `1.0.0`).
- Nomes de arquivo das versões: `live-test.3105` (1), `test-patch.3105` (103),
  `validacao.3105` (1).
- Cada versão referencia um `storageKey` (UUID) e um `sha256` (64 hex).

## 2. Storage local (driver `local`, padrão)

- Diretório verificado: `/home/guest/Zrok-primeira-versão/backend/uploads`.
- Arquivos presentes: 2.
  - `8a430607-25d1-491f-8096-0943eb99a18a`
  - `fdba486a-efb7-4ff1-bccd-c65d5c17044a`
- Ambos conferem com o banco: SHA-256 igual (`sha256Match=true`) e tamanho igual
  (`sizeMatch=true`).
- Versões sem arquivo local: 103 (todas exceto as duas acima).

## 3. Bucket Supabase (`zrok-external-patches`)

- Objetos listados: 0.
- Nenhum `storageKey` do banco existe como objeto no bucket.
- Objetos órfãos no bucket (não referenciados por nenhuma versão): 0.

## 4. Conclusão

| Verificação | Resultado |
|---|---|
| Versões com arquivo local e hash/tamanho conferidos | 2 / 105 |
| Versões sem arquivo local | 103 / 105 |
| Objetos no bucket Supabase | 0 |
| Objetos órfãos no bucket | 0 |
| Divergências de hash/tamanho em arquivos existentes | 0 |
| Fontes dos 103 arquivos ausentes | não encontradas no disco nem nos backups |

Consequência: os 103 patches referenciados pelo banco ainda não foram
migrados para o storage local ou para o bucket Supabase. O backfill real
(exige os arquivos-fonte e autorização específica) está registrado como
pendente na missão 26.
