# RELATÓRIO DE AUDITORIA — PAINEL WEB (Missão 17)

**Data:** 13/12/2026
**Escopo:** `/home/guest/Zrok-primeira-versão/web/src` (React 19 + Vite 8)
**Método:** leitura integral do código, testes automatizados (Vitest + Testing Library) e build.

---

## 1. Arquitetura encontrada

| Item | Constatação |
|---|---|
| Roteamento | **Sem react-router.** Estado `useState<TabType>` em `App.tsx:15`; render condicional por aba (`App.tsx:43-48`). |
| Abas (TabType) | `dashboard`, `patches`, `resources`, `categories`, `editor`, `settings` — **`resources` foi adicionada nesta missão**. |
| Autenticação | `localStorage['zrok_admin_token']` + `zrok_admin_user`; `Login` renderiza quando não autenticado. **Sem verificação de expiração do JWT.** |
| Camada de API | `services/api.ts` — `apiRequest` monta `Authorization: Bearer`, `Content-Type: application/json` (exceto FormData), lança `Error(data.error)`. |
| Estado global | Nenhum (sem Redux/Context); cada view cuida do próprio estado. |
| Toast | `Toast.tsx` global, auto-dismiss 4s. |
| Responsividade | **Inexistente** — `index.css` não tem `@media`; `App.css` (com 6 media queries) não é importado por ninguém. |

## 2. Separação de responsabilidades (Áreas 4 e 6)

### ÁREA 4 — Recursos e patches
| Funcionalidade | Componente | Endpoint | Status |
|---|---|---|---|
| Listar recursos | `ResourcesView`, `DashboardView` | `GET /admin/resource` | **APROVADO** (testado) |
| Upload `.3105` | `ResourcesView` | `POST /admin/resource` | **APROVADO** (código + contrato de API testado) |
| Substituir/versionar arquivo | `ResourcesView`, `PatchesView` | `POST /admin/resource/:id/version` | PARCIAL (código presente; fluxo completo não exercitado em browser) |
| Listar/detalhar patches | `PatchesView` | `GET /admin/feature`, `GET /admin/feature/:id` | **APROVADO** |
| Criar/editar/excluir/restaurar patch | `PatchesView` | `POST/PUT/DELETE /admin/feature`, `POST .../restore` | PARCIAL (exclusão/restauração com `window.confirm`) |
| Publicar/despublicar patch | `PatchesView` | `POST /admin/patch/:featureId/publish` | PARCIAL (publicar **sem confirmação**) |
| Categorias | `CategoriesView` | `GET/POST /admin/category` | **APROVADO** (sem edição/exclusão — backend também não expõe) |

### ÁREA 6 — Configurações
| Item | Constatação |
|---|---|
| `SettingsView` | **Somente leitura**: endpoint da API, admin atual e nota de arquitetura. Nenhum POST/PUT. |
| Rótulo | Antes dizia "System Configuration" (enganoso) → corrigido para **"System Information"**. |
| Configuração real do app | `AppEditorView` (draft/publish de `AppConfig`) — `PUT /admin/config/draft`, `POST /admin/config/publish`, com `window.confirm` na publicação. |

### VIOLAÇÕES / RISCOS DE SEPARAÇÃO
| # | Achado | Severidade | Status |
|---|---|---|---|
| 1 | `LicenseKeysView.tsx` gerava keys via `POST /admin/license` (mesma operação do bot) | Alta | **PARCIAL** — componente **órfão** (não importado em `App.tsx`); card "License Keys" do Dashboard foi removido. Arquivo mantido (nada é apagado sem autorização) — ver §5. |
| 2 | `api.ts` exporta `createLicense` (usada só por `LicenseKeysView`) | Média | Mantida, documentada — ver §5. |
| 3 | Card "License Keys" no Dashboard navegava para `'licenses'` (aba inexistente) | Alta | **CORRIGIDO** — card substituído por "App Layout" → aba `editor`. |
| 4 | `ResourcesView` e `FeaturesView` existiam mas nunca eram montados | Média | **CORRIGIDO** para `ResourcesView` (nova aba `Resources`, Área 4). `FeaturesView` segue órfã (substituída por `PatchesView`). |

## 3. Bugs corrigidos (Etapa 6)

| # | Problema | Arquivos | Correção |
|---|---|---|---|
| 1 | Dashboard navegava para `'resources'`, `'features'`, `'licenses'` — abas inexistentes → **conteúdo vazio e `<h1>` "undefined"** | `DashboardView.tsx`, `Sidebar.tsx`, `App.tsx`, `Header.tsx` | `'features'`→`'patches'`; nova aba `resources` renderizando `ResourcesView`; card de licenças removido. |
| 2 | Badge **"API Online" fixo** (mentia quando o backend caía) | `Header.tsx`, `services/api.ts` | `checkApiHealth()` faz `GET /api/health` real; estados Online/Offline/Checking. |
| 3 | Título "System Configuration" para uma tela que não configura nada | `Header.tsx` | Renomeado para "System Information". |
|4 | Inexistência de testes no painel | `vite.config.ts`, `src/test/*`, `package.json` | Vitest + Testing Library instalados; script `npm test`. |

## 4. Testes executados

| Suíte | Resultado |
|---|---|
| `src/test/api.test.ts` | **9/9** — health true/false/503, Bearer header, ausência de token, propagação de erro, HTTP 500 sem corpo, FormData sem Content-Type forçado, sessão/logout. |
| `src/test/navigation.test.tsx` | **14/14** — sidebar com as Áreas 4/6, ausência de tela de keys, **zero chamadas HTTP a `/admin/license`**, navegação dos 4 cards + "View All", todos os títulos de aba válidos, conteúdo de Resources/Settings, health real Online/Offline. |
| `npx tsc -b` | **APROVADO** (exit 0) |
| `npx vite build` | **APROVADO** — 280.78 kB (gzip 81.44 kB) |
| `npx vitest run` | **APROVADO — 23/23** |

**Classificação:** testes de unidade/integração com fetch mockado. **Não houve execução em navegador real** (E2E de UI permanece **PENDENTE**).

## 5. Pendências do painel

| Item | Classificação | Observação |
|---|---|---|
| Remover `LicenseKeysView.tsx` e `createLicense` de `api.ts` | **PENDENTE** | Requer autorização explícita; hoje inalcançáveis, mas são código latente de gestão de keys. |
| `FeaturesView.tsx` órfã | **PENDENTE** | Substituída por `PatchesView`; remover requer autorização. |
| Expire/tratamento de JWT 401 (redirect ao login) | **PENDENTE** | Sem tratamento global de 401/token expirado. |
| `getDownloadUrl` coloca o JWT na query string | **PENDENTE** | Função **não utilizada**; risco se vier a ser usada (vazamento em logs/Referer). |
| Responsividade (`@media`) | **PENDENTE** | Nenhuma media query ativa; `App.css` morto. Não comprovável sem browser. |
| Confirmação em "Publish" de patch e em deletar elemento do editor | **PENDENTE** | Ações destrutivas sem `window.confirm` (remover patch/restaurar já têm). |
| Badge/permissão por role no front | **PENDENTE** | `user.role` exibido mas sem distinção de papéis na UI. |
