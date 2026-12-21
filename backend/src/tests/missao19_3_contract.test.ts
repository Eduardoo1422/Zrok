/**
 * Missão 19.3 — CONTRATO DE ERROS DE LICENÇA: validação de entrada ANTES do
 * Prisma + nunca vazar detalhes internos do backend na interface.
 *
 * Contexto do bug (produção, zrok-api.onrender.com): o backend legado rodava
 *   validateLicense(keyIdentifier, rawSecret, deviceIdentifier)
 * com o corpo NOVO { key, deviceIdentifier } enviado pelo iOS, resultando em
 *   findUnique({ where: { keyIdentifier: undefined } })
 * e devolvendo o stack trace completo do Prisma como `error` (HTTP 401), que o
 * app antigo ecoava na interface.
 *
 * Este arquivo fixa as três garantias da correção:
 *   1. LicenseService.validateLicense valida key/deviceIdentifier (tipo e
//      não-vazio) antes de QUALQUER consulta Prisma → INVALID_REQUEST tipado.
 *   2. Falhas inesperadas em validate/register-username/download respondem
 *      500 { error: 'Internal error', code: 'INTERNAL_ERROR' } — sem stack,
 *      sem consultas Prisma, sem caminhos internos.
 *   3. Mensagens de negócio do registro de username continuam legíveis (400).
 */
const request = require('supertest');
const { app } = require('../app');
import { LicenseService } from '../services/license.service';
import { LicenseError } from '../utils/licenseErrors';
import { db } from '../db';

beforeEach(async () => {
  await db.usernameToken.deleteMany();
  await db.device.deleteMany();
  await db.licenseKey.deleteMany();
  await db.auditLog.deleteMany();
});

describe('1. Guarda de entrada em validateLicense — antes do Prisma (Missão 19.3)', () => {
  test('key undefined rejeita INVALID_REQUEST sem tocar o findUnique', async () => {
    const err = await LicenseService.validateLicense(undefined as any, 'device-1')
      .catch((e: any) => e);
    expect(err).toBeInstanceOf(LicenseError);
    expect(err.code).toBe('INVALID_REQUEST');
    expect(LicenseError.httpStatus(err.code)).toBe(400);
    // A mensagem é estável e não contém detalhe interno de consulta.
    expect(err.message).not.toMatch(/findUnique|prismaTx|where/);
  });

  test('deviceIdentifier vazio (string em branco) → INVALID_REQUEST', async () => {
    const err = await LicenseService.validateLicense('ZROK-AAAA-BBBBB', '   ')
      .catch((e: any) => e);
    expect(err).toBeInstanceOf(LicenseError);
    expect(err.code).toBe('INVALID_REQUEST');
  });

  test('key numérica (tipo errado) → INVALID_REQUEST', async () => {
    const err = await LicenseService.validateLicense(12345 as any, 'device-1')
      .catch((e: any) => e);
    expect(err).toBeInstanceOf(LicenseError);
    expect(err.code).toBe('INVALID_REQUEST');
  });

  test('key inexistente continua LICENSE_INVALID (guarda não altera o contrato)', async () => {
    const err = await LicenseService.validateLicense('ZROK-AAAA-BBBBB', 'device-x')
      .catch((e: any) => e);
    expect(err).toBeInstanceOf(LicenseError);
    expect(err.code).toBe('LICENSE_INVALID');
  });

  test('compatibilidade: key com espaços nas bordas é normalizada (trim) e valida', async () => {
    const { key } = await LicenseService.createLicense(30, 1, 'trim-compat');
    const result = await LicenseService.validateLicense(`  ${key}  `, 'device-trim-1');
    expect(result.status).toBe('ACTIVE');
  });
});

describe('2. Corpo HTTP com tipos errados → 400 tipado, sem detalhe interno', () => {
  test('key numérica no corpo → 400 INVALID_REQUEST', async () => {
    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key: 12345, deviceIdentifier: 'device-1' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_REQUEST');
    expect(JSON.stringify(res.body)).not.toMatch(/findUnique|prismaTx|at \/app/);
  });

  test('corpo nulo → 400 INVALID_REQUEST (nunca 500, nunca Prisma)', async () => {
    const res = await request(app)
      .post('/api/v1/license/validate')
      .set('Content-Type', 'application/json')
      .send('');
    expect([400, 429]).toContain(res.status); // 429 só se estourar o rate limit
    if (res.status === 400) {
      expect(res.body.code).toBe('INVALID_REQUEST');
    }
  });
});

describe('3. Falhas inesperadas nunca vazam detalhes internos (500 tipado)', () => {
  test('erro Prisma-like no validate → 500 INTERNAL_ERROR sem stack trace', async () => {
    const spy = jest.spyOn(LicenseService, 'validateLicense').mockRejectedValueOnce(
      new Error('Invalid `prismaTx.licenseKey.findUnique()` invocation in /app/dist/services/license.service.js:36:55')
    );
    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key: 'ZROK-AAAA-BBBBB', deviceIdentifier: 'device-1' });
    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body.code).toBe('INTERNAL_ERROR');
    expect(res.body.error).toBe('Internal error');
    expect(JSON.stringify(res.body)).not.toMatch(/prismaTx|findUnique|\/app\/dist/);
  });

  test('register-username: erro inesperado (Prisma) → 500 INTERNAL_ERROR, mensagem não vaza', async () => {
    const spy = jest.spyOn(LicenseService, 'registerUsername').mockRejectedValueOnce(
      new Error('Unique constraint failed on the fields: (`LicenseKey_username_key`)')
    );
    const res = await request(app)
      .post('/api/v1/license/register-username')
      .send({ licenseId: 'some-id', username: 'operador1', deviceIdentifier: 'dev-1', usernameToken: 'tok' });
    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body.code).toBe('INTERNAL_ERROR');
    expect(res.body.error).toBe('Internal error');
    expect(JSON.stringify(res.body)).not.toMatch(/Unique constraint|LicenseKey_username/);
  });

  test('register-username: mensagem de negócio continua 400 legível (whitelist)', async () => {
    const spy = jest.spyOn(LicenseService, 'registerUsername')
      .mockRejectedValueOnce(new Error('License is not active'));
    const res = await request(app)
      .post('/api/v1/license/register-username')
      .send({ licenseId: 'some-id', username: 'operador1', deviceIdentifier: 'dev-1', usernameToken: 'tok' });
    spy.mockRestore();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('License is not active');
  });

  test('download: erro inesperado → 500 INTERNAL_ERROR (o antigo 401 com e.message era vazamento)', async () => {
    const spy = jest.spyOn(LicenseService, 'validateLicense').mockRejectedValueOnce(
      new Error('connect ECONNREFUSED 127.0.0.1:5432')
    );
    const res = await request(app)
      .post('/api/v1/client/resource/00000000-0000-0000-0000-000000000000/download')
      .send({ key: 'ZROK-AAAA-BBBBB', deviceIdentifier: 'device-1' });
    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body.code).toBe('INTERNAL_ERROR');
    expect(res.body.error).toBe('Internal error');
    expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
  });
});

describe('4. Fluxo feliz preservado (a guarda não quebra a ativação)', () => {
  test('criar → validar HTTP → dados de ativação completos', async () => {
    const { key } = await LicenseService.createLicense(30, 1, 'missao-19-3');

    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'device-ios-19-3' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVE');
    expect(res.body.licenseId).toBeTruthy();
    expect(res.body.expiresAt).not.toBeNull();
  });
});
