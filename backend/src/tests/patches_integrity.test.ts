/**
 * Missão 17 — Integridade do sistema de patches (Etapa 3).
 *
 * Cobre as correções desta missão:
 *  1. Magic bytes validados em TODO upload (antes: só nomes terminados em
 *     .3105 — um arquivo .bin/.zip passava direto para o storage).
 *  2. Feature arquivada (deletedAt): recusa re-habilitação via PUT (409) e
 *     não é baixável por id direto (404), mesmo com enabled corrompido.
 *  3. GET /bootstrap (endpoint público) não expõe o storageKey interno.
 *
 * Integração REAL: PostgreSQL local + Express via supertest — sem mocks,
 * sem rede externa, sem operações de produção. Cada teste cria e remove
 * apenas os próprios dados (as suítes rodam em paralelo).
 */
import fs from 'fs';
import { db } from '../db';
import {
  FeatureService,
  CategoryService,
  StorageService,
} from '../services/data.service';
import { LicenseService } from '../services/license.service';
import { createTestToken } from './utils';

const request = require('supertest');
const { app } = require('../app');

const MAGIC = Buffer.from('3105PATCH\0');
const makePackage = (payload: string) =>
  Buffer.concat([MAGIC, Buffer.from('bplist00'), Buffer.from(payload)]);

const adminToken = createTestToken('missao17-patches');

describe('Integridade de patches (Missão 17)', () => {
  let category: any;
  let feature: any;
  let resource: any;
  let licenseKey = '';
  let licenseKeyId = '';
  const createdFilePaths: string[] = [];

  beforeAll(async () => {
    category = await CategoryService.create({
      name: 'Missão 17 Integridade',
      slug: `missao-17-integridade-${Date.now()}`,
      enabled: true,
    });
    feature = await FeatureService.create({
      name: 'M17 integrity patch',
      description: 'patches_integrity.test.ts',
      categoryId: category.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN',
    });
    const lic = await LicenseService.createLicense(30, 1, 'missao-17-integrity');
    licenseKey = lic.key;
    const licRow = await db.licenseKey.findUnique({ where: { keyIdentifier: lic.keyIdentifier } });
    licenseKeyId = licRow?.id || '';
  });

  afterAll(async () => {
    // Limpeza cirúrgica do que ESTA suíte criou.
    if (licenseKeyId) {
      await db.usernameToken.deleteMany({ where: { licenseKeyId } });
      await db.device.deleteMany({ where: { licenseKeyId } });
      await db.auditLog.deleteMany({ where: { targetId: licenseKeyId } });
      await db.licenseKey.deleteMany({ where: { id: licenseKeyId } });
    }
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

  const uploadAs = (bytes: Buffer, filename: string) =>
    request(app)
      .post('/api/v1/admin/resource')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('featureId', feature.id)
      .field('targetBundleId', 'com.apple.mobile.MobileHouseArrest')
      .field('targetRelativePath', 'Documents')
      .attach('file', bytes, filename);

  test('upload .bin com magic bytes INVÁLIDOS é recusado (400) — extensão não decide mais', async () => {
    const res = await uploadAs(Buffer.from('isto nao e um pacote 3105'), 'falso.bin');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/magic bytes/i);
  });

  test('upload .bin com magic bytes VÁLIDOS é aceito (200)', async () => {
    const res = await uploadAs(makePackage('m17-integrity'), 'pacote.bin');
    expect(res.status).toBe(200);
    expect(res.body.id).toBeTruthy();
    expect(res.body.sha256).toBeTruthy();
    resource = res.body;
    // O storageKey vive na primeira ResourceVersion, não na Resource.
    const ver = await db.resourceVersion.findFirst({
      where: { resourceId: resource.id },
      orderBy: { createdAt: 'desc' },
    });
    createdFilePaths.push(StorageService.getFilePath(ver!.storageKey));
  });

  test('GET /bootstrap (público) serve o catálogo SEM expor storageKey', async () => {
    const res = await request(app).get('/api/v1/bootstrap');
    expect(res.status).toBe(200);

    // A feature criada (habilitada, não arquivada) aparece…
    const mine = (res.body.features || []).find((f: any) => f.id === feature.id);
    expect(mine).toBeTruthy();
    expect(mine.resources.length).toBeGreaterThan(0);

    // …mas nenhum caminho interno de storage vaza em nenhuma profundidade.
    expect(JSON.stringify(res.body)).not.toMatch(/storageKey/);
  });

  test('feature arquivada recusa re-habilitação via PUT (409)', async () => {
    // Fluxo do painel: desabilita e depois remove.
    await FeatureService.update(feature.id, { enabled: false });
    const del = await request(app)
      .delete(`/api/v1/admin/feature/${feature.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect([200, 204]).toContain(del.status);

    // Bug da Missão 17: antes, PUT {enabled:true} numa arquivada funcionava
    // e o patch voltava a ser baixável por id direto, invisível no painel.
    const put = await request(app)
      .put(`/api/v1/admin/feature/${feature.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: true });
    expect(put.status).toBe(409);
    expect(put.body.error).toMatch(/archived/i);
  });

  test('arquivado com enabled legado NÃO é baixável por id direto (404)', async () => {
    // Simula dado legado/corrompido: arquivado porém enabled=true (o PUT
    // agora impede isso; o gate de download é a defesa em profundidade).
    await db.feature.update({ where: { id: feature.id }, data: { enabled: true } });

    const res = await request(app)
      .post(`/api/v1/client/resource/${resource.id}/download`)
      .send({ key: licenseKey, deviceIdentifier: 'm17-integrity-device' });

    // A licença é validada primeiro (passa) e então o gate de deletedAt
    // recusa o recurso do patch arquivado.
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found or feature disabled/i);
  });
});
