/**
 * Missão 25 — testes unitários do SupabaseStorageDriver (SDK mockado).
 *
 * O mock simula a API de Storage do @supabase/storage-js com um mapa
 * em memória: sem rede, sem bucket real.
 */
import { createHash } from 'crypto';

const mockBucket: any = {
  objects: new Map<string, Buffer>(),
  uploadError: null as null | { message: string },
  readError: null as null | { message: string; status?: number },
  bucketMissing: false,
  corruptOnRead: false,
  upload: async (path: string, body: any) => {
    if (mockBucket.uploadError) return { data: null, error: mockBucket.uploadError };
    mockBucket.objects.set(path, Buffer.isBuffer(body) ? body : Buffer.from(body as any));
    return { data: { path }, error: null };
  },
  download: async (path: string) => {
    if (mockBucket.bucketMissing) return { data: null, error: { message: 'Bucket not found', status: 404 } };
    if (mockBucket.readError) return { data: null, error: mockBucket.readError };
    if (!mockBucket.objects.has(path)) return { data: null, error: { message: 'Object not found', status: 404 } };
    const buf = mockBucket.objects.get(path) as Buffer;
    const data = mockBucket.corruptOnRead ? Buffer.alloc(buf.length) : buf;
    return { data: { arrayBuffer: async () => new Uint8Array(data).buffer }, error: null };
  },
  exists: async (path: string) => ({ data: mockBucket.objects.has(path), error: null }),
  remove: async (paths: string[]) => {
    for (const p of paths) mockBucket.objects.delete(p);
    return { data: paths.map((p) => ({ name: p })), error: null };
  }
};

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    storage: { from: jest.fn(() => mockBucket) }
  }))
}));

import { resolveStorageDriver, SupabaseStorageDriver } from '../services/storage/driver';
import { config } from '../config';

const bucketOf = () => mockBucket;

describe('SupabaseStorageDriver (mockado)', () => {
  let driver: SupabaseStorageDriver;

  beforeAll(() => {
    expect(config.supabaseUrl).toBeTruthy();
    expect(config.supabaseServiceRoleKey).toBeTruthy();
    expect(config.supabaseStorageBucket).toBe('zrok-external-patches');
    driver = new SupabaseStorageDriver();
  });

  afterEach(() => {
    mockBucket.objects.clear();
    mockBucket.uploadError = null;
    mockBucket.readError = null;
    mockBucket.bucketMissing = false;
    mockBucket.corruptOnRead = false;
  });

  test('resolveStorageDriver reconhece "supabase" e mantém "local"', () => {
    expect(resolveStorageDriver('supabase').name).toBe('supabase');
    expect(resolveStorageDriver('local').name).toBe('local');
    expect(() => resolveStorageDriver('s3')).toThrow(/s3.*não está habilitado/);
    expect(() => resolveStorageDriver('nope')).toThrow(/desconhecido/);
  });

  test('save → read → exists → remove, preservando SHA-256', async () => {
    const payload = Buffer.from('teste de integridade do driver supabase');
    const { storageKey, sha256 } = await driver.save(payload);

    // storageKey é UUID e o objeto foi gravado no bucket
    expect(storageKey).toMatch(/^[a-f0-9-]{36}$/);
    expect(mockBucket.objects.has(storageKey)).toBe(true);

    // leitura devolve os mesmos bytes
    const back = await driver.read(storageKey);
    expect(back.toString()).toBe(payload.toString());
    expect(createHash('sha256').update(back).digest('hex')).toBe(sha256);

    // existência e remoção controlada (idempotente)
    expect(await driver.exists(storageKey)).toBe(true);
    await driver.remove(storageKey);
    expect(await driver.exists(storageKey)).toBe(false);
    await driver.remove(storageKey); // segunda chamada não lança
  });

  test('read de chave inexistente lança "File not found"', async () => {
    await expect(driver.read('123e4567-e89b-12d3-a456-426614174000')).rejects.toThrow('File not found');
  });

  test('chaves inválidas são rejeitadas (paridade com o local)', async () => {
    await expect(driver.read('../etc/passwd')).rejects.toThrow('Invalid storage key');
    await expect(driver.read('file/name')).rejects.toThrow('Invalid storage key');
    await expect(driver.read('')).rejects.toThrow('Invalid storage key');
    expect(await driver.exists('../etc/passwd')).toBe(false); // inválida nunca existe
    await expect(driver.remove('../etc/passwd')).rejects.toThrow('Invalid storage key');
  });

  test('falha de rede na leitura lança erro explícito (sem segredos)', async () => {
    mockBucket.readError = { message: 'TypeError: fetch failed' };
    await expect(driver.read('123e4567-e89b-12d3-a456-426614174000')).rejects.toThrow(/Supabase Storage: falha ao ler/);
  });

  test('path() lança erro explícito (drivers remotos não têm caminho local)', () => {
    expect(() => driver.path('123e4567-e89b-12d3-a456-426614174000')).toThrow(/não expõe caminho local/);
  });

  test('save acima do teto de tamanho rejeita', async () => {
    const big = Buffer.alloc(config.maxUploadSize + 1, 1);
    await expect(driver.save(big)).rejects.toThrow(/exceeds/);
  });

  test('upload com erro do SDK lança erro sanitizado', async () => {
    mockBucket.uploadError = { message: 'failed at https://x.supabase.co/object/eyJhbGciOiJIUzI1NiJ9.test' };
    await expect(driver.save(Buffer.from('qualquer'))).rejects.toThrow(/falha ao gravar/);
    await expect(driver.save(Buffer.from('qualquer'))).rejects.not.toThrow(/eyJ/);
  });

  test('bucket inexistente gera mensagem explicativa', async () => {
    mockBucket.bucketMissing = true;
    await expect(driver.save(Buffer.from('qualquer'))).rejects.toThrow(/bucket "zrok-external-patches" não existe/);
  });

  test('SHA-256 divergente após gravação remove o objeto (sem órfãos)', async () => {
    mockBucket.corruptOnRead = true;
    await expect(driver.save(Buffer.from('conteúdo original'))).rejects.toThrow(/não pôde ser verificada|divergente/);
    // o objeto gravado não pode sobreviver a uma gravação sem verificação
    expect(mockBucket.objects.size).toBe(0);
  });
});
