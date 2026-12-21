/**
 * Missão 14 — Contrato único do patch publicado + cenários de ponta a ponta.
 *
 * Classificação (importante para o RELATORIO_MISSAO_14.md):
 *   - TESTES DE INTEGRAÇÃO com PostgreSQL local REAL + app Express REAL via
 *     supertest (HTTP). NÃO são mocks: Prisma, filesystem de storage e as
 *     rotas HTTP são as reais.
 *   - O lado iOS (fetch/sync/download/aplicação no iPhone) NÃO é coberto
 *     aqui: exige dispositivo real e Swift compilado — documentado como NÃO
 *     comprovado no relatório (revisão estática + script de dispositivo).
 *   - Não depende de rede externa nem de credenciais reais.
 *
 * Isolamento (Etapa 9): cada cenário cria e remove os próprios dados/arquivos.
 * O AppConfig compartilhado NÃO é restaurado por snapshot (isso apagaria
 * publicações feitas por outras suítes em paralelo): em afterAll apenas os
 * elementos publicados por ESTA suíte são removidos, nada pré-existente é
 * tocado.
 */
import fs from 'fs';
import crypto from 'crypto';
import net from 'net';
import { db } from '../db';
import {
  FeatureService,
  ResourceService,
  StorageService,
  CategoryService,
  ConfigService,
} from '../services/data.service';
import { appConfigSchema, deviceSyncStatusSchema } from '../utils/validation';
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

const sha256Hex = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * The download helper parses responses as binary (the payload IS the .3105
 * file), so error responses arrive as a Buffer. This recovers the JSON body
 * for status/code assertions.
 */
const asJson = (res: any) => {
  if (Buffer.isBuffer(res.body)) {
    try { return JSON.parse(res.body.toString('utf8')); } catch { return {}; }
  }
  return res.body || {};
};

