/**
 * Missão 28 — Testes de catálogo do bootstrap (GET /api/v1/bootstrap).
 *
 * Garante que o endpoint público NUNCA apresente falsa disponibilidade:
 *  1. feature com recurso SEM arquivo no storage      -> NÃO aparece;
 *  2. feature desabilitada (enabled=false)            -> NÃO aparece;
 *  3. feature arquivada (deletedAt)                   -> NÃO aparece;
 *  4. recurso com SHA-256 divergente (arquivo trocado)-> NÃO aparece;
 *  5. recurso sem versão                              -> NÃO aparece;
 *  6. patch íntegro (arquivo + tamanho + SHA)         -> APARECE;
 *  7. falha de armazenamento não gera publicação falsa-> NÃO aparece.
 *
 * Integração REAL: PostgreSQL de teste (zrok_test, isolado pela proteção do
 * setup.ts) + Express via supertest. Cada teste cria e remove apenas os
 * próprios dados.
 */
import fs from 'fs';
import { db } from '../db';
import {
  FeatureService,
  CategoryService,
  StorageService,
} from '../services/data.service';

const request = require('supertest');
const { app } = require('../app');

const MAGIC = Buffer.from('3105PATCH\0');
const makePackage = (payload: string) =>
  Buffer.concat([MAGIC, Buffer.from('bplist00'), Buffer.from(payload)]);

