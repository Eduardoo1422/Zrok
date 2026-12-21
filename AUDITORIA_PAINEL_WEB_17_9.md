# AUDITÓRIA DO PAINEL WEB — MISSÃO 17.9

**Data:** 2026-12-17 · **Escopo:** `web/` (React 19 + Vite 8 + TS + Vitest) × `backend/src` (Express + Prisma + PostgreSQL local)

---

## 1. Arquitetura do frontend (estado auditado)

```
web/src/
├── App.tsx                  # sem react-router: navegação por useState<TabType>
├── index.css                # DESIGN SYSTEM (CSS vars, ~660 linhas)
├── services/api.ts          # fetch puro + Bearer do localStorage
├── types/index.ts           # AuthUser, Category, Resource, ResourceVersion, Feature
├── utils/format.ts          # NOVO 17.9: formatBytes/shortSha/validatePatchFile
├── components/              # Login, Header, Sidebar, Toast
│   └── views/               # Dashboard, Patches(Gestão de HS), Resources(Patches .3105),
│                            # Categories, AppEditor, Settings (+ Features/LicenseKeys = código morto)
└── test/                    # setup.ts, api.test.ts, navigation.test.tsx
```

- **Sessão:** `localStorage` (`zrok_admin_token`, `zrok_admin_user`) → header `Authorization: Bearer`.
- **Base URL:** `VITE_API_URL` ou `http://localhost:3000/api/v1`.
- **Vite:** porta **5173** (default), **sem proxy** — CORS liberado no backend para `http://localhost:5173`.
- **Tema web:** `--accent #8b5cf6` (violeta). O token `ZrokTheme.accent` (`#3b82f6`) é do design system **iOS** (`ZrokDesign.swift`), não existe no web — a identidade aplicada foi a CSS vars existente.

## 2. Contrato real da API usado pelo painel

Todas as rotas `/admin/*` passam por `authMiddleware + adminMiddleware + adminRateLimiter` (JWT + role ADMIN).

| Endpoint | Uso no painel | Retorno real |
|---|---|---|
| `POST /auth/login` | Login | `{token, user}` |
| `GET /admin/feature` | Gestão de HS + Dashboard (inclui desativados e arquivados) | `{features:[…+category+resources+versions(desc)]}` |
| `POST/PUT/DELETE /admin/feature[/:id]`, `POST …/restore` | Criar/editar/arquivar/restaurar | row Prisma / `{removed,preserved,recentDownloads}` |
| `POST /admin/patch/:id/publish` | Publicar no catálogo | `{published,resourceId,version,publishedVersion}` |
| **`POST /admin/patch/:id/unpublish`** | **Despublicar (NOVO na 17.9)** | `{unpublished,removed,publishedVersion}` |
| `GET /admin/resource` | Patches .3105 + Dashboard | `{resources:[…+feature+versions(1)]}` |
| `POST /admin/resource` (multipart `file`) | Upload `.3105` | `Resource` |
| `POST /admin/resource/:id/version` | Nova versão (substituição) | `ResourceVersion` |
| `GET /admin/resource/:id/download` | Download (Bearer) | binário |
| `GET /admin/category` · `POST` · `PUT /:id` | Categorias | array / row |
| `GET /config/published` (público) | Badge "Publicado" + card do catálogo | `{version,publishedAt,config}` |
| `GET /admin/config`, `PUT …/draft`, `POST …/publish` | App Editor (já existente) | `{draft,published,publishedVersion,…}` |
| `GET /api/health` | Badge/status | `{status:"ok"}` |

**Validações do upload (backend, NÃO alteradas):** magic bytes `3105PATCH\0` sempre nos 10 primeiros bytes; `MAX_UPLOAD_SIZE` (default 10 MB); zod (`targetRelativePath`/`targetFilename` sem traversal); SHA-256 em `StorageService.saveFile` (gravação atômica + rollback). O frontend replica as mesmas regras **apenas para feedback** e o servidor continua decidindo.

## 3. Estados de publicação/desativação/arquivamento

| Entidade | Campo | Semântica no painel |
|---|---|---|
| Feature (HS) | `enabled` | Ativo/Desativado (404 no download do cliente quando false) |
| Feature | `status` | `GREEN` Disponível / `YELLOW` Em manutenção / `RED` Em desenvolvimento |
| Feature | `deletedAt` | non-null = **arquivado** (update → 409; exigia `enabled=false` antes do DELETE) |
| **Catálogo (AppConfig)** | elemento por `resourceId` | **Publicado** = elemento presente no `published` (e no `draft`). Despublicar = remover dos dois + bump de versão (NOVO). |
| Category | `enabled` | Desabilitar propaga ao catálogo publicado |
| Resource/Version | — | sem campo de status; upload/substituição preservam histórico |

## 4. Dashboard — origem de cada número (sem inventar)

| Card | Fonte |
|---|---|
| HS Ativos / Desativados / Arquivados | `GET /admin/feature` → `deletedAt`/`enabled` |
| **Publicados** | features cujos `resource.id` ∈ elementos do `GET /config/published` |
| Patches .3105 / Versões | `GET /admin/resource` |
| Categorias | `GET /admin/category` (`enabled=true`) |
| Catálogo iOS (v/data) | `GET /config/published` |
| Últimas alterações | merge features+resources ordenado por `updatedAt` desc |

## 5. Ausências reais (endpoints que NÃO existem)

1. **Sem endpoint de estatísticas/dashboard** — contagens derivadas das listagens.
2. **Sem endpoint de atividade recente / leitura de `AuditLog`** (só o bot Telegram lê; sem rota HTTP).
3. **Sem busca/paginação/filtro** em nenhuma listagem (o backend devolve tudo; filtro é client-side).
4. **Sem DELETE de resource/version** (substituição = nova versão; arquivamento é por feature).

## 6. Segurança verificada

- ✅ Nenhum token/secret no frontend (só `VITE_API_URL`, pública).
- ✅ Bearer enviado via header; `getDownloadUrl()` (token em query) permanece **não usado**.
- ✅ Rotas `/admin/*` protegidas no backend (401 sem token — verificado ao vivo); o painel não confia em proteção visual.
- ✅ Settings sem campos editáveis de configuração sensível; secrets só no `.env` do backend.
- ✅ Teste automatizado: **nenhuma chamada `/admin/license`** pelo painel (keys/licenças só no bot).
- ✅ Validações de upload do backend não foram tocaras; o frontend não as contorna.

## 7. Design system reaproveitado (sem reconstruir)

- Classes existentes: `.sidebar/.header/.card/.grid-4/.table-*/.modal-*/.badge-*/.btn/.toast/.code-box`.
- Novas (17.9): `.filter-row/.search-input/.filter-select/.filter-count` + media query ≤900 px (responsividade).
- Hex fixos de estado removidos (Header, PatchesView) → `var(--success/--warning/--danger)`. Sem gradientes decorativos.

## 8. Código morto identificado (não modificado)

- `FeaturesView.tsx`, `LicenseKeysView.tsx` — não importados por ninguém (licenças = bot, por design).
- `getDownloadUrl()` em `api.ts` — sem uso e com formato de token em query que o backend não lê.
- `App.css` — resíduo do template Vite (`.counter/.hero`).
