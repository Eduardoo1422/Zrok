/**
 * Missão 25 — teste de integração REAL do SupabaseStorageDriver.
 *
 * Roda somente quando SUPABASE_STORAGE_REAL=1 (e as variáveis
 * SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_STORAGE_BUCKET
 * estiverem presentes, ex.: via backend/.env ou ambiente).
 * Usa um .3105 real do repositório (fixture) e remove o objeto
 * após a verificação — nenhum patch de produção é publicado.
 * O driver é resolvido pelo factory (`resolveStorageDriver`), logo o
 * teste deve rodar com STORAGE_DRIVER=supabase no ambiente.
 */
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import { resolveStorageDriver } from '../services/storage/driver';
import { config } from '../config';

const SUPABASE_STORAGE_REAL = process.env.SUPABASE_STORAGE_REAL === '1';
const describeReal = SUPABASE_STORAGE_REAL ? describe : describe.skip;

describeReal('SupabaseStorageDriver (integração real)', () => {
  test('save/read/exists/remove com um .3105 real; bucket privado confirmado', async () => {
    expect(config.supabaseUrl).toBeTruthy();
    expect(config.supabaseServiceRoleKey).toBeTruthy();
    expect(config.supabaseStorageBucket).toBe('zrok-external-patches');

    // O teste exige a seleção do driver supabase no ambiente.
    expect(config.storageDriver || 'local').toBe('supabase');

    const driver = resolveStorageDriver(config.storageDriver || 'local');
    expect(driver.name).toBe('supabase');

    const fixturePath = path.resolve(__dirname, 'fixtures/missao22/controlled_v9.3105');
    const payload = readFileSync(fixturePath);
    expect(payload.length).toBeGreaterThan(0);

    // bucket privado (service role vê; anon não vê)
    const listRes = await fetch(`${config.supabaseUrl}/storage/v1/bucket`, {
      headers: {
        apikey: config.supabaseServiceRoleKey as string,
        Authorization: `Bearer ${config.supabaseServiceRoleKey}`
      }
    });
    expect(listRes.status).toBe(200);
    const buckets = await listRes.json();
    const bucket = (buckets as any[]).find((b: any) => b.name === config.supabaseStorageBucket);
    expect(bucket).toBeDefined();
    expect(bucket.public).toBe(false);
    expect(bucket.file_size_limit).toBe(52428800);

    // chave inválida → a API rejeita (400) e nenhum bucket é exposto
    const anonRes = await fetch(`${config.supabaseUrl}/storage/v1/bucket`, {
      headers: { apikey: 'chave-invalida' }
    });
    expect(anonRes.status).toBeGreaterThanOrEqual(400);

    // ciclo completo no driver
    const { storageKey, sha256 } = await driver.save(payload);
    const back = await driver.read(storageKey);
    expect(back.equals(payload)).toBe(true);
    expect(createHash('sha256').update(back).digest('hex')).toBe(sha256);
    expect(await driver.exists(storageKey)).toBe(true);

    await driver.remove(storageKey);
    expect(await driver.exists(storageKey)).toBe(false);
  }, 30000);
});
