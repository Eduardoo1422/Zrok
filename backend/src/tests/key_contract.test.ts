/**
 * Missão 17/Prioritária — CONTRATO DE KEYS: backend ↔ bot Telegram ↔ iOS.
 *
 * Contexto do bug: o IPA de `afdbb71` enviava {keyIdentifier, rawSecret} (dois
 * campos, split por espaço/colon) enquanto o backend só aceita {key}. O usuário
 * via "Formato inválido. Insira ID e Secret (ex: ZROK-XXX ZROK-YYY)."
 *
 * Este arquivo fixa o contrato único documentado abaixo:
 *   - geração : ZROK-<4 chars>-<5 chars>  (alfabeto sem 0/1/I/O)
 *   - entrega : { key, rawSecret(=key), keyIdentifier(=HMAC), maskedKey }
 *   - uso     : POST /license/validate com { key, deviceIdentifier }
 */
const request = require('supertest');
const { app } = require('../app');
import { LicenseService } from '../services/license.service';
import { db } from '../db';

const KEY_PATTERN = /^ZROK-[A-Z2-9]{4}-[A-Z2-9]{5}$/;

beforeEach(async () => {
  await db.usernameToken.deleteMany();
  await db.device.deleteMany();
  await db.licenseKey.deleteMany();
  await db.auditLog.deleteMany();
});

describe('Formato da key gerada (gerador único do backend)', () => {
  test('createLicense devolve key no padrão ZROK-XXXX-YYYYY', async () => {
    const { key } = await LicenseService.createLicense(30, 1, 'contrato');
    expect(key).toMatch(KEY_PATTERN);
  });

  test('alfabeto sem 0/1/I/O (evita ambiguidade visual)', async () => {
    for (let i = 0; i < 5; i += 1) {
      const { key } = await LicenseService.createLicense(30, 1);
      expect(key.split('-')[1]).not.toMatch(/[01IO]/);
      expect(key.split('-')[2]).not.toMatch(/[01IO]/);
    }
  });

  test('rawSecret é EXATAMENTE a key entregue (bot mostra o que se digita)', async () => {
    const created = await LicenseService.createLicense(30, 1);
    expect(created.rawSecret).toBe(created.key);
    expect(created.rawSecret).toMatch(KEY_PATTERN);
  });

  test('keyIdentifier é o HMAC (nunca é a key digitável)', async () => {
    const { key, keyIdentifier } = await LicenseService.createLicense(30, 1);
    expect(keyIdentifier).not.toBe(key);
    expect(keyIdentifier).toMatch(/^[a-f0-9]{64}$/);
  });

  test('maskedKey preserva só o primeiro bloco', async () => {
    const { key, maskedKey } = await LicenseService.createLicense(30, 1);
    expect(maskedKey).toBe(`ZROK-${key.split('-')[1]}-*****`);
    expect(maskedKey).not.toContain(key.split('-')[2]);
  });

  test('duas keys nunca colidem', async () => {
    const a = await LicenseService.createLicense(30, 1);
    const b = await LicenseService.createLicense(30, 1);
    expect(a.key).not.toBe(b.key);
  });
});

describe('Validação e ativação (o que o iOS faz)', () => {
  test('key criada ativa com status ACTIVE e dados de registro de username', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const result = await LicenseService.validateLicense(key, 'device-ios-1');

    expect(result.status).toBe('ACTIVE');
    expect(result.licenseId).toBeTruthy();
    expect(result.needsUsername).toBe(true);
    expect(result.usernameToken).toBeTruthy();
    expect(result.expiresAt).not.toBeNull();
  });

  test('revalidação do mesmo device é idempotente', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'device-ios-1');
    const again = await LicenseService.validateLicense(key, 'device-ios-1');
    expect(again.status).toBe('ACTIVE');
  });

  test('key inexistente é rejeitada', async () => {
    await expect(LicenseService.validateLicense('ZROK-AAAA-BBBBB', 'device-x')).rejects.toThrow();
  });
});

