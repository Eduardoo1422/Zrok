/**
 * Missão 22 — Etapa 6: TESTE CONTROLADO do fluxo de publicação/download
 * em ambiente TOTALMENTE ISOLADO (12 passos do plano da missão).
 *
 * Isolamento:
 *  - PostgreSQL LOCAL (localhost:5432) — o teste recusa rodar se a
 *    DATABASE_URL apontar para supabase.co (produção) — nunca se usa
 *    Supabase de produção como ambiente de teste.
 *  - Categoria/licença/feature/recurso próprios, removidos em afterAll;
 *    elementos de catálogo alheios jamais são tocados.
 *  - Fixture `.3105` GERADA pelo codec de referência (scripts/codec3105.py,
 *    espelho do Swift) com schemaVersion 9 — pacote sintético de alvo
 *    `com.example.target` (NENHUM patch de jogo é executado, modificado ou
 *    publicado aqui).
 *
 * Os 12 passos (um `it` por passo, na ordem):
 *  1 recurso teste → 2 arquivo .3105 válido → 3 upload → 4 magic →
 *  5 SHA-256 → 6 versão → 7 publicar → 8 catálogo → 9 download →
 * 10 SHA conferido → 11 despublicar → 12 download = 404.
 *
 * Classificação: TESTES DE INTEGRAÇÃO REAIS (app Express + Prisma +
 * filesystem de storage + HTTP via supertest), não mocks.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { db } from '../db';
import { StorageService } from '../services/data.service';
import { LicenseService } from '../services/license.service';
import { createTestToken } from './utils';

const request = require('supertest');
const { app } = require('../app');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'missao22');
const FIXTURE_V9 = path.join(FIXTURE_DIR, 'controlled_v9.3105');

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
const sha256Hex = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

describe('Missão 22 — Fluxo controlado de publicação (isolado, 12 passos)', () => {
  const adminToken = createTestToken('missao-22-admin');
  const NOTES = 'missao-22-controlled-flow';
  const DEVICE = 'missao22-device';
  const MAGIC = Buffer.from('3105PATCH\0');

  let licenseKey = '';
  let category: any;
  let feature: any;
  let resource: any;
  let uploadedBytes: Buffer;
  let uploadedSha = '';
  let storageFilePath = '';

  const createdFeatureIds: string[] = [];

  const findElement = (cfg: any, resId: string) =>
    (cfg?.tabs || []).flatMap((t: any) => t.elements || []).find((e: any) => e.resourceId === resId);

  const getPublishedViaHttp = async () => {
    const res = await request(app).get('/api/v1/config/published');
    expect(res.status).toBe(200);
    expect(typeof res.body.version).toBe('number');
    return res.body;
  };

  const download = () =>
    request(app)
      .post(`/api/v1/client/resource/${resource.id}/download`)
      .send({ key: licenseKey, deviceIdentifier: DEVICE })
      .buffer(true)
      .parse(binaryParser);

  beforeAll(async () => {
    // ---- ISOLAMENTO: recusa absoluta de rodar contra produção ----------
    const dbUrl = process.env.DATABASE_URL || '';
    expect(dbUrl).not.toMatch(/supabase\.co/i);
    expect(dbUrl).not.toMatch(/:5432\/.*supabase/i);

    // ---- Passo 2 (pré-requisito): fixture .3105 válida gerada pelo codec
    fs.mkdirSync(FIXTURE_DIR, { recursive: true });
    const py = [
      'import sys',
      `sys.path.insert(0, ${JSON.stringify(path.join(REPO_ROOT, 'scripts'))})`,
      'import codec3105 as c',
      'project = c.make_project("M22 Controlled Fixture")', // alvo com.example.target
      'blob = c.encode(project, schema_version=9)',
      'open(sys.argv[1], "wb").write(blob)',
    ].join('\n');
    try {
      execFileSync('python3', ['-c', py, FIXTURE_V9], { stdio: 'pipe' });
    } catch (e: any) {
      throw new Error(
        `Falha ao gerar a fixture .3105 com scripts/codec3105.py (python3 + cryptography obrigatórios): ${e?.message}`
      );
    }
    uploadedBytes = fs.readFileSync(FIXTURE_V9);

    // ---- dados próprios da suíte (categoria é criada via HTTP no passo 1)
    const lic = await LicenseService.createLicense(30, 2, NOTES);
    licenseKey = lic.key;
  });

  afterAll(async () => {
    try {
      if (resource) {
        const versions = await db.resourceVersion.findMany({ where: { resourceId: resource.id } });
        for (const v of versions) {
          try { fs.unlinkSync(StorageService.getFilePath(v.storageKey)); } catch {}
        }
        await db.auditLog.deleteMany({ where: { targetId: resource.id } });
        await db.resourceVersion.deleteMany({ where: { resourceId: resource.id } });
        await db.resource.deleteMany({ where: { id: resource.id } });
      }
      // Redundância defensiva: qualquer resource remanescente da feature
      // (ex.: falha a meio caminho) é removido antes da própria feature.
      const leftovers = await db.resource.findMany({
        where: { featureId: { in: createdFeatureIds } },
      });
      for (const r of leftovers) {
        const versions = await db.resourceVersion.findMany({ where: { resourceId: r.id } });
        for (const v of versions) {
          try { fs.unlinkSync(StorageService.getFilePath(v.storageKey)); } catch {}
        }
        await db.auditLog.deleteMany({ where: { targetId: r.id } });
        await db.resourceVersion.deleteMany({ where: { resourceId: r.id } });
        await db.resource.deleteMany({ where: { id: r.id } });
      }
      for (const fid of createdFeatureIds) {
        await db.auditLog.deleteMany({ where: { targetId: fid } });
      }
      if (feature) await db.feature.deleteMany({ where: { id: feature.id } });
      if (category) await db.category.deleteMany({ where: { id: category.id } });

      const lic = await db.licenseKey.findFirst({ where: { notes: NOTES } });
      if (lic) {
        await db.device.deleteMany({ where: { licenseKeyId: lic.id } });
        await db.licenseKey.deleteMany({ where: { notes: NOTES } });
      }
    } catch (e) {
      console.warn('[missao22] afterAll cleanup warning:', e);
    }
  });

  // ---------------- Passo 1: recurso teste ------------------------------

  it('1. recurso teste criado via API admin (categoria + feature próprios)', async () => {
    const cat = await request(app)
      .post('/api/v1/admin/category')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Missão 22 Controlada', slug: `m22-${Date.now()}`, enabled: true });
    expect(cat.status).toBe(200);
    expect(cat.body.id).toBeDefined();
    category = cat.body;

    const res = await request(app)
      .post('/api/v1/admin/feature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'M22-Fluxo-Controlado',
        description: 'Fixture sintética de teste — Missão 22 (sem patch de jogo)',
        categoryId: category.id,
        iconName: 'scope',
        enabled: true,
        status: 'GREEN',
      });
    expect(res.status).toBe(200);
    expect(res.body.id).toBeDefined();
    feature = res.body;
    createdFeatureIds.push(feature.id);

    // Ainda não publicado: o catálogo público não o contém.
    const catalog = await getPublishedViaHttp();
    expect(findElement(catalog.config, 'any-resource')).toBeUndefined();
  });

  // ---------------- Passo 2: arquivo .3105 válido -----------------------

  it('2. arquivo .3105 válido gerado pelo codec de referência (schemaVersion 9)', () => {
    expect(fs.existsSync(FIXTURE_V9)).toBe(true);
    expect(uploadedBytes.length).toBeGreaterThan(18);
    expect(uploadedBytes.subarray(0, 10).equals(MAGIC)).toBe(true);
    expect(uploadedBytes.subarray(10, 18).toString('latin1')).toBe('bplist00');

    // O envelope REAL do arquivo é schemaVersion 9 e está no conjunto
    // suportado {1,2,3,9} (validação profunda: scripts/test_codec3105.py).
    const out = execFileSync('python3', [
      '-c',
      [
        'import sys, plistlib',
        `sys.path.insert(0, ${JSON.stringify(path.join(REPO_ROOT, 'scripts'))})`,
        'import codec3105 as c',
        'blob = open(sys.argv[1], "rb").read()',
        'env = c.parse_envelope(blob)',
        'print(env["schemaVersion"])',
        'assert env["schemaVersion"] in c.SUPPORTED_SCHEMA_VERSIONS',
        'c.decode(blob)', // valida digests/integridade de ponta a ponta
      ].join('\n'),
      FIXTURE_V9,
    ], { encoding: 'utf8' });
    expect(out.trim()).toBe('9');
  });

  // ---------------- Passo 3: upload ------------------------------------

  it('3. upload do pacote via POST /admin/resource (multipart)', async () => {
    const res = await request(app)
      .post('/api/v1/admin/resource')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('featureId', feature.id)
      .field('targetBundleId', 'com.example.target')
      .field('targetRelativePath', 'Documents')
      .field('targetFilename', 'patch.plist')
      .attach('file', uploadedBytes, 'M22-Controle.3105');
    expect(res.status).toBe(200);
    expect(res.body.id).toBeDefined();
    expect(res.body.sha256).toBe(sha256Hex(uploadedBytes));
    resource = res.body;
    // `storageKey` vive em resourceVersion (não em resource) — busca a
    // versão criada no próprio upload para localizar o arquivo no storage.
    const detail = await request(app)
      .get(`/api/v1/admin/resource/${resource.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.versions).toHaveLength(1);
    storageFilePath = StorageService.getFilePath(detail.body.versions[0].storageKey);
    expect(fs.existsSync(storageFilePath)).toBe(true);
  });

  // ---------------- Passo 4: magic bytes --------------------------------

  it('4. magic bytes "3105PATCH\\0" conferidos (arquivo no storage + rejeição de inválido)', async () => {
    const stored = fs.readFileSync(storageFilePath);
    expect(stored.subarray(0, 10).equals(MAGIC)).toBe(true);
    expect(stored.equals(uploadedBytes)).toBe(true); // byte a byte

    // Rejeição explícita de pacote sem magic (nada é gravado no storage).
    const before = await db.resourceVersion.count({ where: { resourceId: resource.id } });
    const bad = await request(app)
      .post(`/api/v1/admin/resource/${resource.id}/version`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('NOT-A-3105-PACKAGE'), 'fake.3105');
    expect(bad.status).toBe(400);
    expect(String(asJson(bad).error)).toContain('magic bytes');
    const after = await db.resourceVersion.count({ where: { resourceId: resource.id } });
    expect(after).toBe(before);
  });

  // ---------------- Passo 5: SHA-256 ------------------------------------

  it('5. SHA-256 registrado no banco confere com os bytes enviados', async () => {
    expect(resource.sha256).toBeDefined();
    expect(resource.sha256).toBe(sha256Hex(uploadedBytes));
    const stored = fs.readFileSync(storageFilePath);
    expect(sha256Hex(stored)).toBe(resource.sha256);
    uploadedSha = resource.sha256;
  });

  // ---------------- Passo 6: versão -------------------------------------

  it('6. versão 1.0.0 registrada para o recurso', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/resource/${resource.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.versions)).toBe(true);
    expect(res.body.versions).toHaveLength(1);
    expect(res.body.versions[0].version).toBe('1.0.0');
    expect(res.body.versions[0].sha256).toBe(uploadedSha);
    expect(res.body.versions[0].storageKey).toBe(path.basename(storageFilePath));
  });

  // ---------------- Passo 7: publicar -----------------------------------

  it('7. publicação via POST /admin/patch/:id/publish', async () => {
    const res = await request(app)
      .post(`/api/v1/admin/patch/${feature.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.published).toBe(true);
    expect(res.body.resourceId).toBe(resource.id);
    expect(res.body.version).toBe('1.0.0');
    expect(res.body.sha256).toBe(uploadedSha);
  });

  // ---------------- Passo 8: catálogo -----------------------------------

  it('8. catálogo público (/config/published) contém o elemento com versão e SHA-256', async () => {
    const catalog = await getPublishedViaHttp();
    const el: any = findElement(catalog.config, resource.id);
    expect(el).toBeDefined();
    expect(el.version).toBe('1.0.0');
    expect(el.sha256).toBe(uploadedSha);
    expect(el.enabled).toBe(true);
    expect(el.targetBundleId).toBe('com.example.target');
  });

  // ---------------- Passo 9: download -----------------------------------

  it('9. download via POST /client/resource/:id/download devolve o pacote', async () => {
    const dl = await download();
    expect(dl.status).toBe(200);
    expect(Buffer.isBuffer(dl.body)).toBe(true);
    expect(dl.body.subarray(0, 10).equals(MAGIC)).toBe(true);
    expect(dl.body.equals(uploadedBytes)).toBe(true);
  });

  // ---------------- Passo 10: SHA conferido ------------------------------

  it('10. SHA-256 do download confere com o publicado e com o do banco', async () => {
    const dl = await download();
    expect(dl.status).toBe(200);
    const actual = sha256Hex(dl.body);
    expect(actual).toBe(uploadedSha);

    const catalog = await getPublishedViaHttp();
    const el: any = findElement(catalog.config, resource.id);
    expect(el.sha256).toBe(actual);

    const dbVersion = await db.resourceVersion.findFirst({ where: { resourceId: resource.id } });
    expect(dbVersion?.sha256).toBe(actual);
  });

  // ---------------- Passo 11: despublicar -------------------------------

  it('11. despublicação via POST /admin/patch/:id/unpublish remove o elemento', async () => {
    const res = await request(app)
      .post(`/api/v1/admin/patch/${feature.id}/unpublish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.unpublished).toBe(true);
    expect(res.body.removed).toBeGreaterThanOrEqual(1);

    const catalog = await getPublishedViaHttp();
    expect(findElement(catalog.config, resource.id)).toBeUndefined();

    // O arquivo NÃO é apagado pela despublicação (só sai do catálogo).
    expect(fs.existsSync(storageFilePath)).toBe(true);
  });

  // ---------------- Passo 12: download vira 404 --------------------------

  it('12. após despublicar, o download passa a ser 404 PATCH_NOT_PUBLISHED', async () => {
    const dl = await download();
    expect(dl.status).toBe(404);
    expect(asJson(dl).code).toBe('PATCH_NOT_PUBLISHED');
    // E o arquivo permanece íntegro para uma eventual republicação.
    expect(sha256Hex(fs.readFileSync(storageFilePath))).toBe(uploadedSha);
  });
});
