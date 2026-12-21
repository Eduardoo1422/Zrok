/**
 * Missão 21 — Migração definitiva para patches dinâmicos (backend).
 *
 * Classificação:
 *   - Testes de INTEGRAÇÃO com PostgreSQL local REAL + app Express REAL via
 *     supertest (HTTP): Prisma, filesystem de storage e rotas reais.
 *   - O lado iOS (fetch/download/aplicação no iPhone) NÃO é coberto aqui:
 *     exige dispositivo real e Swift compilado — documentado como NÃO
 *     comprovado no RELATORIO_MISSAO_21.md (checagens estáticas separadas).
 *   - Não depende de rede externa nem de credenciais reais.
 *
 * Cobre (Etapa 8 do plano da missão):
 *   1. `/config/published` derivado da fonte real, SEM placeholders
 *      (Anti-Ban Protection / Instant Patch Loader / Cache Cleaner) e sem
 *      toggles/actions falsos (sem resourceId).
 *   2. Download BLOQUEADO para recurso nunca publicado (404
 *      PATCH_NOT_PUBLISHED) e para versão publicada ausente (404
 *      PATCH_VERSION_NOT_FOUND) — fecha o gap P3 da Missão 20.6.
 *   3. Storage abstraído (Etapa 6): driver local byte a byte, fábrica com
 *      erro explícito para `s3` não habilitado, validação anti
 *      path-traversal e persistência dos arquivos no disco.
 *
 * Isolamento: a suíte cria e remove os próprios dados/arquivos; o AppConfig
 * compartilhado NÃO é restaurado por snapshot (só os elementos desta suíte
 * são removidos no afterAll).
 */
import fs from 'fs';
import crypto from 'crypto';
import { db } from '../db';
import {
  FeatureService,
  ResourceService,
  StorageService,
  CategoryService,
} from '../services/data.service';
import { LicenseService } from '../services/license.service';
import {
  resolveStorageDriver,
  getStorageDriver,
  validateStorageKey,
} from '../services/storage/driver';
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

const asJson = (res: any) => {
  if (Buffer.isBuffer(res.body)) {
    try { return JSON.parse(res.body.toString('utf8')); } catch { return {}; }
  }
  return res.body || {};
};

/** Nomes e ids que NUNCA podem aparecer no catálogo publicado (Missão 21 §4). */
const FORBIDDEN_NAMES = [
  'Anti-Ban Protection',
  'Instant Patch Loader',
  'Cache Cleaner',
];
const FORBIDDEN_IDS = ['elem-1', 'elem-2', 'elem-3'];

