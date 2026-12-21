/**
 * Missão 17.2 (Etapa 4) — Estados explícitos do catálogo publicado.
 *
 * Requisito: o mecanismo deve distinguir
 *   - Recurso publicado        (elemento presente, enabled=true)
 *   - Recurso temporariamente indisponível / desativado (elemento presente, enabled=false)
 *   - Recurso removido definitivamente (elemento ausente do catálogo)
 *   - Recurso que já foi aplicado localmente (tratamento iOS: seção
 *     "REMOVIDOS DO CATÁLOGO", implementado na Missão 17.1)
 *
 * O contrato do backend: os elementos do draft/published são removidos por
 * `ConfigService.removePatchElements` quando a feature é deletada; enquanto a
 * feature existe, o elemento permanece na config com `enabled` refletindo
 * `Feature.enabled`.
 *
 * Integração REAL: PostgreSQL local + serviços reais (sem mocks).
 */
import fs from 'fs';
import { db } from '../db';
import {
  FeatureService,
  CategoryService,
  StorageService,
  ConfigService,
} from '../services/data.service';
import { LicenseService } from '../services/license.service';
const request = require('supertest');
import { createTestToken } from './utils';
const { app } = require('../app');

const adminToken = createTestToken('m17-2-states');

const MAGIC = Buffer.from('3105PATCH\0');
const makePackage = (payload: string) =>
  Buffer.concat([MAGIC, Buffer.from('bplist00'), Buffer.from(payload)]);

const findElement = (cfg: any, resourceId: string) => {
  for (const tab of cfg?.published?.tabs || []) {
    for (const el of tab.elements || []) {
      if (el.resourceId === resourceId || el.id === resourceId) return el;
    }
  }
  return null;
};

describe('Estados explícitos do catálogo (Missão 17.2)', () => {
  let category: any;
  let feature: any;
  let resource: any;
  const createdFilePaths: string[] = [];

  beforeAll(async () => {
    category = await CategoryService.create({
      name: 'M17.2 States',
      slug: `m17-2-states-${Date.now()}`,
      enabled: true,
    });
    feature = await FeatureService.create({
      name: 'M17.2 states patch',
      description: 'catalog_states.test.ts',
      categoryId: category.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN',
    });

    const up = await request(app)
      .post('/api/v1/admin/resource')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('featureId', feature.id)
      .field('targetBundleId', 'com.apple.mobile.MobileHouseArrest')
      .field('targetRelativePath', 'Documents')
      .attach('file', makePackage('m17-2-states'), 'states.bin');
    expect(up.status).toBe(200);
    resource = up.body;

    const ver = await db.resourceVersion.findFirst({
      where: { resourceId: resource.id },
      orderBy: { createdAt: 'desc' },
    });
    createdFilePaths.push(StorageService.getFilePath(ver!.storageKey));

    const pub = await request(app)
      .post(`/api/v1/admin/patch/${feature.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(pub.status).toBe(200);

    // Estado inicial: publicado e disponível
    const el0 = findElement(await ConfigService.getConfig(), resource.id);
    expect(el0).toBeTruthy();
    expect(el0.enabled).toBe(true);
  });

  afterAll(async () => {
    // remove tudo o que esta suíte criou
    await ConfigService.removePatchElements([resource?.id].filter(Boolean) as string[]);
    if (resource?.id) {
      await db.auditLog.deleteMany({ where: { targetId: resource.id } });
      await db.resourceVersion.deleteMany({ where: { resourceId: resource.id } });
      await db.resource.deleteMany({ where: { id: resource.id } });
    }
    if (feature?.id) await db.feature.deleteMany({ where: { id: feature.id } });
    if (category?.id) await db.category.deleteMany({ where: { id: category.id } });
    for (const p of createdFilePaths) {
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch { /* best effort */ }
    }
  });

  test('estado 1 — publicado (elemento presente, enabled=true)', async () => {
    const el = findElement(await ConfigService.getConfig(), resource.id);
    expect(el).toBeTruthy();
    expect(el.enabled).toBe(true);
  });

  test('estado 2 — temporariamente indisponível/desativado (elemento presente, enabled=false)', async () => {
    await FeatureService.update(feature.id, { enabled: false });
    const el = findElement(await ConfigService.getConfig(), resource.id);
    expect(el).toBeTruthy();          // ainda presente no catálogo
    expect(el.enabled).toBe(false);   // mas não disponível
  });

  test('estado 3 — removido definitivamente (elemento ausente do catálogo)', async () => {
    // remoção exige enabled=false primeiro (regra PATCH_ENABLED)
    await FeatureService.delete(feature.id);
    const el = findElement(await ConfigService.getConfig(), resource.id);
    expect(el).toBeNull();           // elemento some do draft e do published
    // A feature fica arquivada (deletedAt) — dados preservados
    const f = await db.feature.findUnique({ where: { id: feature.id } });
    expect(f?.deletedAt).not.toBeNull();
  });
});
