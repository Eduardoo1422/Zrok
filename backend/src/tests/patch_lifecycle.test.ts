/**
 * Missão 13 — Patch lifecycle: substituição real, disponibilidade, publicação,
 * remoção segura, restauração e rename com ID permanente.
 *
 * Classificação (importante para o RELATORIO_MISSAO_13.md):
 *   - TESTES DE INTEGRAÇÃO com PostgreSQL local REAL + app Express REAL via
 *     supertest (HTTP). NÃO são mocks: Prisma, filesystem de storage e as
 *     rotas HTTP são as reais.
 *   - O lado iOS (baixar/aplicar o .3105 no iPhone) NÃO é coberto aqui:
 *     exige dispositivo real e Swift compilado — documentado como NÃO
 *     comprovado no relatório.
 *   - Não depende de rede externa nem de credenciais reais.
 */
import fs from 'fs';
import crypto from 'crypto';
import { db } from '../db';
import {
  FeatureService,
  ResourceService,
  StorageService,
  CategoryService,
  ConfigService,
} from '../services/data.service';
import { featureUpdateSchema, appConfigSchema } from '../utils/validation';
import { LicenseService } from '../services/license.service';
import { createTestToken } from './utils';

const request = require('supertest');
const { app } = require('../app');

const MAGIC = Buffer.from('3105PATCH\0');
const makePackage = (payload: string) =>
  Buffer.concat([MAGIC, Buffer.from('bplist00'), Buffer.from(payload)]);