describe('Missão 14 — Contrato + cenários A–H (PostgreSQL real + HTTP real)', () => {
  const adminToken = createTestToken('missao-14-admin');
  const NOTES = 'missao-14-contract';
  const DEVICE = 'missao14-device';

  let category: any;
  let licenseKey = '';

  // Everything this suite created, for guaranteed cleanup.
  const createdFeatureIds: string[] = [];
  const createdResourceIds: string[] = [];
  const createdFilePaths: string[] = [];

  // ---------- helpers ----------

  const findElement = (cfg: any, resId: string) =>
    (cfg?.tabs || []).flatMap((t: any) => t.elements || []).find((e: any) => e.resourceId === resId);

  const getPublishedViaHttp = async () => {
    const res = await request(app).get('/api/v1/config/published');
    expect(res.status).toBe(200);
    // iOS contract: { version: Int, config: {...} }
    expect(typeof res.body.version).toBe('number');
    expect(res.body.config).toBeDefined();
    return res.body;
  };

  async function createPatch(name: string, payload: string) {
    const feature = await FeatureService.create({
      name,
      description: `Missão 14 scenario patch: ${name}`,
      categoryId: category.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN',
    });
    createdFeatureIds.push(feature.id);

    const bytes = makePackage(payload);
    const saved = await StorageService.saveFile(bytes);
    const filePath = StorageService.getFilePath(saved.storageKey);
    createdFilePaths.push(filePath);

    const resource = await ResourceService.create({
      featureId: feature.id,
      filename: `${name}.3105`,
      mimeType: 'application/octet-stream',
      fileSize: bytes.length,
      sha256: saved.sha256,
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
      targetRelativePath: 'Documents',
      targetFilename: `${name}.plist`,
      storageKey: saved.storageKey,
    });
    createdResourceIds.push(resource.id);

    return { feature, resource, bytes, sha: saved.sha256, filePath };
  }

  const addVersion = (resourceId: string, bytes: Buffer, filename = 'replacement.3105') =>
    request(app)
      .post(`/api/v1/admin/resource/${resourceId}/version`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', bytes, filename);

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

  const removePatch = async (featureId: string) => {
    // Safe removal requires the patch to be disabled first (Etapa 6).
    await FeatureService.update(featureId, { enabled: false });
    return request(app)
      .delete(`/api/v1/admin/feature/${featureId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  };

  /** Full cleanup for one scenario: catalog elements, rows and files. */
  async function disposePatch(patch: {
    feature: any;
    resource: any;
    filePath?: string;
    /** When a feature owns several resources, delete the feature only after
     *  the last resource is gone (avoids a foreign-key violation). */
    skipFeatureDelete?: boolean;
  }) {
    try {
      await purgeCatalogElements([patch.resource.id]);
      const versions = await db.resourceVersion.findMany({ where: { resourceId: patch.resource.id } });
      for (const v of versions) {
        try { fs.unlinkSync(StorageService.getFilePath(v.storageKey)); } catch {}
      }
      await db.auditLog.deleteMany({ where: { targetId: patch.resource.id } });
      await db.resourceVersion.deleteMany({ where: { resourceId: patch.resource.id } });
      await db.resource.deleteMany({ where: { id: patch.resource.id } });
      if (!patch.skipFeatureDelete) {
        await db.auditLog.deleteMany({ where: { targetId: patch.feature.id } });
        await db.feature.deleteMany({ where: { id: patch.feature.id } });
      }
    } catch (e) {
      console.warn('[missao14] disposePatch warning:', e);
    }
  }

  /** Remove only the catalog elements this suite published (never the rest). */
  async function purgeCatalogElements(resourceIds: string[]) {
    if (!resourceIds.length) return;
    const rec = await db.appConfig.findUnique({ where: { id: 'default' } });
    if (!rec) return;
    let parsed: any;
    try { parsed = JSON.parse(rec.config); } catch { return; }
    const idSet = new Set(resourceIds);
    let removed = 0;
    for (const cfg of [parsed.draft, parsed.published]) {
      if (!cfg || !Array.isArray(cfg.tabs)) continue;
      for (const tab of cfg.tabs) {
        if (!Array.isArray(tab.elements)) continue;
        const before = tab.elements.length;
        tab.elements = tab.elements.filter(
          (el: any) => !(el.resourceId && idSet.has(el.resourceId)) && !(el.id && idSet.has(el.id))
        );
        removed += before - tab.elements.length;
      }
    }
    if (removed > 0) {
      await db.appConfig.update({
        where: { id: 'default' },
        data: { config: JSON.stringify(parsed) },
      });
    }
  }

  beforeAll(async () => {
    category = await CategoryService.create({
      name: 'Missão 14 Contract',
      slug: `missao-14-${Date.now()}`,
      enabled: true,
    });
    const lic = await LicenseService.createLicense(30, 2, NOTES);
    licenseKey = lic.key;
  });

  afterAll(async () => {
    try {
      await purgeCatalogElements(createdResourceIds);
      for (const rid of createdResourceIds) {
        const versions = await db.resourceVersion.findMany({ where: { resourceId: rid } });
        for (const v of versions) {
          try { fs.unlinkSync(StorageService.getFilePath(v.storageKey)); } catch {}
        }
        await db.auditLog.deleteMany({ where: { targetId: rid } });
        await db.resourceVersion.deleteMany({ where: { resourceId: rid } });
      }
      await db.resource.deleteMany({ where: { id: { in: createdResourceIds } } });
      for (const fid of createdFeatureIds) {
        await db.auditLog.deleteMany({ where: { targetId: fid } });
      }
      await db.feature.deleteMany({ where: { id: { in: createdFeatureIds } } });
      if (category) await db.category.deleteMany({ where: { id: category.id } });

      const lic = await db.licenseKey.findFirst({ where: { notes: NOTES } });
      if (lic) {
        await db.device.deleteMany({ where: { licenseKeyId: lic.id } });
        await db.licenseKey.deleteMany({ where: { notes: NOTES } });
      }
    } catch (e) {
      console.warn('[missao14] afterAll cleanup warning:', e);
    }
  });

  // ---------- Etapa 3: contrato (Zod) ----------

  it('C1. appConfigSchema exige resourceId em element type=action e preserva o contrato', () => {
    const base = (elements: any[]) => ({
      tabs: [{ id: 't', name: 'T', icon: 'x', order: 0, elements }],
      hero: { imageUrl: '', title: 'T', subtitle: 'S' },
      theme: {
        background: '#000000', cardBackground: '#111111', textColor: '#ffffff',
        secondaryText: '#888888', buttonColor: '#3b82f6', accentColor: '#10b981',
        borderColor: '#333333',
      },
    });
    const uuid = '3b2f6f9e-1f2b-4c3d-8e4f-5a6b7c8d9e0f';
    const action = (extra: any = {}) => ({
      id: 'a1', name: 'A', icon: 'x', type: 'action', enabled: true, order: 0,
      resourceId: uuid, version: '1.0.0', status: 'GREEN',
      sha256: 'a'.repeat(64), targetBundleId: 'com.example.app', ...extra,
    });

    // 1. action WITHOUT resourceId => explicit contract violation (no silent
    //    fallback to the element id, which caused 404 downloads).
    const missing = base([{ id: 'a1', name: 'A', icon: 'x', type: 'action', enabled: true, order: 0 }]);
    expect(appConfigSchema.safeParse(missing).success).toBe(false);

    // 2. action WITH the full contract => valid, nothing stripped.
    const ok = appConfigSchema.safeParse(base([action()]));
    expect(ok.success).toBe(true);
    const parsed: any = appConfigSchema.parse(base([action()]));
    const el = parsed.tabs[0].elements[0];
    expect(el).toMatchObject({
      id: 'a1', resourceId: uuid, version: '1.0.0', type: 'action',
      enabled: true, status: 'GREEN', sha256: 'a'.repeat(64),
      targetBundleId: 'com.example.app',
    });

    // 3. non-action elements do not need a resource.
    const toggle = base([{ id: 't1', name: 'T', icon: 'x', type: 'toggle', enabled: true, order: 0 }]);
    expect(appConfigSchema.safeParse(toggle).success).toBe(true);

    // 4. invalid compatibility/status fields are rejected, not coerced.
    expect(appConfigSchema.safeParse(base([action({ status: 'BLUE' })])).success).toBe(false);
    expect(appConfigSchema.safeParse(base([action({ sha256: 'short' })])).success).toBe(false);
    expect(appConfigSchema.safeParse(base([action({ resourceId: 'not-a-uuid' })])).success).toBe(false);
  });

  // ---------- Etapa 9 — Cenário A: primeiro patch ----------

  it('A. primeiro patch: create -> upload -> publish -> catálogo -> download (HTTP real)', async () => {
    const patch = await createPatch('M14-Cenario-A', 'scenario-a-content');
    expect(patch.resource.id).toBeDefined();

    // Catalog BEFORE publishing: the patch does not exist yet on iOS.
    const before = await getPublishedViaHttp();
    expect(findElement(before.config, patch.resource.id)).toBeUndefined();

    const pub = await publish(patch.feature.id);
    expect(pub.status).toBe(200);
    expect(pub.body.published).toBe(true);
    expect(pub.body.resourceId).toBe(patch.resource.id);
    expect(pub.body.version).toBe('1.0.0');
    expect(pub.body.sha256).toBe(patch.sha);

    // Catalog AFTER: single contract, all required fields present.
    const after = await getPublishedViaHttp();
    const el: any = findElement(after.config, patch.resource.id);
    expect(el).toBeDefined();
    expect(el).toMatchObject({
      id: patch.resource.id,
      resourceId: patch.resource.id,
      name: patch.feature.name,
      type: 'action',
      enabled: true,
      status: 'GREEN',
      version: '1.0.0',
      sha256: patch.sha,
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
    });
    expect(el.description).toBeDefined();

    // Round-trip through the SAME schema the panel/backup uses: no strip.
    const roundTrip: any = appConfigSchema.parse(after.config);
    expect(findElement(roundTrip, patch.resource.id)).toBeDefined();

    // Real download serves the real file with the published hash.
    const dl = await download(patch.resource.id);
    expect(dl.status).toBe(200);
    expect(Buffer.isBuffer(dl.body)).toBe(true);
    expect(sha256Hex(dl.body)).toBe(patch.sha);
    expect(dl.body.includes(Buffer.from('scenario-a-content'))).toBe(true);

    await disposePatch(patch);
    const gone = await getPublishedViaHttp();
    expect(findElement(gone.config, patch.resource.id)).toBeUndefined();
  });

  // ---------- Etapa 9 — Cenário B: dinamismo ----------

  it('B. patch que nunca existiu aparece no catálogo sem rebuild (dinamismo real)', async () => {
    const patch = await createPatch(`M14-Dinamico-${Date.now()}`, 'scenario-b-content');

    const before = await getPublishedViaHttp();
    expect(findElement(before.config, patch.resource.id)).toBeUndefined();
    const countBefore = (before.config.tabs || []).flatMap((t: any) => t.elements || []).length;

    const pub = await publish(patch.feature.id);
    expect(pub.status).toBe(200);

    const after = await getPublishedViaHttp();
    const countAfter = (after.config.tabs || []).flatMap((t: any) => t.elements || []).length;
    expect(countAfter).toBe(countBefore + 1); // catalog is data, not code
    expect(findElement(after.config, patch.resource.id)).toBeDefined();

    // The catalog must never contain a "false patch": every executable
    // element carries a real resourceId (contract enforced server-side).
    for (const tab of after.config.tabs || []) {
      for (const e of tab.elements || []) {
        if (e.type === 'action') expect(typeof e.resourceId).toBe('string');
      }
    }

    // Removal takes it back out of the published catalog (Etapa 6).
    const rm = await removePatch(patch.feature.id);
    expect(rm.status).toBe(200);
    const afterRemoval = await getPublishedViaHttp();
    expect(findElement(afterRemoval.config, patch.resource.id)).toBeUndefined();

    await disposePatch(patch);
  });

  // ---------- Etapa 9 — Cenário C: rename ----------

  it('C. rename propaga para o catálogo publicado sem re-publicar (Etapa 6)', async () => {
    const patch = await createPatch('M14-Rename-Original', 'scenario-c-content');
    expect((await publish(patch.feature.id)).status).toBe(200);

    const v1 = (await getPublishedViaHttp()).version;
    const before: any = findElement((await getPublishedViaHttp()).config, patch.resource.id);
    expect(before.name).toBe('M14-Rename-Original');

    const renamed = await FeatureService.update(patch.feature.id, { name: 'M14-Rename-Novonome' });
    expect(renamed.id).toBe(patch.feature.id); // permanent id preserved

    const pubNow = await getPublishedViaHttp();
    const after: any = findElement(pubNow.config, patch.resource.id);
    expect(after).toBeDefined();
    expect(after.name).toBe('M14-Rename-Novonome'); // propagated
    expect(after.resourceId).toBe(patch.resource.id); // link untouched
    expect(pubNow.version).toBeGreaterThan(v1); // devices re-sync on real change

    // ID never changes through rename
    const detail = await request(app)
      .get(`/api/v1/admin/feature/${patch.feature.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.id).toBe(patch.feature.id);
    expect(detail.body.name).toBe('M14-Rename-Novonome');

    await disposePatch(patch);
  });

  // ---------- Etapa 9 — Cenário D: substituição ----------

  it('D. substituição: nova versão vira novo elemento publicado com histórico preservado', async () => {
    const patch = await createPatch('M14-Substituicao', 'scenario-d-v1');
    expect((await publish(patch.feature.id)).status).toBe(200);

    const v1 = makePackage('scenario-d-v2');
    const up = await addVersion(patch.resource.id, v1);
    expect(up.status).toBe(200);
    const newSha = up.body.sha256;
    expect(newSha).not.toBe(patch.sha);

    // History intact: both versions on disk.
    const versions = await db.resourceVersion.findMany({
      where: { resourceId: patch.resource.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(versions).toHaveLength(2);
    expect(versions[0].version).toBe('1.0.0');
    expect(versions[1].version).toBe('1.1.0');
    expect(fs.existsSync(StorageService.getFilePath(versions[0].storageKey))).toBe(true);
    expect(fs.existsSync(StorageService.getFilePath(versions[1].storageKey))).toBe(true);

    // Republish updates the catalog contract to the replacement.
    const pub2 = await publish(patch.feature.id);
    expect(pub2.status).toBe(200);
    expect(pub2.body.version).toBe('1.1.0');
    expect(pub2.body.sha256).toBe(newSha);

    const el: any = findElement((await getPublishedViaHttp()).config, patch.resource.id);
    expect(el.version).toBe('1.1.0');
    expect(el.sha256).toBe(newSha);

    // Download serves the REPLACEMENT bytes with the published hash.
    const dl = await download(patch.resource.id);
    expect(dl.status).toBe(200);
    expect(sha256Hex(dl.body)).toBe(newSha);
    expect(dl.body.includes(Buffer.from('scenario-d-v2'))).toBe(true);
    expect(dl.body.includes(Buffer.from('scenario-d-v1'))).toBe(false);

    await disposePatch(patch);
  });

  // ---------- Etapa 9 — Cenário E: desativação ----------

  it('E. desativação: some do catálogo público, vira Indisponível e download 404', async () => {
    const patch = await createPatch('M14-Desativacao', 'scenario-e-content');
    expect((await publish(patch.feature.id)).status).toBe(200);

    expect((await download(patch.resource.id)).status).toBe(200);

    await FeatureService.update(patch.feature.id, { enabled: false });

    // Public catalog hides it (Feature.getAll filters disabled), the iOS
    // element is mirrored as disabled, and execution is refused.
    const all = await FeatureService.getAll();
    expect(all.find((f: any) => f.id === patch.feature.id)).toBeUndefined();

    const cfg = await ConfigService.getConfig();
    const el: any = findElement(cfg.published, patch.resource.id);
    expect(el).toBeDefined();
    expect(el.enabled).toBe(false);

    const dl = await download(patch.resource.id);
    expect(dl.status).toBe(404);

    // Re-enabling restores execution (availability is reversible).
    await FeatureService.update(patch.feature.id, { enabled: true });
    expect((await download(patch.resource.id)).status).toBe(200);
    const cfg2 = await ConfigService.getConfig();
    expect(findElement(cfg2.published, patch.resource.id).enabled).toBe(true);

    await disposePatch(patch);
  });

  // ---------- Etapa 9 — Cenário F: falha de conexão ----------

  it('F. falha de conexão: recusa de conexão real + sync-status offline/error aceito', async () => {
    // 1. Real TCP refusal against a closed local port — the same class of
    //    failure the iOS client maps to "Falha de sincronização".
    const srv = net.createServer();
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const port = (srv.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => srv.close(() => resolve()));

    const code = await new Promise<string | null>((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.on('connect', () => { socket.destroy(); resolve(null); });
      socket.on('error', (e: any) => resolve(e?.code || 'UNKNOWN'));
    });
    expect(code).toBe('ECONNREFUSED');

    // 2. The contract the iOS client uses to REPORT connection loss is live
    //    and validates the payload (offline + error both accepted).
    for (const status of ['offline', 'error'] as const) {
      const payload = {
        deviceIdentifier: 'missao14-offline-device',
        platform: 'iOS',
        appVersion: '1.0',
        syncedVersion: 1,
        syncStatus: status,
      };
      expect(deviceSyncStatusSchema.safeParse(payload).success).toBe(true);
      const res = await request(app).post('/api/v1/device/sync-status').send(payload);
      expect(res.status).toBe(200);
    }

    // 3. Invalid sync payloads are rejected explicitly (never silently).
    const bad = await request(app)
      .post('/api/v1/device/sync-status')
      .send({ deviceIdentifier: 'x', syncedVersion: 'nope', syncStatus: 'weird' });
    expect(bad.status).toBeGreaterThanOrEqual(400);
  });

  // ---------- Etapa 9 — Cenário G: pacote inválido no upload ----------

  it('G. pacote inválido: upload sem magic bytes .3105 é recusado com erro explícito', async () => {
    const patch = await createPatch('M14-PacoteInvalido', 'placeholder');
    const bad = await addVersion(
      patch.resource.id,
      Buffer.from('NOT-A-3105-PACKAGE-AT-ALL'),
      'invalid.3105'
    );
    expect(bad.status).toBe(400);
    expect(String(bad.body.error)).toContain('magic bytes');

    // No version row was created by the rejected upload.
    const count = await db.resourceVersion.count({ where: { resourceId: patch.resource.id } });
    expect(count).toBe(1); // only the initial valid version

    await disposePatch(patch);
  });

  // ---------- Etapa 9 — Cenário H: pacote corrompido/ausente no download ----------

  it('H. armazenamento corrompido/ausente: download recusa com erro explícito (Etapa 8)', async () => {
    const patch = await createPatch('M14-Corrompido', 'scenario-h-content');
    expect((await publish(patch.feature.id)).status).toBe(200);

    const original = fs.readFileSync(patch.filePath);

    // 1. Missing file => explicit STORAGE_ERROR (never a fake success).
    fs.unlinkSync(patch.filePath);
    const missing = await download(patch.resource.id);
    expect(missing.status).toBe(500);
    expect(asJson(missing).code).toBe('STORAGE_ERROR');

    // 2. Corrupted bytes => explicit INTEGRITY_ERROR (hash mismatch).
    fs.writeFileSync(patch.filePath, Buffer.from('corrupted-bytes-not-the-package'));
    const corrupt = await download(patch.resource.id);
    expect(corrupt.status).toBe(500);
    expect(asJson(corrupt).code).toBe('INTEGRITY_ERROR');

    // 3. Publish is also blocked while the stored file is broken (Etapa 4).
    const pubBlocked = await publish(patch.feature.id);
    expect(pubBlocked.status).toBe(500);

    // 4. Restore the real file => everything works again.
    fs.writeFileSync(patch.filePath, original);
    expect((await download(patch.resource.id)).status).toBe(200);
    expect((await publish(patch.feature.id)).status).toBe(200);

    await disposePatch(patch);
  });

  // ---------- Etapa 4: publicação sem arquivo/versão ----------

  it('P1. publicação bloqueada quando o recurso não tem versão armazenada (409)', async () => {
    const patch = await createPatch('M14-SemVersao', 'scenario-p1-content');
    // Simulate a resource whose history is empty (upload interrupted).
    await db.resourceVersion.deleteMany({ where: { resourceId: patch.resource.id } });

    const pub = await publish(patch.feature.id);
    expect(pub.status).toBe(409);
    expect(String(pub.body.error)).toContain('no stored .3105 version');

    // Nothing was published for it.
    const cfg = await ConfigService.getConfig();
    expect(findElement(cfg.published, patch.resource.id)).toBeUndefined();

    await disposePatch(patch);
  });

  it('P2. publicação bloqueada quando o arquivo sumiu do storage (500) e liberada após re-upload', async () => {
    const patch = await createPatch('M14-ArquivoAusente', 'scenario-p2-content');
    fs.unlinkSync(patch.filePath);

    const blocked = await publish(patch.feature.id);
    expect(blocked.status).toBe(500);
    expect(String(blocked.body.error)).toContain('missing');

    // Restore the exact bytes (same storageKey) => publish succeeds.
    fs.writeFileSync(patch.filePath, patch.bytes);
    const ok = await publish(patch.feature.id);
    expect(ok.status).toBe(200);
    expect(ok.body.sha256).toBe(patch.sha);

    await disposePatch(patch);
  });

  it('P3. publicação bloqueada quando o SHA-256 do arquivo diverge (500)', async () => {
    const patch = await createPatch('M14-ShaDivergente', 'scenario-p3-content');
    const original = fs.readFileSync(patch.filePath);
    fs.writeFileSync(patch.filePath, Buffer.concat([original, Buffer.from('tampered')]));

    const blocked = await publish(patch.feature.id);
    expect(blocked.status).toBe(500);
    expect(String(blocked.body.error)).toContain('integrity');

    fs.writeFileSync(patch.filePath, original);
    expect((await publish(patch.feature.id)).status).toBe(200);

    await disposePatch(patch);
  });

  // ---------- Estados operacionais (Etapa 6) ----------

  it('S1. estados GREEN/YELLOW/RED com comportamento definido no download', async () => {
    const patch = await createPatch('M14-Estados', 'scenario-s1-content');
    expect((await publish(patch.feature.id)).status).toBe(200);

    // GREEN: disponível
    expect((await download(patch.resource.id)).status).toBe(200);

    // YELLOW: em manutenção — continua baixável (aviso é da interface)
    await FeatureService.update(patch.feature.id, { status: 'YELLOW' });
    expect((await download(patch.resource.id)).status).toBe(200);
    let el: any = findElement((await ConfigService.getConfig()).published, patch.resource.id);
    expect(el.status).toBe('YELLOW');

    // RED: em desenvolvimento — execução recusada com 409 explícito
    await FeatureService.update(patch.feature.id, { status: 'RED' });
    const blocked = await download(patch.resource.id);
    expect(blocked.status).toBe(409);
    expect(asJson(blocked).code).toBe('PATCH_IN_DEVELOPMENT');
    el = findElement((await ConfigService.getConfig()).published, patch.resource.id);
    expect(el.status).toBe('RED');

    // Volta para GREEN => volta a funcionar
    await FeatureService.update(patch.feature.id, { status: 'GREEN' });
    expect((await download(patch.resource.id)).status).toBe(200);

    await disposePatch(patch);
  });

  // ---------- Etapa 7: recursos duplicados ----------

  it('DUP. recurso duplicado: publicação escolhe o mais recente e NADA é apagado', async () => {
    const feature = await FeatureService.create({
      name: 'M14-Duplicado',
      description: 'Etapa 7 — recurso legado duplicado',
      categoryId: category.id,
      iconName: 'copy',
      enabled: true,
      status: 'GREEN',
    });
    createdFeatureIds.push(feature.id);

    const mkRes = async (payload: string, createdAt: Date) => {
      const bytes = makePackage(payload);
      const saved = await StorageService.saveFile(bytes);
      createdFilePaths.push(StorageService.getFilePath(saved.storageKey));
      const res = await ResourceService.create({
        featureId: feature.id,
        filename: `${payload}.3105`,
        mimeType: 'application/octet-stream',
        fileSize: bytes.length,
        sha256: saved.sha256,
        targetBundleId: 'com.apple.mobile.MobileHouseArrest',
        targetRelativePath: 'Documents',
        targetFilename: `${payload}.plist`,
        storageKey: saved.storageKey,
      });
      createdResourceIds.push(res.id);
      // Deterministic timestamps so "newest" is unambiguous.
      await db.resourceVersion.updateMany({ where: { resourceId: res.id }, data: { createdAt } });
      return res;
    };

    const older = await mkRes('legacy-old', new Date(Date.now() - 60_000));
    const newer = await mkRes('legacy-new', new Date());

    const pub = await publish(feature.id);
    expect(pub.status).toBe(200);
    expect(pub.body.resourceId).toBe(newer.id); // newest wins, deterministically

    // Consolidation strategy: IDENTIFY and document — never auto-delete.
    const rows = await db.resource.findMany({ where: { featureId: feature.id } });
    expect(rows).toHaveLength(2); // both preserved with their history
    const versions = await db.resourceVersion.count({
      where: { resourceId: { in: [older.id, newer.id] } },
    });
    expect(versions).toBe(2);

    // Only the chosen resource is linked in the published catalog.
    const cfg = await ConfigService.getConfig();
    expect(findElement(cfg.published, newer.id)).toBeDefined();
    expect(findElement(cfg.published, older.id)).toBeUndefined();

    await disposePatch({ feature, resource: newer, skipFeatureDelete: true });
    await disposePatch({ feature, resource: older });
    await db.feature.deleteMany({ where: { id: feature.id } });
  });
});
