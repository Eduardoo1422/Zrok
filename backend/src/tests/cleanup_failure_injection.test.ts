import { db } from '../db';
import { FeatureService, ResourceService, StorageService, CategoryService } from '../services/data.service';

/**
 * Missão 28 — INJEÇÃO DE FALHA proposital (validação do cleanup).
 *
 * Prova que, quando uma etapa intermediária do fluxo FALHA, o `afterAll`
 * ainda executa a limpeza completa (resourceVersion -> resource -> feature ->
 * category -> storage) e reporta qualquer problema — ao contrário do código
 * antigo, que engolia tudo com `try {} catch {}`.
 *
 * Este teste É ESPERADO FALHAR quando executado (o `it` lança erro de
 * propósito); o que se valida é que, APÓS a falha, o banco de teste está
 * sem resíduos. Por isso só roda com a flag:
 *
 *   M28_INJECT_FAILURE=1 npx jest src/tests/cleanup_failure_injection.test.ts
 *
 * Sem a flag, a suíte inteira é ignorada (não afeta `npm test`).
 */
const injectFailure = process.env.M28_INJECT_FAILURE === '1';

(injectFailure ? describe : describe.skip)(
  'Cleanup sob falha proposital (Missão 28)',
  () => {
    const tracked = {
      categoryIds: [] as string[],
      featureIds: [] as string[],
      resourceIds: [] as string[],
      storageKeys: [] as string[],
    };

    beforeAll(async () => {
      const cat = await CategoryService.create({
        name: 'Failure Injection Category',
        slug: 'failure-injection-' + Date.now(),
        enabled: true,
      });
      tracked.categoryIds.push(cat.id);

      const feat = await FeatureService.create({
        name: 'Failure Injection Feature',
        description: 'cleanup_failure_injection.test.ts',
        categoryId: cat.id,
        iconName: 'scope',
        enabled: true,
        status: 'GREEN',
      });
      tracked.featureIds.push(feat.id);

      const bytes = Buffer.concat([Buffer.from('3105PATCH\0'), Buffer.from('failure-injection')]);
      const { storageKey, sha256 } = await StorageService.saveFile(bytes);
      tracked.storageKeys.push(storageKey);

      const res = await ResourceService.create({
        featureId: feat.id,
        filename: 'failure-injection.3105',
        mimeType: 'application/octet-stream',
        fileSize: bytes.length,
        sha256,
        targetBundleId: 'com.apple.mobile.MobileHouseArrest',
        targetRelativePath: 'Documents/fail.plist',
        targetFilename: 'fail.plist',
        storageKey,
      });
      tracked.resourceIds.push(res.id);
    });

    it('fase intermediária FALHA de propósito (simulação)', async () => {
      // Dados já foram criados no beforeAll — agora a execução "quebra".
      throw new Error('M28_FAILURE_INJECTION: falha proposital na fase intermediária');
    });

    afterAll(async () => {
      // Mesma lógica do live_integration_flow: ordem de dependência, IDs
      // desta execução apenas, falhas REPORTADAS (nunca silenciadas).
      const failures: string[] = [];

      for (const resourceId of tracked.resourceIds) {
        try {
          await db.resourceVersion.deleteMany({ where: { resourceId } });
          await db.resource.deleteMany({ where: { id: resourceId } });
        } catch (e: any) {
          failures.push(`resource(${resourceId}): ${e?.message}`);
        }
      }
      for (const featureId of tracked.featureIds) {
        try {
          await db.feature.deleteMany({ where: { id: featureId } });
        } catch (e: any) {
          failures.push(`feature(${featureId}): ${e?.message}`);
        }
      }
      for (const categoryId of tracked.categoryIds) {
        try {
          await db.category.deleteMany({ where: { id: categoryId } });
        } catch (e: any) {
          failures.push(`category(${categoryId}): ${e?.message}`);
        }
      }
      for (const key of tracked.storageKeys) {
        try {
          await StorageService.deleteFile(key);
        } catch {
          /* idempotente */
        }
      }

      if (failures.length > 0) {
        throw new Error(`cleanup incompleto: ${failures.join(' | ')}`);
      }
      // Prova final: nada desta execução sobrou.
      const leftoverCats = await db.category.count({
        where: { id: { in: tracked.categoryIds } },
      });
      const leftoverFeats = await db.feature.count({
        where: { id: { in: tracked.featureIds } },
      });
      const leftoverRes = await db.resource.count({
        where: { id: { in: tracked.resourceIds } },
      });
      if (leftoverCats || leftoverFeats || leftoverRes) {
        throw new Error(
          `resíduos após falha: cats=${leftoverCats} feats=${leftoverFeats} res=${leftoverRes}`
        );
      }
    });
  }
);
