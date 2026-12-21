/**
 * Missão 17.1 — Propagação de categoria desabilitada ao catálogo publicado.
 *
 * Requisito: "Categorias desativadas não devem continuar aparecendo como
 * disponíveis" no app iOS.
 *
 * Bug corrigido: o backend só tinha create/list de categoria — não existia
 * forma de desabilitar uma, e nada em `ConfigService` lia `category`, então
 * o snapshot publicado mantinha os elementos visíveis enquanto o gate de
 * download respondia 404 (app mostrava "disponível", download falhava).
 *
 * Agora: `PUT /admin/category/:id` → `CategoryService.update` →
 * `ConfigService.syncCategoryAvailability` recalcula o `enabled` de cada
 * elemento vinculado a partir da fonte de verdade (category.enabled AND
 * feature.enabled AND NOT deletedAt), tanto em draft quanto em published,
 * e incrementa `publishedVersion` quando algo muda.
 *
 * Integração REAL: PostgreSQL local + Express via supertest (sem mocks, sem
 * rede externa, sem produção). Cada teste cria e remove os próprios dados.
 */
import fs from 'fs';
import { db } from '../db';
import {
  FeatureService,
  CategoryService,
  StorageService,
  ConfigService,
} from '../services/data.service';
import { createTestToken } from './utils';
import { LicenseService } from '../services/license.service';

const request = require('supertest');
const { app } = require('../app');

const MAGIC = Buffer.from('3105PATCH\0');
const makePackage = (payload: string) =>
  Buffer.concat([MAGIC, Buffer.from('bplist00'), Buffer.from(payload)]);

const adminToken = createTestToken('missao-17-1-cat');

const findElement = (cfg: any, resourceId: string) => {
  for (const tab of cfg?.tabs || []) {
    for (const el of tab.elements || []) {
      if (el.resourceId === resourceId || el.id === resourceId) return el;
    }
  }
  return null;
};

describe('Propagação de categoria ao catálogo publicado (Missão 17.1)', () => {
  let category: any;
  let feature: any;
  let resource: any;
  let baseVersion = 0;
  const createdFilePaths: string[] = [];

  const putCategory = (id: string, body: any) =>
    request(app)
      .put(`/api/v1/admin/category/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);

  const publishedElement = async () => {
    const cfg = await ConfigService.getConfig();
    return findElement(cfg.published, resource.id);
  };

  beforeAll(async () => {
    category = await CategoryService.create({
      name: 'M17.1 Category Propagation',
      slug: `m17-1-cat-${Date.now()}`,
      enabled: true,
    });
    feature = await FeatureService.create({
      name: 'M17.1 propagation patch',
      description: 'category_propagation.test.ts',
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
      .attach('file', makePackage('m17-1-propagation'), 'propagation.bin');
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

    const el = await publishedElement();
    expect(el).toBeTruthy();
    expect(el.enabled).toBe(true);
    baseVersion = (await ConfigService.getConfig()).publishedVersion;
  });

  afterAll(async () => {
    // Limpeza cirúrgica: só o que ESTA suíte criou.
    await ConfigService.removePatchElements([resource.id]);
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

  test('PUT /admin/category/:id sem corpo é recusado (400)', async () => {
    const res = await putCategory(category.id, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/nothing to update/i);
  });

  test('PUT /admin/category/:id inexistente é 404', async () => {
    const res = await putCategory('00000000-0000-4000-8000-000000000000', { enabled: false });
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found/i);
  });

  test('desabilitar categoria desativa o elemento publicado e incrementa a versão', async () => {
    const res = await putCategory(category.id, { enabled: false });
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(false);

    const el = await publishedElement();
    expect(el).toBeTruthy();
    expect(el.enabled).toBe(false);

    const version = (await ConfigService.getConfig()).publishedVersion;
    expect(version).toBeGreaterThan(baseVersion);
  });

  test('reabilitar categoria restaura o estado REAL da feature (não força true)', async () => {
    const res = await putCategory(category.id, { enabled: true });
    expect(res.status).toBe(200);

    const el = await publishedElement();
    expect(el).toBeTruthy();
    // feature.enabled continua true → elemento volta a ficar disponível
    expect(el.enabled).toBe(true);
  });

  test('feature desabilitada não volta a ficar disponível ao reabilitar a categoria', async () => {
    await FeatureService.update(feature.id, { enabled: false });
    await putCategory(category.id, { enabled: false });
    await putCategory(category.id, { enabled: true });

    const el = await publishedElement();
    expect(el).toBeTruthy();
    // O estado verdadeiro da feature (disabled) prevalece sobre a categoria.
    expect(el.enabled).toBe(false);
  });

  test('o gate de download recusa enquanto a categoria está desabilitada', async () => {
    await FeatureService.update(feature.id, { enabled: true });
    await putCategory(category.id, { enabled: false });

    const lic = await LicenseService.createLicense(30, 1, 'm17-1-cat');

    const dl = await request(app)
      .post(`/api/v1/client/resource/${resource.id}/download`)
      .send({ key: lic.key, deviceIdentifier: 'm17-1-cat-device' });
    expect(dl.status).toBe(404);

    // Restaura para não deixar estado sujo.
    await putCategory(category.id, { enabled: true });
  });
});
