# VALIDACAO_BANCO_17_5 — Conexão real com o banco configurado

**Data:** 16/12/2026
**Banco:** PostgreSQL local (`localhost:5432`), conforme `DATABASE_URL` em `backend/.env` (não Supabase).

---

## 1. Consultas realizadas (somente leitura)

Script (`/tmp/opencode/db_validate.js`) usando o Prisma Client com o `DATABASE_URL` do `.env`:

- `SELECT 1` → conexão estabelecida.
- `db.licenseKey.count()` → 2 registros.
- Listagem de tabelas do schema `public`: `AppConfig, AuditLog, Category, Device, Feature, LicenseKey, Resource, ResourceVersion, User, UsernameToken, _prisma_migrations`.
- `_prisma_migrations`: 3 migrations registradas.

## 2. Conclusão

- Conexão estabelecida: SIM.
- Prisma Client funcional: SIM.
- Modelos utilizados pelo bot (LicenseKey, Device, AuditLog, etc.) presentes.
- Migrations aplicadas: 3 (nenhuma operação de alteração foi executada).

## 3. Observação

O banco local **não** é o banco de produção (Supabase) — validação restrita ao ambiente local configurado.
