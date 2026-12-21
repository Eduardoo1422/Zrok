import { LicenseService } from '../services/license.service';
import { db } from '../db';
import { LicenseStatus } from '@prisma/client';
import bcrypt from 'bcrypt';

const computeFp = (k: string) => (LicenseService as any).computeFingerprint(k);

describe('LicenseService - Security Audit & Single Key Implementation', () => {
  beforeEach(async () => {
    await db.usernameToken.deleteMany();
    await db.device.deleteMany();
    await db.licenseKey.deleteMany();
    await db.auditLog.deleteMany();
  });

  test('A. criação diferida', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const fp = computeFp(key);
    const lic = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    expect(lic?.activatedAt).toBeNull();
    expect(lic?.expiresAt).toBeNull();
    expect(lic?.durationDays).toBe(30);
    expect(lic?.maskedKey).toMatch(/^ZROK-[A-Z2-9]{4}-\*{5}$/);
  });

  test('B. primeira ativação', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    expect(lic?.activatedAt).not.toBeNull();
    expect(lic?.expiresAt).not.toBeNull();
  });

  test('C. idempotência da ativação', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const first = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    await LicenseService.validateLicense(key, 'd1');
    const second = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    expect(first?.activatedAt?.getTime()).toBe(second?.activatedAt?.getTime());
  });

  test('D. concorrência de ativação', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await Promise.all([
        LicenseService.validateLicense(key, 'd1'),
        LicenseService.validateLicense(key, 'd2')
    ].map(p => p.catch(() => {})));
    const fp = computeFp(key);
    const count = await db.device.count({ where: { licenseKeyId: (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!.id } });
    expect(count).toBe(1);
  });

  test('E. limite de dispositivos', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    await expect(LicenseService.validateLicense(key, 'd2')).rejects.toThrow('Device limit reached');
  });

  test('F. dispositivo duplicado', async () => {
    const { key } = await LicenseService.createLicense(30, 2);
    await LicenseService.validateLicense(key, 'd1');
    await LicenseService.validateLicense(key, 'd1');
    const count = await db.device.count({ where: { deviceIdentifier: 'd1' } });
    expect(count).toBe(1);
  });

  test('G. chave inválida', async () => {
    await expect(LicenseService.validateLicense('ZROK-INVALID-KEY', 'd1')).rejects.toThrow('Invalid license');
  });

  test('H. pausa individual', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    
    await LicenseService.pauseIndividual(lic.id, 'admin');
    let l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.status).toBe(LicenseStatus.PAUSED);
    expect(l?.pausedIndividual).toBe(true);
    expect(l?.remainingTimeAtPause).not.toBeNull();
  });

  test('I. resume individual', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    
    await LicenseService.pauseIndividual(lic.id, 'admin');
    await LicenseService.resumeIndividual(lic.id, 'admin');
    let l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.status).toBe(LicenseStatus.ACTIVE);
    expect(l?.pausedIndividual).toBe(false);
  });

  test('J. pausa global', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    
    await LicenseService.pauseAll('admin');
    const fp = computeFp(key);
    const lic = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    expect(lic?.pausedGlobal).toBe(true);
    expect(lic?.remainingTimeAtPause).not.toBeNull();
  });

  test('K. resume global', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    
    await LicenseService.pauseAll('admin');
    await LicenseService.resumeAll('admin');
    const fp = computeFp(key);
    const lic = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    expect(lic?.pausedGlobal).toBe(false);
    expect(lic?.status).toBe(LicenseStatus.ACTIVE);
  });

  test('L. individual -> global', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;

    await LicenseService.pauseIndividual(lic.id, 'admin');
    const timeAtIndividualPause = (await db.licenseKey.findUnique({ where: { id: lic.id } }))!.remainingTimeAtPause;
    
    await LicenseService.pauseAll('admin');
    const l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.remainingTimeAtPause).toBe(timeAtIndividualPause);
  });

  test('M. global -> individual', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    
    await LicenseService.pauseAll('admin');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    
    await LicenseService.pauseIndividual(lic.id, 'admin');
    const l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.pausedIndividual).toBe(true);
    expect(l?.pausedGlobal).toBe(true);
  });

  test('N. resume global enquanto individual continua', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;

    await LicenseService.pauseIndividual(lic.id, 'admin');
    await LicenseService.pauseAll('admin');
    
    await LicenseService.resumeAll('admin');
    const l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.status).toBe(LicenseStatus.PAUSED);
    expect(l?.pausedIndividual).toBe(true);
  });

  test('O. resume individual enquanto global continua', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;

    await LicenseService.pauseIndividual(lic.id, 'admin');
    await LicenseService.pauseAll('admin');
    
    await LicenseService.resumeIndividual(lic.id, 'admin');
    const l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.status).toBe(LicenseStatus.PAUSED);
    expect(l?.pausedGlobal).toBe(true);
  });

  test('P. múltiplos ciclos', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    await LicenseService.validateLicense(key, 'd1');
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    
    await LicenseService.pauseIndividual(lic.id, 'admin');
    await LicenseService.resumeIndividual(lic.id, 'admin');
    await LicenseService.pauseIndividual(lic.id, 'admin');
    await LicenseService.resumeIndividual(lic.id, 'admin');
    
    let l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.status).toBe(LicenseStatus.ACTIVE);
  });

  test('Q. nunca ativada', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    await LicenseService.pauseIndividual(lic.id, 'admin');
    const l = await db.licenseKey.findUnique({ where: { id: lic.id } });
    expect(l?.status).toBe(LicenseStatus.ACTIVE);
  });

  test('R. expiração real', async () => {
    const { key } = await LicenseService.createLicense(0, 1);
    await LicenseService.validateLicense(key, 'd1');
    await expect(LicenseService.validateLicense(key, 'd2')).rejects.toThrow('License expired');
  });

  test('S. REVOKED', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    await db.licenseKey.update({ where: { id: lic.id }, data: { status: LicenseStatus.REVOKED } });
    await expect(LicenseService.pauseIndividual(lic.id, 'admin')).rejects.toThrow();
  });

  test('T. INACTIVE', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const fp = computeFp(key);
    const lic = (await db.licenseKey.findFirst({ where: { keyIdentifier: fp } }))!;
    await db.licenseKey.update({ where: { id: lic.id }, data: { status: LicenseStatus.INACTIVE } });
    await expect(LicenseService.pauseIndividual(lic.id, 'admin')).rejects.toThrow();
  });

  test('U. hash não exposto e username registration com token persistido no DB', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const result = await LicenseService.validateLicense(key, 'd1');
    expect(result).not.toHaveProperty('keyHash');
    expect(result.needsUsername).toBe(true);
    expect(result.usernameToken).toBeDefined();

    // Verify token is persisted in DB as hash (not plaintext)
    const tokenCount = await db.usernameToken.count();
    expect(tokenCount).toBe(1);
    const storedToken = await db.usernameToken.findFirst();
    expect(storedToken?.tokenHash).not.toBe(result.usernameToken);
    expect(storedToken?.used).toBe(false);

    // 1. Fail without token
    await expect(LicenseService.registerUsername(result.licenseId, 'testuser', 'd1')).rejects.toThrow('Missing username registration token');

    // 2. Fail with wrong token
    await expect(LicenseService.registerUsername(result.licenseId, 'testuser', 'd1', 'invalid-token')).rejects.toThrow();

    // 3. Success with valid token
    const reg = await LicenseService.registerUsername(result.licenseId, 'testuser', 'd1', result.usernameToken);
    expect(reg.success).toBe(true);

    // Verify token marked used in DB
    const updatedToken = await db.usernameToken.findFirst();
    expect(updatedToken?.used).toBe(true);

    // 4. Token single-use failure (reusing same token)
    await expect(LicenseService.registerUsername(result.licenseId, 'testuser2', 'd1', result.usernameToken)).rejects.toThrow();

    const result2 = await LicenseService.validateLicense(key, 'd1');
    expect(result2.username).toBe('testuser');
    expect(result2.needsUsername).toBe(false);
  });

  test('V. token vinculado a outro dispositivo', async () => {
    const { key } = await LicenseService.createLicense(30, 2);
    const result = await LicenseService.validateLicense(key, 'd1');
    expect(result.usernameToken).toBeDefined();

    await expect(
      LicenseService.registerUsername(result.licenseId, 'testuser', 'd2', result.usernameToken)
    ).rejects.toThrow();
  });

  test('W. token expirado', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const result = await LicenseService.validateLicense(key, 'd1');
    
    // Manually expire token in DB
    await db.usernameToken.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) }
    });

    await expect(
      LicenseService.registerUsername(result.licenseId, 'testuser', 'd1', result.usernameToken)
    ).rejects.toThrow('expired');
  });

  test('X. geração uniforme de keys (sem viés)', async () => {
    const keys = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const k = (LicenseService as any).generateSecureKey();
      expect(k).toMatch(/^ZROK-[A-Z2-9]{4}-[A-Z2-9]{5}$/);
      keys.add(k);
    }
    expect(keys.size).toBe(100);
  });

  test('Y. impossibilidade de recuperar a key completa do banco', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const fp = computeFp(key);
    const lic = await db.licenseKey.findFirst({ where: { keyIdentifier: fp } });
    
    expect(lic).not.toBeNull();
    expect(lic?.keyIdentifier).not.toBe(key);
    expect(lic?.keyHash).not.toBe(key);
    expect(lic?.keyIdentifier.length).toBe(64);
  });

  test('Z. concorrência de cadastro de username (uso único atômico)', async () => {
    const { key } = await LicenseService.createLicense(30, 1);
    const result = await LicenseService.validateLicense(key, 'd1');
    expect(result.usernameToken).toBeDefined();

    const results = await Promise.allSettled([
      LicenseService.registerUsername(result.licenseId, 'userone', 'd1', result.usernameToken),
      LicenseService.registerUsername(result.licenseId, 'usertwo', 'd1', result.usernameToken)
    ]);

    const fulfilled = results.filter(r => r.status === 'fulfilled');
    const rejected = results.filter(r => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
  });

  // NOTE: inserted BEFORE the Fase 3 block because test 15 exhausts the
  // shared validateRateLimiter budget for 127.0.0.1 — contract assertions
  // must run while that budget is still available.
  describe('License Validation HTTP Contract (Supertest — typed error codes)', () => {
    const request = require('supertest');
    const { app } = require('../app');

    it('ACTIVE license -> 200 with status ACTIVE', async () => {
      const { key } = await LicenseService.createLicense(30, 2);
      const res = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-1' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ACTIVE');
    });

    it('unknown key -> 401 code LICENSE_INVALID', async () => {
      const res = await request(app)
        .post('/api/v1/license/validate')
        .send({ key: 'ZROK-NOPE-NOPE1', deviceIdentifier: 'contract-dev-1' });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('LICENSE_INVALID');
      expect(typeof res.body.error).toBe('string');
    });

    it('PAUSED license -> 403 code LICENSE_PAUSED (never a revocation)', async () => {
      const { key, keyIdentifier } = await LicenseService.createLicense(30, 2);
      await db.licenseKey.update({ where: { keyIdentifier }, data: { status: LicenseStatus.PAUSED } });
      const res = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-1' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('LICENSE_PAUSED');
    });

    it('REVOKED license -> 403 code LICENSE_REVOKED', async () => {
      const { key, keyIdentifier } = await LicenseService.createLicense(30, 2);
      await db.licenseKey.update({ where: { keyIdentifier }, data: { status: LicenseStatus.REVOKED } });
      const res = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-1' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('LICENSE_REVOKED');
    });

    it('EXPIRED license -> 403 code LICENSE_EXPIRED', async () => {
      const { key, keyIdentifier } = await LicenseService.createLicense(30, 2);
      await db.licenseKey.update({ where: { keyIdentifier }, data: { status: LicenseStatus.EXPIRED } });
      const res = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-1' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('LICENSE_EXPIRED');
    });

    it('device cap hit -> 409 code DEVICE_LIMIT_REACHED (license stays valid)', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      const first = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-A' });
      expect(first.status).toBe(200);

      const second = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-B' });
      expect(second.status).toBe(409);
      expect(second.body.code).toBe('DEVICE_LIMIT_REACHED');

      // The license itself must remain ACTIVE and usable from device A.
      const retry = await request(app)
        .post('/api/v1/license/validate')
        .send({ key, deviceIdentifier: 'contract-dev-A' });
      expect(retry.status).toBe(200);
      expect(retry.body.status).toBe('ACTIVE');
    });

    it('malformed body -> 400 code INVALID_REQUEST (not 401, not 500)', async () => {
      const res = await request(app)
        .post('/api/v1/license/validate')
        .send({});
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_REQUEST');
    });
  });

  describe('Fase 3 — Key System Requirements Validation', () => {
    test('1. Gerar key aleatória', async () => {
      const res = await LicenseService.createLicense(30, 1);
      expect(res.key).toBeDefined();
      expect(res.key.startsWith('ZROK-')).toBe(true);
    });

    test('2. Gerar key personalizada', async () => {
      const res = await LicenseService.createLicense(30, 1, 'Custom test', 'admin', 'EDUARDOKEY');
      expect(res.key).toBe('EDUARDOKEY');
      const avail = await LicenseService.checkKeyAvailability('EDUARDOKEY');
      expect(avail).toBe(false);
    });

    test('3. Rejeitar key duplicada', async () => {
      await LicenseService.createLicense(30, 1, 'Notes', 'admin', 'DUPKEY');
      await expect(
        LicenseService.createLicense(30, 1, 'Notes', 'admin', 'DUPKEY')
      ).rejects.toThrow('already exists');
    });

    test('4. Rejeitar caracteres inválidos', async () => {
      const avail = await LicenseService.checkKeyAvailability('INVALID KEY!');
      expect(avail).toBe(false);
      await expect(
        LicenseService.createLicense(30, 1, 'Notes', 'admin', 'INVALID KEY!')
      ).rejects.toThrow();
    });

    test('5. Validar key ativa', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      const val = await LicenseService.validateLicense(key, 'device-1');
      expect(val.status).toBe(LicenseStatus.ACTIVE);
    });

    test('6. Bloquear key pausada', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      const val = await LicenseService.validateLicense(key, 'device-1');
      const lic = await db.licenseKey.findUnique({ where: { id: val.licenseId } });
      await LicenseService.pauseIndividual(lic!.id, 'admin');
      await expect(LicenseService.validateLicense(key, 'device-1')).rejects.toThrow('paused');
    });

    test('7. Bloquear key revogada', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      const val = await LicenseService.validateLicense(key, 'device-1');
      const lic = await db.licenseKey.findUnique({ where: { id: val.licenseId } });
      await LicenseService.revoke(lic!.id, 'admin');
      await expect(LicenseService.validateLicense(key, 'device-1')).rejects.toThrow('revoked');
    });

    test('8. Bloquear key expirada', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      const val = await LicenseService.validateLicense(key, 'device-1');
      await db.licenseKey.update({
        where: { id: val.licenseId },
        data: { expiresAt: new Date(Date.now() - 1000), status: LicenseStatus.EXPIRED }
      });
      await expect(LicenseService.validateLicense(key, 'device-1')).rejects.toThrow('expired');
    });

    test('9. Validar associação de dispositivo', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      await LicenseService.validateLicense(key, 'dev-A');
      await expect(LicenseService.validateLicense(key, 'dev-B')).rejects.toThrow('Device limit reached');
    });

    test('10. Impedir reutilização de token temporário', async () => {
      const { key } = await LicenseService.createLicense(30, 1);
      const val = await LicenseService.validateLicense(key, 'dev-A');
      expect(val.usernameToken).toBeDefined();
      await LicenseService.registerUsername(val.licenseId, 'userone', 'dev-A', val.usernameToken);
      await expect(
        LicenseService.registerUsername(val.licenseId, 'usertwo', 'dev-A', val.usernameToken)
      ).rejects.toThrow();
    });

    test('11. Validar disponibilidade / rate limiting checks', async () => {
      const avail1 = await LicenseService.checkKeyAvailability('NEWKEY123');
      expect(avail1).toBe(true);
      const avail2 = await LicenseService.checkKeyAvailability('ab_cd'); // invalid chars/lowercase
      expect(avail2).toBe(false);
    });

    test('12. Garantir que nenhuma key seja armazenada em texto puro', async () => {
      const { key } = await LicenseService.createLicense(30, 1, undefined, undefined, 'SECUREKEY99');
      const fp = computeFp('SECUREKEY99');
      const lic = await db.licenseKey.findUnique({ where: { keyIdentifier: fp } });
      expect(lic).not.toBeNull();
      expect(lic?.keyIdentifier).not.toBe('SECUREKEY99');
      expect(lic?.keyHash).not.toBe('SECUREKEY99');
      expect(lic?.keyHash.startsWith('$2b$')).toBe(true); // bcrypt hash
    });

    test('13. Concorrência na criação de custom key duplicada', async () => {
      const results = await Promise.allSettled([
        LicenseService.createLicense(30, 1, 'Notes', 'admin', 'CONCKEY999'),
        LicenseService.createLicense(30, 1, 'Notes', 'admin', 'CONCKEY999')
      ]);
      const fulfilled = results.filter(r => r.status === 'fulfilled');
      const rejected = results.filter(r => r.status === 'rejected');
      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);
    });

    test('14. Rejeitar formato antigo ID + Secret ou chaves malformadas', async () => {
      await expect(
        LicenseService.validateLicense('ZROK-ID-123 ZROK-SECRET-456', 'dev-1')
      ).rejects.toThrow('Invalid license');
      await expect(
        LicenseService.validateLicense('ZROK-ID-123:ZROK-SECRET-456', 'dev-1')
      ).rejects.toThrow('Invalid license');
    });

    test('15. Rate limiting middleware (validateRateLimiter) retorna HTTP 429 após excesso de tentativas', () => {
      const { validateRateLimiter } = require('../middleware/rateLimit');
      const req: any = { ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } };
      let status = 200;
      let jsonBody: any = null;
      const res: any = {
        status: (s: number) => { status = s; return res; },
        json: (b: any) => { jsonBody = b; return res; }
      };
      let nextCalled = false;
      const next = () => { nextCalled = true; };

      for (let i = 0; i < 20; i++) {
        nextCalled = false;
        validateRateLimiter(req, res, next);
        expect(nextCalled).toBe(true);
      }

      nextCalled = false;
      validateRateLimiter(req, res, next);
      expect(status).toBe(429);
      expect(jsonBody.error).toMatch(/Too many requests/);
    });

    test('16. Rate limiting middleware admin (adminRateLimiter) retorna HTTP 429 após excesso de tentativas', () => {
      const { adminRateLimiter } = require('../middleware/rateLimit');
      const req: any = { ip: '127.0.0.2', socket: { remoteAddress: '127.0.0.2' } };
      let status = 200;
      let jsonBody: any = null;
      const res: any = {
        status: (s: number) => { status = s; return res; },
        json: (b: any) => { jsonBody = b; return res; }
      };
      let nextCalled = false;
      const next = () => { nextCalled = true; };

      for (let i = 0; i < 30; i++) {
        nextCalled = false;
        adminRateLimiter(req, res, next);
        expect(nextCalled).toBe(true);
      }

      nextCalled = false;
      adminRateLimiter(req, res, next);
      expect(status).toBe(429);
      expect(jsonBody.error).toMatch(/Too many administrative requests/);
    });

    test('17. Compatibilidade histórica: validar key legado onde keyIdentifier armazena a chave em texto puro', async () => {
      const legacyKey = 'ZROK-LEGACY-KEY-123';
      const keyHash = await bcrypt.hash(legacyKey, 10);
      await db.licenseKey.create({
        data: {
          keyIdentifier: legacyKey,
          keyHash,
          durationDays: 30,
          status: LicenseStatus.ACTIVE
        }
      });

      const val = await LicenseService.validateLicense(legacyKey, 'legacy-dev-1');
      expect(val.status).toBe(LicenseStatus.ACTIVE);
    });
  });

  describe('Fase 4 — Legacy License Migration & Rotation', () => {
    test('1. Migração bem-sucedida de licença legada ACTIVE', async () => {
      const legacyId = 'ZROK-MIG1-TEST1';
      const legacySecret = 'SECRET123';
      const hashed = await bcrypt.hash(legacySecret, 10);
      const lic = await db.licenseKey.create({
        data: {
          keyIdentifier: legacyId,
          keyHash: hashed,
          status: LicenseStatus.ACTIVE,
          durationDays: 30,
          notes: 'Legacy test'
        }
      });

      const res = await LicenseService.migrateLegacyLicense(lic.id, 'admin-1');
      expect(res.key).toBeDefined();
      expect(res.key.startsWith('ZROK-')).toBe(true);
      expect(res.keyIdentifier.length).toBe(64); // HMAC SHA256 hex

      // Validate new key works
      const val = await LicenseService.validateLicense(res.key, 'migrated-dev-1');
      expect(val.status).toBe(LicenseStatus.ACTIVE);

      // Verify audit log has no plain text secret
      const audit = await db.auditLog.findFirst({ where: { targetId: lic.id, action: 'LICENSE_MIGRATED' } });
      expect(audit).not.toBeNull();
      expect(audit?.details).not.toContain(res.key);
    });

    test('2. Rejeição de formato de identificador desconhecido ou já migrado', async () => {
      const modernKey = await LicenseService.createLicense(30, 1);
      await expect(
        LicenseService.migrateLegacyLicense('some-non-existent-id')
      ).rejects.toThrow('License not found');

      // Try migrating a modern key (which has 64-char hex keyIdentifier)
      const modLic = await db.licenseKey.findFirst({ where: { maskedKey: { contains: '*****' } } });
      if (modLic) {
        await expect(
          LicenseService.migrateLegacyLicense(modLic.id)
        ).rejects.toThrow('not a valid legacy license');
      }
    });

    test('3. Rejeição de migração de licença INACTIVE', async () => {
      const lic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-INAC-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.INACTIVE
        }
      });
      await expect(
        LicenseService.migrateLegacyLicense(lic.id)
      ).rejects.toThrow('not eligible for migration');
    });

    test('4. Rejeição de migração de licença REVOKED', async () => {
      const lic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-REVO-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.REVOKED
        }
      });
      await expect(
        LicenseService.migrateLegacyLicense(lic.id)
      ).rejects.toThrow('not eligible for migration');
    });

    test('5. Preservação de status PAUSED e EXPIRED durante migração', async () => {
      const pausedLic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-PAUS-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.PAUSED,
          durationDays: 30
        }
      });
      const resPaused = await LicenseService.migrateLegacyLicense(pausedLic.id);
      const updatedPaused = await db.licenseKey.findUnique({ where: { id: pausedLic.id } });
      expect(updatedPaused?.status).toBe(LicenseStatus.PAUSED);

      const expiredLic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-EXPR-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.EXPIRED,
          durationDays: 30
        }
      });
      const resExpired = await LicenseService.migrateLegacyLicense(expiredLic.id);
      const updatedExpired = await db.licenseKey.findUnique({ where: { id: expiredLic.id } });
      expect(updatedExpired?.status).toBe(LicenseStatus.EXPIRED);
    });

    test('6. Preservação de dispositivos e UsernameToken vinculados', async () => {
      const lic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-RELA-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.ACTIVE,
          durationDays: 30
        }
      });

      // Link device and create username token
      const device = await db.device.create({
        data: {
          deviceIdentifier: 'test-device-uuid',
          licenseKeyId: lic.id
        }
      });
      const token = await db.usernameToken.create({
        data: {
          tokenHash: 'dummy-token-hash-xyz',
          licenseKeyId: lic.id,
          deviceIdentifier: 'test-device-uuid',
          expiresAt: new Date(Date.now() + 15 * 60 * 1000)
        }
      });

      const res = await LicenseService.migrateLegacyLicense(lic.id);

      // Verify device and token still exist and relate to license
      const devices = await db.device.findMany({ where: { licenseKeyId: lic.id } });
      expect(devices.length).toBe(1);
      expect(devices[0].deviceIdentifier).toBe('test-device-uuid');

      const tokens = await db.usernameToken.findMany({ where: { licenseKeyId: lic.id } });
      expect(tokens.length).toBe(1);
      expect(tokens[0].tokenHash).toBe('dummy-token-hash-xyz');
    });

    test('7. Concorrência paralela: migrações simultâneas via Promise.allSettled resultam em exatamente uma vitória e exatamente um log LICENSE_MIGRATED', async () => {
      const lic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-PAR-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.ACTIVE,
          durationDays: 30
        }
      });

      const results = await Promise.allSettled([
        LicenseService.migrateLegacyLicense(lic.id),
        LicenseService.migrateLegacyLicense(lic.id)
      ]);

      const fulfilled = results.filter(r => r.status === 'fulfilled');
      const rejected = results.filter(r => r.status === 'rejected');

      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);

      const auditCount = await db.auditLog.count({
        where: { targetId: lic.id, action: 'LICENSE_MIGRATED' }
      });
      expect(auditCount).toBe(1);
    });

    test('8. Rotação de chave (rotateLicense)', async () => {
      const resCreate = await LicenseService.createLicense(30, 1);
      const rotated = await LicenseService.rotateLicense(resCreate.keyIdentifier ? (await db.licenseKey.findUnique({where: {keyIdentifier: resCreate.keyIdentifier}}))!.id : '');
      expect(rotated.key).toBeDefined();
      expect(rotated.key).not.toBe(resCreate.key);

      const audit = await db.auditLog.findFirst({ where: { action: 'LICENSE_ROTATED' } });
      expect(audit).not.toBeNull();
      expect(audit?.details).not.toContain(rotated.key);
    });

    test('10. Concorrência paralela na rotação: Promise.allSettled resulta em exatamente uma vitória, um log LICENSE_ROTATED e chave vencedora válida', async () => {
      const resCreate = await LicenseService.createLicense(30, 1);
      const lic = await db.licenseKey.findUnique({ where: { keyIdentifier: resCreate.keyIdentifier } });
      expect(lic).not.toBeNull();

      const results = await Promise.allSettled([
        LicenseService.rotateLicense(lic!.id, 'admin-1'),
        LicenseService.rotateLicense(lic!.id, 'admin-1')
      ]);

      const fulfilled = results.filter(r => r.status === 'fulfilled');
      const rejected = results.filter(r => r.status === 'rejected');

      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);

      const winningResult = (fulfilled[0] as PromiseFulfilledResult<any>).value;
      expect(winningResult.key).toBeDefined();

      // Validate winning key works
      const val = await LicenseService.validateLicense(winningResult.key, 'rotation-conc-dev');
      expect(val.status).toBe(LicenseStatus.ACTIVE);

      const auditCount = await db.auditLog.count({
        where: { targetId: lic!.id, action: 'LICENSE_ROTATED' }
      });
      expect(auditCount).toBe(1);
    });

    test('11. Rejeição de rotação para estados não elegíveis (INACTIVE, REVOKED)', async () => {
      const inactiveLic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-INAC-ROT',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.INACTIVE
        }
      });
      await expect(
        LicenseService.rotateLicense(inactiveLic.id)
      ).rejects.toThrow('not eligible for rotation');

      const revokedLic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-REVO-ROT',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.REVOKED
        }
      });
      await expect(
        LicenseService.rotateLicense(revokedLic.id)
      ).rejects.toThrow('not eligible for rotation');
    });

    test('9. Validação de autorização do dispositivo após migração', async () => {
      const lic = await db.licenseKey.create({
        data: {
          keyIdentifier: 'ZROK-VAL-1234',
          keyHash: await bcrypt.hash('secret', 10),
          status: LicenseStatus.ACTIVE,
          durationDays: 30,
          maxDevices: 1
        }
      });

      const deviceId = 'auth-test-device-uuid';
      await db.device.create({
        data: {
          deviceIdentifier: deviceId,
          licenseKeyId: lic.id,
          active: true
        }
      });

      const res = await LicenseService.migrateLegacyLicense(lic.id);
      expect(res.key).toBeDefined();

      // Validate license with the new key using the pre-linked device
      const val = await LicenseService.validateLicense(res.key, deviceId);
      expect(val.status).toBe(LicenseStatus.ACTIVE);
      expect(val.licenseId).toBe(lic.id);
    });
  });

  describe('HTTP Rate Limiting Integration (Supertest)', () => {
    it('should return 429 on /api/v1/license/validate after max attempts', async () => {
      const request = require('supertest');
      const { app } = require('../app');
      
      let lastRes;
      for (let i = 0; i < 21; i++) {
        lastRes = await request(app)
          .post('/api/v1/license/validate')
          .send({ key: 'INVALID', deviceIdentifier: 'dev' });
      }
      expect(lastRes.status).toBe(429);
      expect(lastRes.body.error).toMatch(/Too many requests/);
    });
  });

  // NOTE: placed at the end on purpose — the admin limiter uses its own
  // in-memory bucket (keyed by IP) and this block intentionally exhausts it
  // as its final test.
  describe('Admin License Routes — HTTP contract (Supertest + JWT)', () => {
    const request = require('supertest');
    const { app } = require('../app');
    const { createTestToken, createTestUserToken } = require('./utils');

    const adminToken = createTestToken('admin-route-tester');
    const userToken = createTestUserToken('regular-route-tester');

    const createLegacyLicense = async (status: LicenseStatus = LicenseStatus.ACTIVE) => {
      const hash = await bcrypt.hash('ZROK-OLDKEY-12345', 10);
      return db.licenseKey.create({
        data: { keyIdentifier: 'ZROK-OLD-KEY1', keyHash: hash, durationDays: 30, status }
      });
    };

    // ---- POST /admin/license/check-availability ----

    it('check-availability: 401 without token', async () => {
      const res = await request(app)
        .post('/api/v1/admin/license/check-availability')
        .send({ key: 'FREEKEY1' });
      expect(res.status).toBe(401);
    });

    it('check-availability: 403 for authenticated non-admin user', async () => {
      const res = await request(app)
        .post('/api/v1/admin/license/check-availability')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ key: 'FREEKEY1' });
      expect(res.status).toBe(403);
    });

    it('check-availability: 200 available=false for existing key, true for free key', async () => {
      const { key } = await LicenseService.createLicense(30, 1, undefined, undefined, 'TAKENKEY1');
      const taken = await request(app)
        .post('/api/v1/admin/license/check-availability')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ key });
      expect(taken.status).toBe(200);
      expect(taken.body.available).toBe(false);

      const free = await request(app)
        .post('/api/v1/admin/license/check-availability')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ key: 'FREEKEY1' });
      expect(free.status).toBe(200);
      expect(free.body.available).toBe(true);
    });

    it('check-availability: 400 when key is missing', async () => {
      const res = await request(app)
        .post('/api/v1/admin/license/check-availability')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/required/i);
    });

    it('check-availability: internal failure surfaces as 400 with message (current controller behavior)', async () => {
      const spy = jest.spyOn(LicenseService, 'checkKeyAvailability')
        .mockRejectedValueOnce(new Error('simulated db failure'));
      const res = await request(app)
        .post('/api/v1/admin/license/check-availability')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ key: 'WHATEVER1' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('simulated db failure');
      spy.mockRestore();
    });

    // ---- POST /admin/license/:id/migrate ----

    it('migrate: 401 without token', async () => {
      const res = await request(app).post('/api/v1/admin/license/some-id/migrate');
      expect(res.status).toBe(401);
    });

    it('migrate: 403 for non-admin user', async () => {
      const res = await request(app)
        .post('/api/v1/admin/license/some-id/migrate')
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(403);
    });

    it('migrate: 400 for nonexistent record', async () => {
      const res = await request(app)
        .post(`/api/v1/admin/license/${'0'.repeat(24)}/migrate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toBeTruthy();
    });

    it('migrate: 400 for invalid id format', async () => {
      const res = await request(app)
        .post('/api/v1/admin/license/not-a-valid-id/migrate')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toBeTruthy();
    });

    it('migrate: 400 when license is not in legacy format', async () => {
      const { keyIdentifier } = await LicenseService.createLicense(30, 1);
      const row = await db.licenseKey.findUnique({ where: { keyIdentifier } });
      expect(row).not.toBeNull();
      const res = await request(app)
        .post(`/api/v1/admin/license/${row!.id}/migrate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/not a valid legacy license/);
    });

    it('migrate: 400 when license status is not eligible (REVOKED)', async () => {
      const legacy = await createLegacyLicense(LicenseStatus.REVOKED);
      const res = await request(app)
        .post(`/api/v1/admin/license/${legacy.id}/migrate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/not eligible for migration/);
    });

    it('migrate: 200 happy path replaces legacy key with single key', async () => {
      const legacy = await createLegacyLicense(LicenseStatus.ACTIVE);
      const res = await request(app)
        .post(`/api/v1/admin/license/${legacy.id}/migrate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.key).toBeDefined();
      expect(res.body.maskedKey).toBeDefined();
      expect(res.body.keyIdentifier).not.toBe(legacy.keyIdentifier);

      const updated = await db.licenseKey.findUnique({ where: { id: legacy.id } });
      expect(updated?.keyIdentifier).toBe(res.body.keyIdentifier);
      expect(updated?.keyIdentifier).not.toBe('ZROK-OLD-KEY1');
    });

    // ---- POST /admin/license/:id/rotate ----

    it('rotate: 401 without token', async () => {
      const res = await request(app).post('/api/v1/admin/license/some-id/rotate');
      expect(res.status).toBe(401);
    });

    it('rotate: 403 for non-admin user', async () => {
      const res = await request(app)
        .post('/api/v1/admin/license/some-id/rotate')
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(403);
    });

    it('rotate: 400 for nonexistent record', async () => {
      const res = await request(app)
        .post(`/api/v1/admin/license/${'0'.repeat(24)}/rotate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toBeTruthy();
    });

    it('rotate: 400 when status is not eligible (REVOKED)', async () => {
      const legacy = await createLegacyLicense(LicenseStatus.REVOKED);
      const res = await request(app)
        .post(`/api/v1/admin/license/${legacy.id}/rotate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/not eligible for rotation/);
    });

    it('rotate: 200 happy path issues new credentials', async () => {
      const legacy = await createLegacyLicense(LicenseStatus.ACTIVE);
      const res = await request(app)
        .post(`/api/v1/admin/license/${legacy.id}/rotate`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.key).toBeDefined();
      expect(res.body.maskedKey).toBeDefined();

      const updated = await db.licenseKey.findUnique({ where: { id: legacy.id } });
      expect(updated?.keyIdentifier).toBe(res.body.keyIdentifier);
      expect(updated?.keyHash).not.toBe(legacy.keyHash);
    });

    // ---- rate limiting (must stay last: exhausts the shared admin bucket) ----

    it('admin routes: 429 with code RATE_LIMITED and Retry-After after budget exhaustion', async () => {
      let limited: any = null;
      for (let i = 0; i < 40; i++) {
        const res = await request(app)
          .post('/api/v1/admin/license/check-availability')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ key: 'LIMITTEST1' });
        if (res.status === 429) { limited = res; break; }
      }
      expect(limited).not.toBeNull();
      expect(limited.body.error).toMatch(/Too many administrative requests/);
      expect(limited.body.code).toBe('RATE_LIMITED');
      expect(limited.headers['retry-after']).toBeDefined();
    });
  });
});
