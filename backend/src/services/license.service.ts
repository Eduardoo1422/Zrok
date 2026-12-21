import { db } from '../db';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { LicenseStatus } from '@prisma/client';
import { config } from '../config';
import { LicenseError } from '../utils/licenseErrors';

export class LicenseService {
  private static computeFingerprint(key: string): string {
    const hmacSecret = config.hmacSecret;
    if (!hmacSecret) {
      throw new Error('ZROK_HMAC_SECRET configuration is missing or insecure');
    }
    return crypto.createHmac('sha256', hmacSecret).update(key).digest('hex');
  }

  private static generateSecureKey(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 31 chars
    const gen = (length: number) => {
      let result = '';
      while (result.length < length) {
        const buf = crypto.randomBytes(1);
        const val = buf[0];
        if (val < 248) { // 248 is largest multiple of 31 under 256 (31 * 8 = 248)
          result += chars[val % chars.length];
        }
      }
      return result;
    };
    return `ZROK-${gen(4)}-${gen(5)}`;
  }

  static async checkKeyAvailability(rawKey: string): Promise<boolean> {
    const normalized = rawKey.trim().toUpperCase();
    if (!/^[A-Z0-9\-]{3,50}$/.test(normalized)) {
      return false;
    }
    const fingerprint = this.computeFingerprint(normalized);
    const existing = await db.licenseKey.findUnique({ where: { keyIdentifier: fingerprint } });
    return !existing;
  }

  // --- Leituras administrativas (Missão 17: centralizam o acesso que o bot Telegram
  // e futuros consumidores fazem; evitam queries Prisma espalhadas fora dos services) ---