describe('Bootstrap público — apenas conteúdo íntegro (Missão 28)', () => {
  let category: any;
  const createdResourceIds: string[] = [];
  const createdFeatureIds: string[] = [];
  const createdStorageKeys: string[] = [];

  const createFeature = async (name: string, opts: { enabled?: boolean; deletedAt?: Date | null } = {}) => {
    const f = await FeatureService.create({
      name,
      description: 'bootstrap_catalog.test.ts',
      categoryId: category.id,
      iconName: 'scope',
      enabled: opts.enabled ?? true,
      status: 'GREEN',
    });
    createdFeatureIds.push(f.id);
    if (opts.deletedAt) {
      await db.feature.update({ where: { id: f.id }, data: { deletedAt: opts.deletedAt, enabled: false } });
    }
    return f;
  };

  /** Cria resource+version DIRETO no banco (permite estados inválidos). */
  const createResourceRaw = async (
    featureId: string,
    opts: { storageKey?: string | null; sha256?: string; fileSize?: number; filename?: string }
  ) => {
    const r = await db.resource.create({
      data: {
        featureId,
        filename: opts.filename ?? 'patch.3105',
        mimeType: 'application/octet-stream',
        fileSize: opts.fileSize ?? 32,
        sha256: opts.sha256 ?? 'a'.repeat(64),
        targetBundleId: 'com.apple.mobile.MobileHouseArrest',
        targetRelativePath: 'Documents/x.plist',
        targetFilename: 'x.plist',
      },
    });
    createdResourceIds.push(r.id);
    if (opts.storageKey) {
      await db.resourceVersion.create({
        data: {
          resourceId: r.id,
          version: '1.0.0',
          filename: r.filename,
          storageKey: opts.storageKey,
          fileSize: r.fileSize,
          sha256: r.sha256,
          targetBundleId: r.targetBundleId,
          targetRelativePath: r.targetRelativePath,
          targetFilename: r.targetFilename,
        },
      });
    }
    return r;
  };

  beforeAll(async () => {
    category = await CategoryService.create({
      name: `Bootstrap Cat ${Date.now()}`,
      slug: `bootstrap-cat-${Date.now()}`,
      enabled: true,
    });
  });

  afterAll(async () => {
    for (const rid of createdResourceIds) {
      await db.resourceVersion.deleteMany({ where: { resourceId: rid } });
      await db.resource.deleteMany({ where: { id: rid } });
    }
    for (const fid of createdFeatureIds) {
      await db.feature.deleteMany({ where: { id: fid } });
    }
    if (category?.id) await db.category.deleteMany({ where: { id: category.id } });
    for (const key of createdStorageKeys) {
      try { await StorageService.deleteFile(key); } catch { /* idempotente */ }
    }
  });

  const bootstrapFeatures = async () => {
    const res = await request(app).get('/api/v1/bootstrap');
    expect(res.status).toBe(200);
    return res.body.features as any[];
  };

  test('1. feature com recurso SEM arquivo no storage NÃO aparece', async () => {
    const f = await createFeature('M28 sem arquivo');
    await createResourceRaw(f.id, { storageKey: '00000000-0000-4000-8000-000000000000' }); // não existe
    const features = await bootstrapFeatures();
    expect(features.find(x => x.id === f.id)).toBeUndefined();
  });

  test('2. feature desabilitada NÃO aparece', async () => {
    const f = await createFeature('M28 desabilitada', { enabled: false });
    const bytes = makePackage('m28-off');
    const { storageKey, sha256 } = await StorageService.saveFile(bytes);
    createdStorageKeys.push(storageKey);
    // arquivo íntegro: a ÚNICA razão da exclusão é enabled=false
    await createResourceRaw(f.id, { storageKey, sha256, fileSize: bytes.length });
    const features = await bootstrapFeatures();
    expect(features.find(x => x.id === f.id)).toBeUndefined();
  });

  test('3. feature arquivada (deletedAt) NÃO aparece', async () => {
    const f = await createFeature('M28 arquivada', { deletedAt: new Date() });
    const bytes = makePackage('m28-arch');
    const { storageKey, sha256 } = await StorageService.saveFile(bytes);
    createdStorageKeys.push(storageKey);
    // arquivo íntegro: a ÚNICA razão da exclusão é deletedAt
    await createResourceRaw(f.id, { storageKey, sha256, fileSize: bytes.length });
    const features = await bootstrapFeatures();
    expect(features.find(x => x.id === f.id)).toBeUndefined();
  });

  test('4. recurso com SHA-256 divergente NÃO aparece', async () => {
    const f = await createFeature('M28 sha divergente');
    const bytes = makePackage('m28-real');
    const { storageKey } = await StorageService.saveFile(bytes);
    createdStorageKeys.push(storageKey);
    // tamanho correto, mas sha registrado NÃO corresponde ao conteúdo
    await createResourceRaw(f.id, { storageKey, sha256: 'b'.repeat(64), fileSize: bytes.length });
    const features = await bootstrapFeatures();
    expect(features.find(x => x.id === f.id)).toBeUndefined();
  });

  test('5. recurso sem versão NÃO aparece', async () => {
    const f = await createFeature('M28 sem versão');
    await createResourceRaw(f.id, { storageKey: null });
    const features = await bootstrapFeatures();
    expect(features.find(x => x.id === f.id)).toBeUndefined();
  });

  test('6. patch íntegro (arquivo + tamanho + SHA) APARECE', async () => {
    const f = await createFeature('M28 integro');
    const bytes = makePackage('m28-ok');
    const { storageKey, sha256 } = await StorageService.saveFile(bytes);
    createdStorageKeys.push(storageKey);
    const r = await createResourceRaw(f.id, { storageKey, sha256, fileSize: bytes.length });
    const features = await bootstrapFeatures();
    const mine = features.find(x => x.id === f.id);
    expect(mine).toBeTruthy();
    expect(mine.resources.length).toBeGreaterThan(0);
    // contrato: nenhum caminho interno de storage vaza
    expect(JSON.stringify(mine)).not.toMatch(/storageKey/);
    // versão presente no recurso exposto
    expect(mine.resources[0].versions[0].version).toBe('1.0.0');
    expect(r.id).toBeTruthy();
  });

  test('7. falha de armazenamento não gera publicação falsa', async () => {
    const f = await createFeature('M28 storage falho');
    // storageKey válido em formato mas o driver lança erro ao ler
    await createResourceRaw(f.id, {
      storageKey: '11111111-1111-4111-8111-111111111111',
      sha256: 'c'.repeat(64),
    });
    const features = await bootstrapFeatures();
    expect(features.find(x => x.id === f.id)).toBeUndefined();
  });

  test('8. formato do bootstrap inalterado (contrato iOS/painel)', async () => {
    const f = await createFeature('M28 contrato');
    const bytes = makePackage('m28-contract');
    const { storageKey, sha256 } = await StorageService.saveFile(bytes);
    createdStorageKeys.push(storageKey);
    await createResourceRaw(f.id, { storageKey, sha256, fileSize: bytes.length });

    const res = await request(app).get('/api/v1/bootstrap');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.features)).toBe(true);
    const mine = (res.body.features as any[]).find(x => x.id === f.id);
    expect(mine).toBeTruthy();
    // estrutura preservada: campos de feature + resources[] + versions[]
    expect(typeof mine.name).toBe('string');
    expect(typeof mine.status).toBe('string');
    expect(typeof mine.enabled).toBe('boolean');
    expect(Array.isArray(mine.resources)).toBe(true);
    const v = mine.resources[0].versions[0];
    expect(typeof v.version).toBe('string');
    expect(typeof v.sha256).toBe('string');
    expect(typeof v.targetBundleId).toBe('string');
    // storageKey nunca aparece em nenhuma profundidade
    expect(JSON.stringify(res.body)).not.toMatch(/storageKey/);
    // e o restante do catálogo continua no formato esperado
    for (const feat of res.body.features) {
      expect(Array.isArray(feat.resources)).toBe(true);
    }
  });
});