const binaryParser = (res: any, callback: any) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('Missão 13 — Patch lifecycle (PostgreSQL real + HTTP real)', () => {
  const adminToken = createTestToken('missao-13-admin');
  const LICENSE_NOTES = 'missao-13-lifecycle';

  let category: any;
  let feature: any;
  let resource: any;
  let v1Sha = '';
  let v2Sha = '';
  let v1Path = '';
  let v2Path = '';
  let licenseKey = '';
  let originalAppConfig: string | null = null;
  let appConfigExisted = false;

  const findElement = (cfg: any, resId: string) =>
    (cfg?.tabs || [])
      .flatMap((t: any) => t.elements || [])
      .find((e: any) => e.resourceId === resId || e.id === resId);

  beforeAll(async () => {
    const existing = await db.appConfig.findUnique({ where: { id: 'default' } });
    appConfigExisted = !!existing;
    originalAppConfig = existing ? existing.config : null;

    category = await CategoryService.create({
      name: 'Missão 13 Lifecycle',
      slug: `missao-13-${Date.now()}`,
      enabled: true,
    });

    feature = await FeatureService.create({
      name: 'Patch Substituição',
      description: 'Lifecycle test patch (Missão 13)',
      categoryId: category.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN',
    });

    const bytes1 = makePackage('v1-original-content');
    const saved1 = await StorageService.saveFile(bytes1);
    v1Sha = saved1.sha256;
    v1Path = StorageService.getFilePath(saved1.storageKey);

    resource = await ResourceService.create({
      featureId: feature.id,
      filename: 'orig.3105',
      mimeType: 'application/octet-stream',
      fileSize: bytes1.length,
      sha256: saved1.sha256,
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
      targetRelativePath: 'Documents',
      targetFilename: 'patch.plist',
      storageKey: saved1.storageKey,
    });
  });

  afterAll(async () => {
    try {
      if (resource) {
        await db.auditLog.deleteMany({ where: { targetId: resource.id } });
        const versions = await db.resourceVersion.findMany({ where: { resourceId: resource.id } });
        for (const v of versions) {
          try { fs.unlinkSync(StorageService.getFilePath(v.storageKey)); } catch {}
        }
        await db.resourceVersion.deleteMany({ where: { resourceId: resource.id } });
        await db.resource.deleteMany({ where: { id: resource.id } });
      }
      if (feature) await db.feature.deleteMany({ where: { id: feature.id } });
      if (category) await db.category.deleteMany({ where: { id: category.id } });
      // Devices created by the download validation reference the license —
      // remove them first to satisfy the foreign key.
      const lic = await db.licenseKey.findFirst({ where: { notes: LICENSE_NOTES } });
      if (lic) {
        await db.device.deleteMany({ where: { licenseKeyId: lic.id } });
        await db.licenseKey.deleteMany({ where: { notes: LICENSE_NOTES } });
      }

      // Restore the shared AppConfig row exactly as it was before this suite.
      if (appConfigExisted && originalAppConfig !== null) {
        await db.appConfig.update({
          where: { id: 'default' },
          data: { config: originalAppConfig },
        });
      } else if (!appConfigExisted) {
        await db.appConfig.deleteMany({ where: { id: 'default' } });
      }
    } catch (e) {
      // Cleanup must not mask the test results, but is reported.
      console.warn('[patch_lifecycle] afterAll cleanup warning:', e);
    }
  });

  it('1. v1 persisted in real PostgreSQL with magic-byte header', async () => {
    expect(feature.id).toBeDefined();
    expect(resource.id).toBeDefined();

    const row = await db.resource.findUnique({
      where: { id: resource.id },
      include: { versions: true },
    });
    expect(row).not.toBeNull();
    expect(row!.versions).toHaveLength(1);
    expect(row!.versions[0].version).toBe('1.0.0');
    expect(row!.sha256).toBe(v1Sha);
    expect(fs.existsSync(v1Path)).toBe(true);

    const disk = fs.readFileSync(v1Path);
    expect(disk.subarray(0, 10).equals(MAGIC)).toBe(true);
  });

  it('2. REPLACE via HTTP: new version created, history preserved (Etapa 6)', async () => {
    const bytes2 = makePackage('v2-replacement-content');
    const res = await request(app)
      .post(`/api/v1/admin/resource/${resource.id}/version`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('releaseNotes', 'substituição real pelo painel')
      .attach('file', bytes2, 'replacement.3105');

    expect(res.status).toBe(200);
    v2Sha = res.body.sha256;
    expect(v2Sha).toBeDefined();
    expect(v2Sha).not.toBe(v1Sha);

    const versions = await db.resourceVersion.findMany({
      where: { resourceId: resource.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(versions).toHaveLength(2);
    expect(versions[0].version).toBe('1.0.0'); // history row untouched
    expect(versions[1].version).toBe('1.1.0'); // collision-safe derived label
    expect(versions[1].sha256).toBe(v2Sha);

    // Resource "latest" metadata now points to the replacement
    const fresh = await db.resource.findUnique({ where: { id: resource.id } });
    expect(fresh!.sha256).toBe(v2Sha);

    // BOTH files exist on disk (nothing was destroyed by the replacement)
    v2Path = StorageService.getFilePath(versions[1].storageKey);
    expect(fs.existsSync(v1Path)).toBe(true);
    expect(fs.existsSync(v2Path)).toBe(true);
  });

  it('3. duplicate version label -> 409, history never overwritten', async () => {
    const res = await request(app)
      .post(`/api/v1/admin/resource/${resource.id}/version`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('version', '1.0.0')
      .attach('file', makePackage('duplicate-attempt'), 'dup.3105');

    expect(res.status).toBe(409);
    expect(String(res.body.error)).toContain('Version already exists');

    const count = await db.resourceVersion.count({ where: { resourceId: resource.id } });
    expect(count).toBe(2);
  });

  it('4. DOWNLOAD bloqueia recurso NÃO publicado — 404 PATCH_NOT_PUBLISHED (Missão 21 §5)', async () => {
    const { key } = await LicenseService.createLicense(30, 2, LICENSE_NOTES);
    licenseKey = key;

    const res = await request(app)
      .post(`/api/v1/client/resource/${resource.id}/download`)
      .send({ key, deviceIdentifier: 'missao13-device' })
      .buffer(true)
      .parse(binaryParser);

    // O recurso existe e está habilitado, mas NUNCA foi publicado: o
    // download por id é recusado (fecha o gap P3 da Missão 20.6) e nada
    // é auditado como uso.
    expect(res.status).toBe(404);
    const body = Buffer.isBuffer(res.body) ? JSON.parse(res.body.toString('utf8')) : res.body;
    expect(body.code).toBe('PATCH_NOT_PUBLISHED');

    const audit = await db.auditLog.count({
      where: { action: 'RESOURCE_DOWNLOADED', targetId: resource.id },
    });
    expect(audit).toBe(0);
  });

  it('5. PUBLISH links the catalog element to the real resource (Etapa 4)', async () => {
    const res = await request(app)
      .post(`/api/v1/admin/patch/${feature.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.published).toBe(true);
    expect(res.body.resourceId).toBe(resource.id);
    expect(res.body.version).toBe('1.1.0');

    const cfg = await ConfigService.getConfig();
    expect(findElement(cfg.published, resource.id)).toBeDefined();
    expect(findElement(cfg.draft, resource.id)).toBeDefined();

    // The published catalog must round-trip through its own zod schema
    // WITHOUT losing resourceId/version (no silent strip).
    const parsed = appConfigSchema.parse(cfg.published);
    const el: any = findElement(parsed, resource.id);
    expect(el).toBeDefined();
    expect(el.resourceId).toBe(resource.id);
    expect(el.version).toBe('1.1.0');
    expect(el.type).toBe('action');
  });

  it('5a. DOWNLOAD publicado serve a VERSÃO ANUNCIADA com o hash do catálogo (Missão 21 §5)', async () => {
    const res = await request(app)
      .post(`/api/v1/client/resource/${resource.id}/download`)
      .send({ key: licenseKey, deviceIdentifier: 'missao13-device' })
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    const body: Buffer = res.body;
    expect(Buffer.isBuffer(body)).toBe(true);

    // A publicação registrou a versão 1.1.0 (a mais nova na época): o
    // download serve EXATAMENTE o que o catálogo anunciou (1.1.0/v2Sha).
    const servedHash = crypto.createHash('sha256').update(body).digest('hex');
    expect(servedHash).toBe(v2Sha);
    expect(body.includes(Buffer.from('v2-replacement-content'))).toBe(true);
    expect(body.includes(Buffer.from('v1-original-content'))).toBe(false);

    // Download audit trail (evidence of active device use)
    const audit = await db.auditLog.count({
      where: { action: 'RESOURCE_DOWNLOADED', targetId: resource.id },
    });
    expect(audit).toBeGreaterThanOrEqual(1);
  });

  it('5b. UNPUBLISH removes the element from draft AND published; PUBLISH restores it (Missão 17.9)', async () => {
    const un = await request(app)
      .post(`/api/v1/admin/patch/${feature.id}/unpublish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(un.status).toBe(200);
    expect(un.body.unpublished).toBe(true);
    expect(un.body.featureId).toBe(feature.id);
    expect(un.body.removed).toBeGreaterThan(0);

    // The element must be gone from BOTH catalogs (draft + published) and the
    // version bumped so devices re-sync — same contract as safe removal.
    let cfg = await ConfigService.getConfig();
    expect(findElement(cfg.published, resource.id)).toBeUndefined();
    expect(findElement(cfg.draft, resource.id)).toBeUndefined();

    // Unpublish must NOT touch data: resource, versions and the feature itself
    // are all preserved (it only leaves the catalog).
    const stillThere = await FeatureService.getDetail(feature.id);
    expect(stillThere).toBeDefined();
    expect(stillThere!.deletedAt).toBeFalsy();
    expect(stillThere!.resources.length).toBeGreaterThan(0);

    // Unknown feature -> 404 (route is authenticated, no silent success).
    const missing = await request(app)
      .post('/api/v1/admin/patch/00000000-0000-0000-0000-000000000000/unpublish')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(missing.status).toBe(404);

    // Restore the published state for the following tests (6 depends on the
    // element being present in the published catalog).
    const republish = await request(app)
      .post(`/api/v1/admin/patch/${feature.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(republish.status).toBe(200);
    expect(republish.body.published).toBe(true);

    cfg = await ConfigService.getConfig();
    expect(findElement(cfg.published, resource.id)).toBeDefined();
    expect(findElement(cfg.draft, resource.id)).toBeDefined();
  });

  it('6. AVAILABILITY off -> hidden from catalog, element disabled, download 404', async () => {
    await FeatureService.update(feature.id, { enabled: false });

    const all = await FeatureService.getAll();
    expect(all.find((f: any) => f.id === feature.id)).toBeUndefined();

    const cfg = await ConfigService.getConfig();
    const el: any = findElement(cfg.published, resource.id);
    expect(el).toBeDefined();
    expect(el.enabled).toBe(false); // mirrored into the iOS catalog

    const res = await request(app)
      .post(`/api/v1/client/resource/${resource.id}/download`)
      .send({ key: licenseKey, deviceIdentifier: 'missao13-device' })
      .buffer(true)
      .parse(binaryParser);
    expect(res.status).toBe(404);
  });

  it('7. SAFE REMOVAL blocked while patch is enabled (409 PATCH_ENABLED)', async () => {
    await FeatureService.update(feature.id, { enabled: true });

    const res = await request(app)
      .delete(`/api/v1/admin/feature/${feature.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(409);
    expect(String(res.body.error)).toContain('PATCH_ENABLED');
  });

  it('8. SAFE REMOVAL when disabled -> archived, ALL data preserved, catalog cleaned (Etapa 6)', async () => {
    await FeatureService.update(feature.id, { enabled: false });

    // Fresh evidence of recent device use right before removal
    await db.auditLog.create({
      data: { action: 'RESOURCE_DOWNLOADED', targetId: resource.id, details: 'recent use' },
    });

    const res = await request(app)
      .delete(`/api/v1/admin/feature/${feature.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.removed).toBe(true);
    expect(res.body.recentDownloads).toBeGreaterThanOrEqual(1);
    expect(res.body.preserved.resources).toBe(1);
    expect(res.body.preserved.versions).toBe(2);

    // Flagged, never destroyed: rows AND files intact
    const f = await db.feature.findUnique({
      where: { id: feature.id },
      include: { resources: { include: { versions: true } } },
    });
    expect(f).not.toBeNull();
    expect(f!.deletedAt).not.toBeNull();
    expect(f!.resources).toHaveLength(1);
    expect(f!.resources[0].versions).toHaveLength(2);
    expect(fs.existsSync(v1Path)).toBe(true);
    expect(fs.existsSync(v2Path)).toBe(true);

    // Hidden from the public catalog, visible (as archived) in the admin list
    const all = await FeatureService.getAll();
    expect(all.find((x: any) => x.id === feature.id)).toBeUndefined();
    const adminList = await FeatureService.listForAdmin();
    expect(adminList.find((x: any) => x.id === feature.id && x.deletedAt)).toBeDefined();

    // Removed from BOTH iOS catalogs so devices stop seeing it after sync
    const cfg = await ConfigService.getConfig();
    expect(findElement(cfg.published, resource.id)).toBeUndefined();
    expect(findElement(cfg.draft, resource.id)).toBeUndefined();

    // Detail endpoint still works (it is restorable, not destroyed)
    const det = await request(app)
      .get(`/api/v1/admin/feature/${feature.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(det.status).toBe(200);
    expect(det.body.deletedAt).toBeTruthy();
  });

  it('9. RESTORE brings the patch back to the admin list', async () => {
    const res = await request(app)
      .post(`/api/v1/admin/feature/${feature.id}/restore`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.deletedAt).toBeNull();

    const adminList = await FeatureService.listForAdmin();
    expect(adminList.find((x: any) => x.id === feature.id && !x.deletedAt)).toBeDefined();

    // Still disabled (availability is an independent decision)
    const all = await FeatureService.getAll();
    expect(all.find((x: any) => x.id === feature.id)).toBeUndefined();
  });

  it('10. RENAME keeps the permanent id; update whitelist rejects forged fields (Etapa 3)', async () => {
    const renamed = await FeatureService.update(feature.id, { name: 'Renomeado Missão 13' });
    expect(renamed.id).toBe(feature.id); // display name is never the identifier
    expect(renamed.name).toBe('Renomeado Missão 13');

    // Strict whitelist: id / deletedAt injection is rejected
    expect(() =>
      featureUpdateSchema.parse({
        name: 'X',
        id: 'attacker-rewrites-id',
        deletedAt: new Date().toISOString(),
      })
    ).toThrow();

    // Legitimate partial updates pass
    expect(featureUpdateSchema.parse({ name: 'X', enabled: false })).toEqual({
      name: 'X',
      enabled: false,
    });
  });
});
