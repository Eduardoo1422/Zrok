import { db } from '../db';
import { FeatureService, ResourceService, StorageService, CategoryService } from '../services/data.service';
import crypto from 'crypto';

/**
 * Missão 28 — fluxo de integração ao vivo (backend -> DB -> API -> dados do app).
 *
 * Antes desta missão o `afterAll` só tentava apagar feature e categoria, SEM
 * apagar resource/resourceVersion, SEM apagar o arquivo de storage e com
 * `try {} catch {}` silencioso. Como `feature.delete` falha por FK (resource
 * aponta para feature), a limpeza inteira era engolida — foi isso que criou
 * os 104+ resíduos "Integration Test Category"/"Test Aimbot Pro"/
 * `test-patch.3105` da Missão 27.
 *
 * Agora:
 *  - TODO ID criado pela execução é registrado (category, feature, resource,
 *    version, storageKey);
 *  - a limpeza roda em ordem de dependência (ResourceVersion -> Resource ->
 *    Feature -> Category -> arquivo de storage) e roda MESMO quando uma etapa
 *    intermediária falha;
 *  - só remove os IDs desta execução (nunca exclusões globais por nome);
 *  - falhas de limpeza são reportadas claramente (afterAll lança erro).
 */
describe('ZROK Live Integration Flow (Backend -> DB -> API -> App Data)', () => {
  let testCategory: any;
  let testFeature: any;
  let testResource: any;
  let testStorageKey: string | null = null;
  const magic = Buffer.from('3105PATCH\0');

  /** IDs da execução atual — usados exclusivamente na limpeza. */
  const tracked = {
    categoryIds: [] as string[],
    featureIds: [] as string[],
    resourceIds: [] as string[],
    storageKeys: [] as string[],
  };

  beforeAll(async () => {
    // Ensure test category exists
    testCategory = await CategoryService.create({
      name: 'Integration Test Category',
      slug: 'integration-test-' + Date.now(),
      enabled: true
    });
    tracked.categoryIds.push(testCategory.id);
  });

  afterAll(async () => {
    // Limpeza confiável (Missão 28): ordem de dependência, IDs desta
    // execução apenas, erros reportados — nunca silenciados.
    const failures: string[] = [];

    // 1. ResourceVersion -> Resource (resourceVersion tem FK para resource)
    for (const resourceId of tracked.resourceIds) {
      try {
        await db.resourceVersion.deleteMany({ where: { resourceId } });
      } catch (e: any) {
        failures.push(`resourceVersion(resource=${resourceId}): ${e?.message}`);
      }
      try {
        await db.resource.deleteMany({ where: { id: resourceId } });
      } catch (e: any) {
        failures.push(`resource(id=${resourceId}): ${e?.message}`);
      }
    }

    // 2. Feature (FK de Resource já removida acima)
    for (const featureId of tracked.featureIds) {
      try {
        await db.feature.deleteMany({ where: { id: featureId } });
      } catch (e: any) {
        failures.push(`feature(id=${featureId}): ${e?.message}`);
      }
    }

    // 3. Category (FK de Feature já removida acima)
    for (const categoryId of tracked.categoryIds) {
      try {
        await db.category.deleteMany({ where: { id: categoryId } });
      } catch (e: any) {
        failures.push(`category(id=${categoryId}): ${e?.message}`);
      }
    }

    // 4. Arquivos de storage criados por ESTA execução (best-effort: o
    //    driver pode já ter removido; remover é idempotente).
    for (const key of tracked.storageKeys) {
      try {
        await StorageService.deleteFile(key);
      } catch {
        // arquivo já ausente = ok (remove é idempotente no driver local)
      }
    }

    if (failures.length > 0) {
      // Nunca silenciar: a Missão 27 nasceu de limpeza engolida por `catch {}`.
      throw new Error(
        `live_integration_flow: limpeza incompleta (${failures.length} falha(s)): ${failures.join(' | ')}`
      );
    }
  });

  it('1 & 2. Create patch (feature) & upload .3105 resource via backend service layer', async () => {
    // Create feature with status GREEN
    testFeature = await FeatureService.create({
      name: 'Test Aimbot Pro',
      description: 'Live integration test patch',
      categoryId: testCategory.id,
      iconName: 'scope',
      enabled: true,
      status: 'GREEN'
    });
    tracked.featureIds.push(testFeature.id);

    expect(testFeature).toBeDefined();
    expect(testFeature.id).toBeDefined();
    expect(testFeature.status).toBe('GREEN');

    // Create real .3105 buffer with magic bytes
    const patchBytes = Buffer.concat([magic, Buffer.from(JSON.stringify({ test: true }))]);
    const { storageKey, sha256 } = await StorageService.saveFile(patchBytes);
    testStorageKey = storageKey;
    tracked.storageKeys.push(storageKey);

    // Save resource
    testResource = await ResourceService.create({
      featureId: testFeature.id,
      filename: 'test-patch.3105',
      mimeType: 'application/octet-stream',
      fileSize: patchBytes.length,
      sha256,
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
      targetRelativePath: 'Documents/test.plist',
      targetFilename: 'test.plist',
      storageKey
    });
    tracked.resourceIds.push(testResource.id);

    expect(testResource).toBeDefined();
    expect(testResource.id).toBeDefined();
    expect(testResource.sha256).toBe(sha256);
  });

  it('3 & 4. Confirm persistence in PostgreSQL & published config / bootstrap availability', async () => {
    // Query database directly to confirm persistence
    const dbFeature = await db.feature.findUnique({
      where: { id: testFeature.id },
      include: { category: true, resources: { include: { versions: true } } }
    });

    expect(dbFeature).not.toBeNull();
    expect(dbFeature?.name).toBe('Test Aimbot Pro');
    expect(dbFeature?.status).toBe('GREEN');
    expect(dbFeature?.resources.length).toBe(1);

    // Bootstrap data availability: a feature criada aqui tem recurso com
    // arquivo válido no storage, então ela DEVE aparecer no catálogo público
    // durante a execução (a limpeza no afterAll a remove em seguida).
    const allFeatures = await FeatureService.getAll();
    const found = allFeatures.find(f => f.id === testFeature.id);
    expect(found).toBeDefined();
    expect(found?.status).toBe('GREEN');
  });

  it('8. Change patch status to YELLOW and RED, confirming updates', async () => {
    // Update to YELLOW
    const updatedYellow = await db.feature.update({
      where: { id: testFeature.id },
      data: { status: 'YELLOW' }
    });
    expect(updatedYellow.status).toBe('YELLOW');

    // Update to RED
    const updatedRed = await db.feature.update({
      where: { id: testFeature.id },
      data: { status: 'RED' }
    });
    expect(updatedRed.status).toBe('RED');

    // Revert to GREEN for download test
    await db.feature.update({
      where: { id: testFeature.id },
      data: { status: 'GREEN' }
    });
  });

  it('10. Verify resource download file retrieval and SHA-256 match', async () => {
    const resourceWithVersion = await ResourceService.getResourceWithLatestVersion(testResource.id);
    expect(resourceWithVersion).not.toBeNull();
    const version = resourceWithVersion?.versions?.[0];
    expect(version).toBeDefined();

    // Missão 28: leitura via driver ativo (StorageService.getFileBuffer),
    // sem depender de caminho físico (compatível com driver remoto).
    const fileBuffer = await StorageService.getFileBuffer(version!.storageKey);
    expect(fileBuffer.length).toBeGreaterThan(0);

    const computedHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    expect(computedHash).toBe(testResource.sha256);
  });
});
