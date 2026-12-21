// Test setup - ensures environment variables exist for tests.
// Runs in `setupFiles`, i.e. before the test framework and before any test
// module is imported. This matters because `src/config/index.ts` parses the
// environment ONCE at import time, so these variables must be set first.
//
// Missão 28 — ISOLAMENTO DO BANCO DE TESTES:
// A suíte roda contra um banco DEDICADO (`zrok_test`), nunca contra o banco
// de produção (`zrokdb`). Antes desta missão o setup apontava para `zrokdb`,
// e foi isso que permitiu que testes de integração deixassem resíduos nos
// dados reais (Missão 27). `TEST_DATABASE_URL` permite apontar para outro
// banco de teste (ex.: container efêmero), mas a proteção abaixo recusa
// qualquer URL cujo nome de banco NÃO esteja identificado como teste.
const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://user:password@localhost:5432/zrok_test?schema=public';

function databaseNameOf(url: string): string {
  // Extrai o nome do banco de uma URL postgres sem depender de driver:
  // postgresql://user:pass@host:port/NAME?schema=public
  const m = url.match(/^[a-z]+:\/\/[^/]+\/([^/?]+)/i);
  return m ? m[1] : '';
}

const testDbName = databaseNameOf(TEST_DB_URL);
if (!testDbName || !/test/i.test(testDbName)) {
  // Falha explícita e barulhenta: uma suíte que grava em banco sem tag
  // "test" é exatamente o cenário que causou os resíduos da Missão 27.
  throw new Error(
    `[setup] Recusado: DATABASE_URL de teste aponta para "${testDbName || '(desconhecido)'}". ` +
    `Defina TEST_DATABASE_URL com um banco identificado como teste (ex.: zrok_test).`
  );
}
process.env.DATABASE_URL = TEST_DB_URL;
process.env.JWT_SECRET = 'test-jwt-secret-key-with-at-least-32-chars';
process.env.ZROK_HMAC_SECRET = 'test-hmac-secret-key-with-at-least-32-chars';
process.env.STORAGE_PATH = '/tmp/opencode/zrok-test-storage';
process.env.MAX_UPLOAD_SIZE = '10485760'; // 10MB
process.env.API_PORT = '3000';
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_ADMIN_IDS = '';

// The real Prisma client is mocked per-test-file via `jest.mock`, so tests
// never connect to the database configured above. The dummy DATABASE_URL
// exists only to satisfy the Zod schema validation in `config/index.ts`.

const fs = require('fs');
const path = require('path');

// Ensure a clean, single storage directory for all tests. Every part of the
// suite reads this path from `config.storagePath`, so there must be no second,
// conflicting value overriding `process.env.STORAGE_PATH` after the config is
// parsed.
const storagePath = process.env.STORAGE_PATH!;
try {
  if (fs.existsSync(storagePath)) {
    const entries = fs.readdirSync(storagePath);
    for (const entry of entries) {
      const full = path.join(storagePath, entry);
      if (fs.statSync(full).isFile()) fs.unlinkSync(full);
    }
  }
  fs.mkdirSync(storagePath, { recursive: true });
} catch (e) {
  // Surface as a clear error so misconfigured tests fail loudly.
  throw new Error(`Failed to initialize test storage path ${storagePath}: ${(e as Error).message}`);
}