describe('Missão 21 — Catálogo dinâmico derivado da fonte real (PostgreSQL real + HTTP real)', () => {
  const adminToken = createTestToken('missao-21-admin');
  const NOTES = 'missao-21-dynamic-catalog';
  const DEVICE = 'missao21-device';

  let category: any;
  let licenseKey = '';
  let feature: any;
  let resource: any;
  let fileBytes: Buffer;
  let filePath = '';

  const createdFeatureIds: string[] = [];
  const createdResourceIds: string[] = [];

  const findElement = (cfg: any, resId: string) =>
    (cfg?.tabs || []).flatMap((t: any) => t.elements || []).find((e: any) => e.resourceId === resId || e.id === resId);

  const getPublishedViaHttp = async () => {
    const res = await request(app).get('/api/v1/config/published');
    expect(res.status).toBe(200);
    expect(typeof res.body.version).toBe('number');
    expect(res.body.config).toBeDefined();
    return res.body;
  };

  const publish = (featureId: string) =>
    request(app)
      .post(`/api/v1/admin/patch/${featureId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

  const download = (resourceId: string) =>
    request(app)
      .post(`/api/v1/client/resource/${resourceId}/download`)
      .send({ key: licenseKey, deviceIdentifier: DEVICE })
      .buffer(true)
      .parse(binaryParser);

  async function disposePatch() {
    try {
      // Remove os elementos desta suíte do draft/published (read-modify-write
      // fresco, mesmo padrão das suítes de integração existentes).
      const row = await db.appConfig.findUnique({ where: { id: 'default' } });
      if (row) {
        const parsed = JSON.parse(row.config);
        const strip = (cfgObj: any) => {
          if (!cfgObj || !Array.isArray(cfgObj.tabs)) return cfgObj;
          cfgObj.tabs = cfgObj.tabs.map((t: any) => ({
            ...t,
            elements: (Array.isArray(t.elements) ? t.elements : [])
              .filter((e: any) => e && e.resourceId !== resource?.id),
          }));
          return cfgObj;
        };
        if (parsed.draft) strip(parsed.draft);
        if (parsed.published) strip(parsed.published);
        await db.appConfig.update({
          where: { id: 'default' },
          data: { config: JSON.stringify(parsed) },
        });
      }
      const versions = await db.resourceVersion.findMany({ where: { resourceId: resource.id } });
      for (const v of versions) {
        try { fs.unlinkSync(StorageService.getFilePath(v.storageKey)); } catch {}
      }
      await db.auditLog.deleteMany({ where: { targetId: resource.id } });
      await db.resourceVersion.deleteMany({ where: { resourceId: resource.id } });
      await db.resource.deleteMany({ where: { id: resource.id } });
      await db.auditLog.deleteMany({ where: { targetId: feature.id } });
      await db.feature.deleteMany({ where: { id: feature.id } });
      await db.category.deleteMany({ where: { id: category.id } });
    } catch (e) {
      console.warn('[missao21] disposePatch warning:', e);
    }
  }

  beforeAll(async () => {
    const existing = await db.appConfig.findUnique({ where: { id: 'default' } });
    expect(existing).not.toBeNull(); // default config seeded pelo setup

    category = await CategoryService.create({
      name: 'Missão 21 Dynamic',
      slug: `missao-21-${Date.now()}`,
      enabled: true,
    });

    const { key } = await LicenseService.createLicense(30, 2, NOTES);
    licenseKey = key;

    // Patch publicável real (magic + bplist), como no fluxo do painel.
    feature = await FeatureService.create({
      name: 'Missão 21 Dynamic Patch',
      description: 'Pacote dinâmico publicado pelo fluxo do painel',
      categoryId: category.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN',
    });
    createdFeatureIds.push(feature.id);

    fileBytes = makePackage('missao21-dynamic-content');
    const saved = await StorageService.saveFile(fileBytes);
    filePath = StorageService.getFilePath(saved.storageKey);

    resource = await ResourceService.create({
      featureId: feature.id,
      filename: 'missao21-dynamic.3105',
      mimeType: 'application/octet-stream',
      fileSize: fileBytes.length,
      sha256: saved.sha256,
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
      targetRelativePath: 'Documents',
      targetFilename: 'patch.plist',
      storageKey: saved.storageKey,
    });
    createdResourceIds.push(resource.id);
  });

  afterAll(async () => {
    await disposePatch();
  });

  // ---------- Etapa 4 — contrato /config/published ----------

  it('1. ANTES de publicar: recurso não aparece no catálogo público', async () => {
    const body = await getPublishedViaHttp();
    expect(findElement(body.config, resource.id)).toBeUndefined();
  });

  it('2. DEPOIS de publicar: catálogo deriva da fonte real com recurso/versão/sha256 (sem placeholders)', async () => {
    const res = await publish(feature.id);
    expect(res.status).toBe(200);

    const body = await getPublishedViaHttp();
    const el = findElement(body.config, resource.id);
    expect(el).toBeDefined();

    // Contrato iOS (Etapa 4): dados REAIS do recurso publicado.
    expect(el.resourceId).toBe(resource.id);
    expect(el.name).toBe('Missão 21 Dynamic Patch');
    expect(el.description).toContain('fluxo do painel');
    expect(el.category).toBe('Missão 21 Dynamic');
    expect(typeof el.version).toBe('string');
    expect(typeof el.versionId).toBe('string');
    expect(el.sha256).toBe(crypto.createHash('sha256').update(fileBytes).digest('hex'));
    expect(typeof el.enabled).toBe('boolean');

    // Sem placeholders legados e sem patches falsos (Etapa 4).
    const allElements = (body.config.tabs || []).flatMap((t: any) => t.elements || []);
    for (const e of allElements) {
      expect(FORBIDDEN_IDS).not.toContain(e.id);
      expect(FORBIDDEN_NAMES).not.toContain(e.name);
      if (e.type === 'toggle' || e.type === 'action') {
        expect(typeof e.resourceId).toBe('string');
        expect(e.resourceId.length).toBeGreaterThan(0);
      }
    }
  });

  it('3. Download do recurso publicado devolve EXATAMENTE o arquivo anunciado (SHA-256 confere)', async () => {
    const res = await download(resource.id);
    expect(res.status).toBe(200);
    const body: Buffer = res.body;
    expect(Buffer.isBuffer(body)).toBe(true);
    const served = crypto.createHash('sha256').update(body).digest('hex');
    expect(served).toBe(crypto.createHash('sha256').update(fileBytes).digest('hex'));
    expect(body.equals(fileBytes)).toBe(true);
  });

  // ---------- Etapa 2/5 — download nunca inventa disponibilidade ----------

  it('4. Download BLOQUEADO para recurso nunca publicado → 404 PATCH_NOT_PUBLISHED', async () => {
    // Recurso criado agora e NUNCA publicado (nem pelo fluxo do painel).
    const extraFeature = await FeatureService.create({
      name: 'Missão 21 Não Publicado',
      description: 'Nunca publicado — download deve ser recusado',
      categoryId: category.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN',
    });
    createdFeatureIds.push(extraFeature.id);

    const bytes = makePackage('never-published');
    const saved = await StorageService.saveFile(bytes);
    const extraResource = await ResourceService.create({
      featureId: extraFeature.id,
      filename: 'nunca-publicado.3105',
      mimeType: 'application/octet-stream',
      fileSize: bytes.length,
      sha256: saved.sha256,
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
      targetRelativePath: 'Documents',
      targetFilename: 'patch.plist',
      storageKey: saved.storageKey,
    });
    createdResourceIds.push(extraResource.id);

    const res = await download(extraResource.id);
    expect(res.status).toBe(404);
    expect(asJson(res).code).toBe('PATCH_NOT_PUBLISHED');

    // Nada é auditado como uso de um patch não publicado.
    const audit = await db.auditLog.count({
      where: { action: 'RESOURCE_DOWNLOADED', targetId: extraResource.id },
    });
    expect(audit).toBe(0);

    // Limpeza imediata deste cenário.
    try { fs.unlinkSync(StorageService.getFilePath(saved.storageKey)); } catch {}
    await db.auditLog.deleteMany({ where: { targetId: extraResource.id } });
    await db.resourceVersion.deleteMany({ where: { resourceId: extraResource.id } });
    await db.resource.deleteMany({ where: { id: extraResource.id } });
    await db.feature.deleteMany({ where: { id: extraFeature.id } });
  });

  it('5. Download com versão publicada APAGADA do banco → 404 PATCH_VERSION_NOT_FOUND', async () => {
    // Simula inconsistência real (ex.: limpeza acidental): a versão registrada
    // no elemento publicado não existe mais. O download NÃO pode servir outra
    // versão nem simular sucesso.
    const versions = await db.resourceVersion.findMany({ where: { resourceId: resource.id } });
    expect(versions.length).toBeGreaterThanOrEqual(1);
    const victim = versions[0];
    await db.resourceVersion.delete({ where: { id: victim.id } });

    try {
      const res = await download(resource.id);
      expect(res.status).toBe(404);
      expect(asJson(res).code).toBe('PATCH_VERSION_NOT_FOUND');
    } finally {
      // Restaura a versão para o restante da suíte/dispose.
      await db.resourceVersion.create({
        data: {
          id: victim.id,
          resourceId: resource.id,
          version: victim.version,
          filename: victim.filename,
          sha256: victim.sha256,
          storageKey: victim.storageKey,
          fileSize: victim.fileSize,
          targetBundleId: victim.targetBundleId,
          targetRelativePath: victim.targetRelativePath,
          targetFilename: victim.targetFilename,
          createdAt: victim.createdAt,
        },
      });
    }
  });

  it('6. Editor não injeta placeholders/toggles falsos no catálogo (reconcile + verificação)', async () => {
    // Tenta colocar de volta os ids/names legados no draft (como o editor
    // antigo fazia). O saveDraft reconcilia e a publicação só snapshot o
    // draft; o catálogo final NUNCA pode exibir esses itens.
    const row = await db.appConfig.findUnique({ where: { id: 'default' } });
    expect(row).not.toBeNull();
    const wrapper = JSON.parse(row!.config);
    const draft = wrapper.draft || wrapper; // AppConfigPayload fresco
    const home = (draft.tabs || []).find((t: any) => t.id === 'home') || draft.tabs[0];
    home.elements = home.elements || [];
    home.elements.push(
      { id: 'elem-1', name: 'Anti-Ban Protection', description: 'fake', icon: '🛡️', type: 'toggle', enabled: true, order: 90 },
      { id: 'elem-2', name: 'Instant Patch Loader', description: 'fake', icon: '⚡', type: 'info', enabled: true, order: 91 },
      { id: 'elem-3', name: 'Cache Cleaner', description: 'fake', icon: '🗑️', type: 'info', enabled: true, order: 92 },
    );

    const saveRes = await request(app)
      .put('/api/v1/admin/config/draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(draft);
    // Pode ser 400 (reconcile rejeita) ou 200 (reconcile descarta): em
    // qualquer caso o catálogo publicado final não pode exibi-los.
    expect([200, 400]).toContain(saveRes.status);
    if (saveRes.status === 200) {
      const pubRes = await publish(feature.id);
      expect(pubRes.status).toBe(200);
    }

    const body = await getPublishedViaHttp();
    const allElements = (body.config.tabs || []).flatMap((t: any) => t.elements || []);
    for (const forbiddenId of FORBIDDEN_IDS) {
      expect(allElements.find((e: any) => e.id === forbiddenId)).toBeUndefined();
    }
    for (const forbiddenName of FORBIDDEN_NAMES) {
      expect(allElements.find((e: any) => e.name === forbiddenName)).toBeUndefined();
    }
    // E o patch real continua publicado e íntegro.
    expect(findElement(body.config, resource.id)).toBeDefined();
  });

  // ---------- Etapa 6 — armazenamento abstraído e persistente ----------

  it('7. Storage driver local: roundtrip byte a byte + chave UUID segura', async () => {
    const driver = resolveStorageDriver('local');
    expect(driver.name).toBe('local');

    const payload = Buffer.concat([MAGIC, Buffer.from('driver-roundtrip')]);
    const { storageKey, sha256 } = await driver.save(payload);
    expect(validateStorageKey(storageKey)).toBeUndefined();
    expect(sha256).toBe(crypto.createHash('sha256').update(payload).digest('hex'));

    expect(await driver.exists(storageKey)).toBe(true);
    const readBack = await driver.read(storageKey);
    expect(readBack.equals(payload)).toBe(true);

    // Persistência: um driver NOVO lê o mesmo arquivo do disco (nada é
    // mantido apenas em memória — fecha a preocupação de efemeridade).
    const fresh = resolveStorageDriver('local');
    const readFresh = await fresh.read(storageKey);
    expect(readFresh.equals(payload)).toBe(true);

    await driver.remove(storageKey);
    expect(await driver.exists(storageKey)).toBe(false);
    expect(await fresh.exists(storageKey)).toBe(false);
  });

  it('8. Storage: rejeita path traversal e chaves inválidas', async () => {
    const driver = resolveStorageDriver('local');
    expect(() => driver.path('../../../etc/passwd')).toThrow();
    expect(() => validateStorageKey('..')).toThrow();
    expect(() => validateStorageKey('a/b')).toThrow();
    expect(() => validateStorageKey('')).toThrow();
    expect(await driver.exists('../../../etc/passwd')).toBe(false);
  });

  it('9. Storage: fábrica explícita — s3 não habilitado e valores desconhecidos ERRAM (nunca fallback silencioso)', () => {
    expect(() => resolveStorageDriver('s3')).toThrow(/s3.*não está habilitado/i);
    expect(() => resolveStorageDriver('minio')).toThrow(/desconhecido/i);
    // Padrão do projeto é local (STORAGE_DRIVER default).
    const driver = getStorageDriver();
    expect(driver.name).toBe('local');
  });
});