describe('Contrato HTTP (o payload que o iOS envia)', () => {
  test('ACEITA o payload atual do working tree: { key, deviceIdentifier }', async () => {
    const { key } = await LicenseService.createLicense(30, 1);

    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'device-ios-1' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVE');
    expect(res.body.licenseId).toBeTruthy();
  });

  test('REJEITA o payload antigo do IPA afdbb71: { keyIdentifier, rawSecret }', async () => {
    const { key, keyIdentifier, rawSecret } = await LicenseService.createLicense(30, 1);

    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ keyIdentifier, rawSecret, deviceIdentifier: 'device-ios-1' });

    // Sem o campo `key` o backend responde INVALID_REQUEST — exatamente o
    // cenário que gerava "Formato inválido. Insira ID e Secret..." no app.
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_REQUEST');
    expect(key).toMatch(KEY_PATTERN); // sanity: a key em si era válida
  });

  test('REJEITA key errada com código tipado LICENSE_INVALID', async () => {
    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key: 'ZROK-XXXX-YYYYY', deviceIdentifier: 'device-ios-1' });

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.code).toBe('LICENSE_INVALID');
  });

  test('sem deviceIdentifier o backend responde INVALID_REQUEST', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_REQUEST');
  });

  test('fluxo completo: criar → validar HTTP → registrar username', async () => {
    const { key } = await LicenseService.createLicense(7, 1, 'e2e');

    const validated = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'device-e2e' });
    expect(validated.status).toBe(200);

    const registered = await request(app)
      .post('/api/v1/license/register-username')
      .send({
        licenseId: validated.body.licenseId,
        username: 'operador1',
        deviceIdentifier: 'device-e2e',
        usernameToken: validated.body.usernameToken,
      });
    expect(registered.status).toBe(200);

    // Username persistido → próxima validação não pede mais username.
    const again = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'device-e2e' });
    expect(again.body.needsUsername).toBe(false);
    expect(again.body.username).toBe('operador1');
  });
});

describe('Estados das licenças bloqueiam operações (Etapa 1.2)', () => {
  test('token de registro válido NÃO conclui registro após PAUSA da licença', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const v = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'dev-states' });
    expect(v.status).toBe(200);
    expect(v.body.usernameToken).toBeTruthy();

    // Estado muda DEPOIS da emissão do token (token ainda dentro dos 15 min).
    await db.licenseKey.update({
      where: { id: v.body.licenseId },
      data: { status: 'PAUSED' },
    });

    const res = await request(app)
      .post('/api/v1/license/register-username')
      .send({
        licenseId: v.body.licenseId,
        username: 'operador1',
        deviceIdentifier: 'dev-states',
        usernameToken: v.body.usernameToken,
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not active/i);
  });

  test('licença REVOKED é rejeitada na validação HTTP (403 LICENSE_REVOKED)', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const lic = await db.licenseKey.findFirst({ where: { maskedKey: { not: '' } }, orderBy: { createdAt: 'desc' } });
    await db.licenseKey.update({ where: { id: lic!.id }, data: { status: 'REVOKED' } });

    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'dev-states' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('LICENSE_REVOKED');
  });

  test('licença com data de expiração vencida vira EXPIRED e é rejeitada', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const v = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'dev-states' });
    expect(v.status).toBe(200);

    // Simula tempo esgotado (expiração real é lazy, checada na validação).
    await db.licenseKey.update({
      where: { id: v.body.licenseId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const res = await request(app)
      .post('/api/v1/license/validate')
      .send({ key, deviceIdentifier: 'dev-states' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('LICENSE_EXPIRED');

    const lic = await db.licenseKey.findUnique({ where: { id: v.body.licenseId } });
    expect(lic?.status).toBe('EXPIRED'); // flip persistido no banco
  });

  test('download de recurso por licença REVOKED é bloqueado (403) — nada é servido', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const lic = await db.licenseKey.findFirst({ orderBy: { createdAt: 'desc' } });
    await db.licenseKey.update({ where: { id: lic!.id }, data: { status: 'REVOKED' } });

    const res = await request(app)
      .post('/api/v1/client/resource/00000000-0000-0000-0000-000000000000/download')
      .send({ key, deviceIdentifier: 'dev-states' });

    // A licença é validada ANTES do recurso → 403 revogada, não 404.
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('LICENSE_REVOKED');
  });
});
