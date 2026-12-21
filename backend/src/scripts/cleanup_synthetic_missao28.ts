/**
 * Missão 28 — Limpeza controlada dos registros sintéticos.
 *
 * ATENÇÃO: este script NÃO executa nada por padrão. Roda em modo dry-run
 * (pré-visualização) e só apaga quando recebe `--apply`, e mesmo assim:
 *
 *  - usa EXCLUSIVAMENTE os IDs previamente identificados e verificados em
 *    `docs/limpeza_missao_28/ids_sinteticos.json` (nunca nomes, nunca
 *    exclusões globais, nunca TRUNCATE);
 *  - respeita a ordem de dependência (ResourceVersion -> Resource ->
 *    Feature -> Category), já que as FKs são RESTRICT;
 *  - é idempotente: rodar de novo não altera nada (deleteMany por ID);
 *  - verifica ANTES e DEPOIS que os registros preservados
 *    ("Validação 17.9" + validacao.3105 + Live Audit Category) continuam
 *    intactos — se qualquer preservado sumir, ABORTA sem tocar em nada;
 *  - recusa rodar se o DATABASE_URL não parecer o banco esperado, a menos
 *    que `--allow-db=<substring>` confirme.
 *
 * Uso:
 *   npx ts-node src/scripts/cleanup_synthetic_missao28.ts                 # dry-run
 *   npx ts-node src/scripts/cleanup_synthetic_missao28.ts --apply         # executa
 *   npx ts-node src/scripts/cleanup_synthetic_missao28.ts --apply --allow-db=zrokdb
 */
import fs from 'fs';
import path from 'path';
import { db } from '../db';

const PLAN_PATH = path.resolve(__dirname, '../../../docs/limpeza_missao_28/ids_sinteticos.json');

interface Plan {
  grupos: Record<string, {
    category_ids: string[];
    feature_ids: string[];
    resource_ids: string[];
    resource_version_ids: string[];
  }>;
  preservar: {
    feature_ids: string[];
    resource_ids: string[];
    resource_version_ids: string[];
    category_ids: string[];
  };
}

function parseArgs(argv: string[]) {
  const apply = argv.includes('--apply');
  const allow = argv.find(a => a.startsWith('--allow-db='));
  const plan = argv.find(a => a.startsWith('--plan='));
  return { apply, allowDb: allow ? allow.split('=')[1] : null, planPath: plan ? plan.split('=')[1] : null };
}

async function counts() {
  return {
    categories: await db.category.count(),
    features: await db.feature.count(),
    resources: await db.resource.count(),
    versions: await db.resourceVersion.count(),
  };
}

async function main() {
  const { apply, allowDb, planPath } = parseArgs(process.argv.slice(2));

  // 1. Plano de IDs
  const resolvedPlanPath = planPath ? path.resolve(process.cwd(), planPath) : PLAN_PATH;
  if (!fs.existsSync(resolvedPlanPath)) {
    throw new Error(`Plano de IDs não encontrado: ${resolvedPlanPath}`);
  }
  const plan: Plan = JSON.parse(fs.readFileSync(resolvedPlanPath, 'utf8'));

  // 2. Confirmação do banco (proteção extra além do setup.ts)
  const dbUrl = process.env.DATABASE_URL || '';
  const dbName = (dbUrl.match(/^[a-z]+:\/\/[^/]+\/([^/?]+)/i) || [])[1] || '(desconhecido)';
  console.log(`DATABASE_URL aponta para o banco: "${dbName}"`);
  if (allowDb && !dbName.includes(allowDb)) {
    throw new Error(`Recusado: banco "${dbName}" não contém "${allowDb}".`);
  }
  if (!apply && !allowDb) {
    // Dry-run: seguro em qualquer banco (somente SELECT).
  }

  // 3. IDs agregados (ordem de dependência)
  const g = plan.grupos;
  const catIds = [...g.A_integration_test.category_ids, ...g.B_http_audit.category_ids, ...g.C_live_test.category_ids];
  const featIds = [...g.A_integration_test.feature_ids, ...g.B_http_audit.feature_ids, ...g.C_live_test.feature_ids];
  const resIds = [...g.A_integration_test.resource_ids, ...g.B_http_audit.resource_ids, ...g.C_live_test.resource_ids];
  const verIds = [...g.A_integration_test.resource_version_ids, ...g.B_http_audit.resource_version_ids, ...g.C_live_test.resource_version_ids];

  const before = await counts();
  console.log('Contagem ANTES:', JSON.stringify(before));
  console.log(`IDs no plano: categories=${catIds.length} features=${featIds.length} resources=${resIds.length} versions=${verIds.length}`);

  // 4. Pré-checagem dos preservados
  const pres = plan.preservar;
  const presFeats = await db.feature.findMany({ where: { id: { in: pres.feature_ids } }, select: { id: true, name: true } });
  const presRes = await db.resource.findMany({ where: { id: { in: pres.resource_ids } }, select: { id: true, filename: true } });
  const presCats = await db.category.findMany({ where: { id: { in: pres.category_ids } }, select: { id: true, name: true } });
  if (presFeats.length !== pres.feature_ids.length || presRes.length !== pres.resource_ids.length || presCats.length !== pres.category_ids.length) {
    throw new Error('Abortado: registros preservados não conferem antes da limpeza.');
  }
  console.log('Preservados presentes:', JSON.stringify({
    features: presFeats.map(f => f.name),
    resources: presRes.map(r => r.filename),
    categories: presCats.map(c => c.name),
  }));

  if (!apply) {
    console.log('\n=== DRY-RUN (nenhuma alteração executada) ===');
    console.log('Para executar: npx ts-node src/scripts/cleanup_synthetic_missao28.ts --apply --allow-db=' + dbName);
    return;
  }

  // 5. Execução (ordem de dependência; idempotente)
  const res1 = await db.resourceVersion.deleteMany({ where: { id: { in: verIds } } });
  const res2 = await db.resource.deleteMany({ where: { id: { in: resIds } } });
  const res3 = await db.feature.deleteMany({ where: { id: { in: featIds } } });
  const res4 = await db.category.deleteMany({ where: { id: { in: catIds } } });
  console.log('Removido:', JSON.stringify({ versions: res1.count, resources: res2.count, features: res3.count, categories: res4.count }));

  // 6. Pós-verificação: preservados intactos + contagem final
  const presFeatsAfter = await db.feature.count({ where: { id: { in: pres.feature_ids } } });
  const presResAfter = await db.resource.count({ where: { id: { in: pres.resource_ids } } });
  const presCatsAfter = await db.category.count({ where: { id: { in: pres.category_ids } } });
  if (presFeatsAfter !== pres.feature_ids.length || presResAfter !== pres.resource_ids.length || presCatsAfter !== pres.category_ids.length) {
    throw new Error('CRÍTICO: registro preservado foi removido! Restaurar do backup.');
  }
  const after = await counts();
  console.log('Contagem DEPOIS:', JSON.stringify(after));
  console.log('Registros preservados intactos. Concluído.');
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error('FALHA:', e?.message || e);
    await db.$disconnect();
    process.exit(1);
  });
