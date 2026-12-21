# Configuração de produção — Zrok External

## Frontend (Vercel)

- Root Directory: `web`
- Framework: Vite
- Build Command: `npm run build`
- Output Directory: `dist`
- Environment Variable (Production e Preview):
  - `VITE_API_URL=https://zrok-api.onrender.com/api/v1`

O frontend não deve receber `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET` ou `ZROK_HMAC_SECRET`.

## Backend (Render)

- Root Directory: `backend/`
- Build: `npm ci && npx prisma generate && npm run build`
- Start: `npm start`
- Health Check: `/api/health`

Variáveis obrigatórias:

- `DATABASE_URL`
- `DIRECT_URL`
- `API_PORT=3000`
- `JWT_SECRET` (mínimo 32 caracteres)
- `ZROK_HMAC_SECRET` (mínimo 32 caracteres)
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_ADMIN_IDS`
- `STORAGE_DRIVER=supabase`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_STORAGE_BUCKET=zrok-external-patches`
- `ADMIN_WEB_ORIGINS=https://zrok-admin.vercel.app`

A chave `SUPABASE_SERVICE_ROLE_KEY` deve existir somente no ambiente do backend no Render. Nunca adicionar a chave ao Vercel, ao frontend, ao iOS ou a arquivos versionados.

O bucket `zrok-external-patches` deve permanecer privado. O backend faz leitura e gravação usando a credencial de serviço; não são geradas URLs públicas.

## GitHub Actions

Os workflows de iOS ficam em `.github/workflows/`. Não ignorar essa pasta no `.gitignore`, pois ela contém os workflows de compilação e compartilhamento.

## Importante

Depois de atualizar o branch configurado no Render com este código, configurar as variáveis acima e disparar um deploy. Não selecionar `STORAGE_DRIVER=supabase` antes de o código com `SupabaseStorageDriver` estar implantado; o processo deve falhar explicitamente se o driver for selecionado sem credenciais ou bucket válido.