  /** Lista licenças mais recentes para o painel administrativo (bot Telegram). */
  static async listLicenses(limit = 20, offset = 0) {
    return db.licenseKey.findMany({
      take: Math.max(1, Math.min(limit, 50)),
      skip: Math.max(0, offset),
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Total de licenças (para paginação). */
  static async countLicenses(): Promise<number> {
    return db.licenseKey.count();
  }

  /** Detalhe de uma licença com dispositivos vinculados. */
  static async getLicenseById(licenseId: string) {
    return db.licenseKey.findUnique({ where: { id: licenseId }, include: { devices: true } });
  }

  /** Métricas de uso consolidadas (totais, ativas, dispositivos). */
  static async getUsageStats() {
    const [totalKeys, activeKeys, linkedDevices] = await Promise.all([
      db.licenseKey.count(),
      db.licenseKey.count({ where: { status: LicenseStatus.ACTIVE } }),
      db.device.count(),
    ]);
    return { totalKeys, activeKeys, linkedDevices };
  }

  static async createLicense(durationDays: number, maxDevices: number, notes?: string, adminId?: string, customKey?: string) {
    let key: string;
    if (customKey && customKey.trim().length > 0) {
      key = customKey.trim().toUpperCase();
      if (!/^[A-Z0-9\-]{3,50}$/.test(key)) {
        throw new Error('Invalid custom key format. Must be alphanumeric uppercase with optional hyphens (3-50 chars).');
      }
      const available = await this.checkKeyAvailability(key);
      if (!available) {
        throw new Error('Custom key already exists or is unavailable');
      }
    } else {
      key = this.generateSecureKey();
      let fingerprint = this.computeFingerprint(key);
      let exists = await db.licenseKey.findUnique({ where: { keyIdentifier: fingerprint } });
      while (exists) {
        key = this.generateSecureKey();
        fingerprint = this.computeFingerprint(key);
        exists = await db.licenseKey.findUnique({ where: { keyIdentifier: fingerprint } });
      }
    }

    const fingerprint = this.computeFingerprint(key);
    const keyHash = await bcrypt.hash(key, 10);
    const maskedKey = key.includes('-') && key.startsWith('ZROK-') ? `ZROK-${key.split('-')[1]}-*****` : `${key.substring(0, Math.min(4, key.length))}-****`;

    let license;
    try {
      license = await db.licenseKey.create({
        data: {
          keyIdentifier: fingerprint,
          keyHash,
          maskedKey,
          durationDays,
          status: LicenseStatus.ACTIVE,
          expiresAt: null,
          activatedAt: null,
          maxDevices,
          notes,
          createdBy: adminId,
        }
      });
    } catch (e: any) {
      if (e.code === 'P2002') {
        throw new Error('License key already exists');
      }
      throw e;
    }

    await db.auditLog.create({ data: { action: 'LICENSE_CREATED', targetId: license.id, actorId: adminId } });
    return { keyIdentifier: fingerprint, maskedKey, rawSecret: key, key };
  }

  static async validateLicense(key: string, deviceIdentifier: string, ip?: string) {
    // Missão 19.3 — guarda centralizado (defesa em profundidade): o contrato
    // exige campos `string` não vazios ANTES de qualquer consulta Prisma.
    // O backend legado em produção chamava
    //   findUnique({ where: { keyIdentifier: undefined } })
    // (contrato antigo keyIdentifier/rawSecret) e devolvia o stack trace do
    // Prisma ao cliente. Aqui isso é impossível: entradas inválidas viram
    // LicenseError tipado (INVALID_REQUEST → 400) antes do primeiro `findUnique`.
    if (typeof key !== 'string' || !key.trim() || typeof deviceIdentifier !== 'string' || !deviceIdentifier.trim()) {
      throw new LicenseError('INVALID_REQUEST', 'key and deviceIdentifier are required');
    }
    key = key.trim();
    deviceIdentifier = deviceIdentifier.trim();

    // Missão 17 — persistência do estado EXPIRED: o `throw` dentro da
    // transação faria rollback do próprio update (o status nunca ficava
    // gravado no banco). O id expirado é registrado aqui e gravado fora da tx.
    let expiredLicenseId: string | undefined;
    const tx = () => db.$transaction(async (prismaTx) => {
      const fingerprint = this.computeFingerprint(key);
      let license = await prismaTx.licenseKey.findUnique({ where: { keyIdentifier: fingerprint } });
      
      // Fallback for legacy keys if any exist in test/legacy environments
      if (!license) {
        license = await prismaTx.licenseKey.findUnique({ where: { keyIdentifier: key } });
      }

      if (!license) throw new LicenseError('LICENSE_INVALID', 'Invalid license');
      if (license.status === LicenseStatus.REVOKED) throw new LicenseError('LICENSE_REVOKED', 'License revoked');
      if (license.status === LicenseStatus.INACTIVE) throw new LicenseError('LICENSE_INACTIVE', 'License inactive');
      if (license.status === LicenseStatus.PAUSED) throw new LicenseError('LICENSE_PAUSED', 'License paused');
      if (license.status === LicenseStatus.EXPIRED) throw new LicenseError('LICENSE_EXPIRED', 'License expired');

      if (!(await bcrypt.compare(key, license.keyHash))) throw new LicenseError('LICENSE_INVALID', 'Invalid license');

      // Deferred Activation
      if (!license.activatedAt) {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + (license.durationDays * 24 * 60 * 60 * 1000));
        
        await prismaTx.licenseKey.update({
          where: { id: license.id },
          data: { activatedAt: now, expiresAt }
        });
        license.activatedAt = now;
        license.expiresAt = expiresAt;
        await prismaTx.auditLog.create({ data: { action: 'LICENSE_ACTIVATED', targetId: license.id } });
      } else if (license.expiresAt && new Date() > license.expiresAt) {
          // Não persistir dentro da tx: o throw abaixo faria rollback.
          // O catch externo grava EXPIRED + audit em transação própria.
          expiredLicenseId = license.id;
          throw new LicenseError('LICENSE_EXPIRED', 'License expired');
      }

      const deviceCount = await prismaTx.device.count({ where: { licenseKeyId: license.id, active: true } });
      let device = await prismaTx.device.findUnique({
        where: { deviceIdentifier_licenseKeyId: { deviceIdentifier, licenseKeyId: license.id } }
      });

      if (!device) {
        if (deviceCount >= license.maxDevices) throw new LicenseError('DEVICE_LIMIT_REACHED', 'Device limit reached');
        device = await prismaTx.device.create({
          data: { deviceIdentifier, licenseKeyId: license.id, lastIp: ip }
        });
        await prismaTx.auditLog.create({ data: { action: 'DEVICE_LINKED', targetId: license.id, details: device.id } });
      } else {
        await prismaTx.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date(), lastIp: ip } });
      }

      let usernameToken: string | undefined = undefined;
      if (!license.username) {
        usernameToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(usernameToken).digest('hex');
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes expiry
        await prismaTx.usernameToken.create({
          data: {
            tokenHash,
            licenseKeyId: license.id,
            deviceIdentifier,
            expiresAt
          }
        });
      }
      
      return { 
        licenseId: license.id, 
        status: LicenseStatus.ACTIVE, 
        expiresAt: license.expiresAt,
        username: license.username,
        needsUsername: !license.username,
        usernameToken
      };
    });
    try {
      return await tx();
    } catch (error) {
      if (error instanceof LicenseError && error.code === 'LICENSE_EXPIRED' && expiredLicenseId) {
        await db.licenseKey.update({
          where: { id: expiredLicenseId },
          data: { status: LicenseStatus.EXPIRED },
        });
        await db.auditLog.create({ data: { action: 'LICENSE_EXPIRED', targetId: expiredLicenseId } });
      }
      throw error;
    }
  }

  static async registerUsername(licenseId: string, username: string, deviceIdentifier: string, usernameToken?: string) {
    if (!username || username.length < 3 || username.length > 20) throw new Error('Invalid username length');
    if (!usernameToken) throw new Error('Missing username registration token');

    const tokenHash = crypto.createHash('sha256').update(usernameToken).digest('hex');

    return await db.$transaction(async (prismaTx) => {
      const tokenRecord = await prismaTx.usernameToken.findUnique({ where: { tokenHash } });
      if (!tokenRecord) throw new Error('Invalid or expired username registration token');
      if (tokenRecord.used) throw new Error('Username registration token already used');
      if (tokenRecord.expiresAt < new Date()) throw new Error('Username registration token expired');
      if (tokenRecord.licenseKeyId !== licenseId || tokenRecord.deviceIdentifier !== deviceIdentifier) {
        throw new Error('Token does not match license or device');
      }

      // Atomically invalidate token (single-use)
      const updateRes = await prismaTx.usernameToken.updateMany({
        where: { id: tokenRecord.id, used: false },
        data: { used: true }
      });
      if (updateRes.count === 0) throw new Error('Invalid or expired username registration token');

      const license = await prismaTx.licenseKey.findUnique({ 
        where: { id: licenseId },
        include: { devices: true }
      });
      
      if (!license) throw new Error('License not found');
      // Missão 17 — estados das licenças: um token de registro emitido há até
      // 15 min não pode concluir o registro se a licença foi pausada/revogada/
      // expirada nesse meio-tempo (nenhuma operação é autorizada por estado
      // local desatualizado).
      if (license.status !== LicenseStatus.ACTIVE) throw new Error('License is not active');
      if (license.username) throw new Error('Username already registered');
      
      const isDeviceLinked = license.devices.some(d => d.deviceIdentifier === deviceIdentifier && d.active);
      if (!isDeviceLinked) throw new Error('Device not authorized for this license');

      const existing = await prismaTx.licenseKey.findUnique({ where: { username } });
      if (existing) throw new Error('Username already taken');

      await prismaTx.licenseKey.update({
        where: { id: licenseId },
        data: { username }
      });

      await prismaTx.auditLog.create({ 
        data: { action: 'USERNAME_REGISTERED', targetId: licenseId, details: username } 
      });

      return { success: true, username };
    });
  }

  static async pauseIndividual(licenseId: string, adminId: string) {
    return await db.$transaction(async (prismaTx) => {
        const license = await prismaTx.licenseKey.findUnique({ where: { id: licenseId } });
        if (!license) throw new Error('License not found');
        if (license.status === LicenseStatus.REVOKED) throw new Error('License is revoked');
        if (license.status === LicenseStatus.EXPIRED) throw new Error('License is expired');
        if (license.status === LicenseStatus.INACTIVE) throw new Error('License is inactive');
        if (!license.activatedAt || license.pausedIndividual) return;
        
        const now = new Date();
        const data: any = { pausedIndividual: true };
        
        if (!license.pausedGlobal) {
            data.remainingTimeAtPause = BigInt(license.expiresAt!.getTime() - now.getTime());
            data.lastPauseAt = now;
            data.status = LicenseStatus.PAUSED;
        }
        
        await prismaTx.licenseKey.update({ where: { id: licenseId }, data });
        await prismaTx.auditLog.create({ data: { action: 'LICENSE_PAUSED_INDIVIDUAL', targetId: licenseId, actorId: adminId } });
    });
  }

  static async resumeIndividual(licenseId: string, adminId: string) {
    return await db.$transaction(async (prismaTx) => {
        const license = await prismaTx.licenseKey.findUnique({ where: { id: licenseId } });
        if (!license || license.status !== LicenseStatus.PAUSED || !license.pausedIndividual) return;
        
        await prismaTx.licenseKey.update({ where: { id: licenseId }, data: { pausedIndividual: false } });
        
        const updated = await prismaTx.licenseKey.findUnique({ where: { id: licenseId } });
        if (updated && !updated.pausedIndividual && !updated.pausedGlobal) {
            const expiresAt = new Date(Date.now() + Number(updated.remainingTimeAtPause || 0));
            await prismaTx.licenseKey.update({
                where: { id: licenseId },
                data: { status: LicenseStatus.ACTIVE, expiresAt, remainingTimeAtPause: null, lastPauseAt: null }
            });
            await prismaTx.auditLog.create({ data: { action: 'LICENSE_RESUMED_INDIVIDUAL', targetId: licenseId, actorId: adminId } });
        }
    });
  }

  static async pauseAll(adminId: string) {
      const active = await db.licenseKey.findMany({ 
          where: { activatedAt: { not: null }, status: { in: [LicenseStatus.ACTIVE, LicenseStatus.PAUSED] } } 
      });
      const now = new Date();
      for (const lic of active) {
          if (lic.pausedGlobal) continue;
          await db.$transaction(async (prismaTx) => {
              const data: any = { pausedGlobal: true, status: LicenseStatus.PAUSED };
              if (!lic.pausedIndividual) {
                  data.remainingTimeAtPause = BigInt(lic.expiresAt!.getTime() - now.getTime());
                  data.lastPauseAt = now;
              }
              const updated = await prismaTx.licenseKey.update({ where: { id: lic.id }, data });
              await prismaTx.auditLog.create({ data: { action: 'LICENSE_PAUSED_GLOBAL', targetId: updated.id, actorId: adminId } });
          });
      }
  }

  static async resumeAll(adminId: string) {
      const paused = await db.licenseKey.findMany({ where: { status: LicenseStatus.PAUSED, pausedGlobal: true } });
      for (const lic of paused) {
          await db.$transaction(async (prismaTx) => {
            await prismaTx.licenseKey.update({ where: { id: lic.id }, data: { pausedGlobal: false } });
            const updated = await prismaTx.licenseKey.findUnique({ where: { id: lic.id } });
            if (updated && !updated.pausedIndividual && !updated.pausedGlobal) {
              const expiresAt = new Date(Date.now() + Number(updated.remainingTimeAtPause || 0));
              await prismaTx.licenseKey.update({ where: { id: lic.id }, data: { status: LicenseStatus.ACTIVE, expiresAt, remainingTimeAtPause: null, lastPauseAt: null } });
              await prismaTx.auditLog.create({ data: { action: 'LICENSE_RESUMED_GLOBAL', targetId: lic.id, actorId: adminId } });
            }
          });
      }
  }

  static async revoke(licenseId: string, adminId: string) {
      await db.licenseKey.update({ where: { id: licenseId }, data: { status: LicenseStatus.REVOKED, revokedAt: new Date() } });
      await db.auditLog.create({ data: { action: 'LICENSE_REVOKED', targetId: licenseId, actorId: adminId } });
  }

  static async disable(licenseId: string, adminId: string) {
      await db.licenseKey.update({ where: { id: licenseId }, data: { status: LicenseStatus.INACTIVE } });
      await db.auditLog.create({ data: { action: 'LICENSE_DISABLED', targetId: licenseId, actorId: adminId } });
  }

  static async enable(licenseId: string, adminId: string) {
    const lic = await db.licenseKey.findUnique({ where: { id: licenseId } });
    if (!lic) return;
    const newStatus = (lic.expiresAt && new Date() > lic.expiresAt) ? LicenseStatus.EXPIRED : LicenseStatus.ACTIVE;
    await db.licenseKey.update({ where: { id: licenseId }, data: { status: newStatus } });
    await db.auditLog.create({ data: { action: 'LICENSE_ENABLED', targetId: licenseId, actorId: adminId } });
  }

  static async migrateLegacyLicense(licenseId: string, adminId?: string) {
    const license = await db.licenseKey.findUnique({ where: { id: licenseId } });
    if (!license) throw new Error('License not found');

    const legacyRegex = /^ZROK-[A-Z0-9]{3,8}-[A-Z0-9]{3,8}$/;
    if (!legacyRegex.test(license.keyIdentifier)) {
      throw new Error('License is not a valid legacy license or has already been migrated');
    }

    const allowedStatuses: LicenseStatus[] = [LicenseStatus.ACTIVE, LicenseStatus.PAUSED, LicenseStatus.EXPIRED];
    if (!allowedStatuses.includes(license.status)) {
      throw new Error(`License status ${license.status} is not eligible for migration`);
    }

    const oldKeyIdentifier = license.keyIdentifier;

    let attempts = 0;
    let newKey: string = '';
    let newFingerprint: string = '';
    let newHash: string = '';
    let newMasked: string = '';

    while (attempts < 5) {
      newKey = this.generateSecureKey();
      newFingerprint = this.computeFingerprint(newKey);
      
      const existing = await db.licenseKey.findUnique({ where: { keyIdentifier: newFingerprint } });
      if (!existing) {
        newHash = await bcrypt.hash(newKey, 10);
        newMasked = newKey.includes('-') && newKey.startsWith('ZROK-') ? `ZROK-${newKey.split('-')[1]}-*****` : `${newKey.substring(0, Math.min(4, newKey.length))}-****`;
        break;
      }
      attempts++;
    }

    if (attempts >= 5) {
      throw new Error('Failed to generate unique secure key after multiple attempts due to collision');
    }

    try {
      return await db.$transaction(async (prismaTx) => {
        const updateResult = await prismaTx.licenseKey.updateMany({
          where: {
            id: licenseId,
            keyIdentifier: oldKeyIdentifier,
            status: { in: [LicenseStatus.ACTIVE, LicenseStatus.PAUSED, LicenseStatus.EXPIRED] }
          },
          data: {
            keyIdentifier: newFingerprint,
            keyHash: newHash,
            maskedKey: newMasked
          }
        });

        if (updateResult.count === 0) {
          throw new Error('Concurrent modification or license state changed during migration');
        }

        await prismaTx.auditLog.create({
          data: {
            action: 'LICENSE_MIGRATED',
            targetId: licenseId,
            actorId: adminId,
            details: `Migrated legacy license to single key format (masked: ${newMasked})`
          }
        });

        return { keyIdentifier: newFingerprint, maskedKey: newMasked, key: newKey };
      });
    } catch (e: any) {
      if (e.code === 'P2002') {
        const target = e.meta?.target;
        const isKeyId = (Array.isArray(target) && target.includes('keyIdentifier')) || (typeof target === 'string' && target.includes('keyIdentifier'));
        if (isKeyId) {
          throw new Error('License key collision detected on keyIdentifier');
        }
      }
      throw e;
    }
  }

  static async rotateLicense(licenseId: string, adminId?: string) {
    const license = await db.licenseKey.findUnique({ where: { id: licenseId } });
    if (!license) throw new Error('License not found');

    const allowedStatuses: LicenseStatus[] = [LicenseStatus.ACTIVE, LicenseStatus.PAUSED, LicenseStatus.EXPIRED];
    if (!allowedStatuses.includes(license.status)) {
      throw new Error(`License status ${license.status} is not eligible for rotation`);
    }

    const oldKeyIdentifier = license.keyIdentifier;
    const oldStatus = license.status;

    let attempts = 0;
    let newKey: string = '';
    let newFingerprint: string = '';
    let newHash: string = '';
    let newMasked: string = '';

    while (attempts < 5) {
      newKey = this.generateSecureKey();
      newFingerprint = this.computeFingerprint(newKey);
      const existing = await db.licenseKey.findUnique({ where: { keyIdentifier: newFingerprint } });
      if (!existing) {
        newHash = await bcrypt.hash(newKey, 10);
        newMasked = newKey.includes('-') && newKey.startsWith('ZROK-') ? `ZROK-${newKey.split('-')[1]}-*****` : `${newKey.substring(0, Math.min(4, newKey.length))}-****`;
        break;
      }
      attempts++;
    }

    if (attempts >= 5) {
      throw new Error('Failed to generate unique secure key after multiple attempts during rotation');
    }

    try {
      return await db.$transaction(async (prismaTx) => {
        const updateResult = await prismaTx.licenseKey.updateMany({
          where: {
            id: licenseId,
            keyIdentifier: oldKeyIdentifier,
            status: oldStatus
          },
          data: {
            keyIdentifier: newFingerprint,
            keyHash: newHash,
            maskedKey: newMasked
          }
        });

        if (updateResult.count === 0) {
          throw new Error('Concurrent modification or license state changed during rotation');
        }

        await prismaTx.auditLog.create({
          data: {
            action: 'LICENSE_ROTATED',
            targetId: licenseId,
            actorId: adminId,
            details: `Rotated license credentials (masked: ${newMasked})`
          }
        });

        return { keyIdentifier: newFingerprint, maskedKey: newMasked, key: newKey };
      });
    } catch (e: any) {
      if (e.code === 'P2002') {
        const target = e.meta?.target;
        const isKeyId = (Array.isArray(target) && target.includes('keyIdentifier')) || (typeof target === 'string' && target.includes('keyIdentifier'));
        if (isKeyId) {
          throw new Error('License key collision detected during rotation');
        }
      }
      throw e;
    }
  }
}
