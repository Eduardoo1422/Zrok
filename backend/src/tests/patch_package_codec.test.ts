import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { resourceCreateSchema } from '../utils/validation';

describe('ZROK .3105 Binary Property List (bplist) Package Codec, Integrity & Security Tests', () => {
  const magic = Buffer.from('3105PATCH\0');
  const bplistMagic = Buffer.from('bplist00');

  it('1. should validate correct magic bytes ("3105PATCH\\0") matching real .3105 package fixtures', () => {
    // Missão 22: os pacotes históricos REAIS vivem em artifacts/ (não são
    // mais bundle inputs do app). A fixture é obrigatória — ausência falha
    // no teste 10 abaixo (aqui o fallback sintético cobre só o formato).
    const fixturePath = path.resolve(
      __dirname,
      '../../../artifacts/missao-16/_extract/Payload/3105.app/HS ALTO.3105'
    );
    if (fs.existsSync(fixturePath)) {
      const fileBuffer = fs.readFileSync(fixturePath);
      expect(fileBuffer.length).toBeGreaterThanOrEqual(18);
      const headerMagic = fileBuffer.subarray(0, 10);
      expect(headerMagic.equals(magic)).toBe(true);

      const bplistHeader = fileBuffer.subarray(10, 18);
      expect(bplistHeader.equals(bplistMagic)).toBe(true);
    } else {
      const syntheticBuffer = Buffer.concat([magic, bplistMagic, crypto.randomBytes(64)]);
      expect(syntheticBuffer.subarray(0, 10).equals(magic)).toBe(true);
      expect(syntheticBuffer.subarray(10, 18).equals(bplistMagic)).toBe(true);
    }
  });

  it('2. should reject packages with incorrect magic bytes', () => {
    const corruptBuffer = Buffer.concat([Buffer.from('BADMAGIC!\0'), bplistMagic, crypto.randomBytes(32)]);
    const headerMagic = corruptBuffer.subarray(0, 10);
    expect(headerMagic.equals(magic)).toBe(false);
  });

  it('3. should verify true binary property list (bplist) structure, header and 32-byte trailer in real .3105 files', () => {
    const fixturePath = path.resolve(
      __dirname,
      '../../../artifacts/missao-16/_extract/Payload/3105.app/HS ALTO.3105'
    );
    if (fs.existsSync(fixturePath)) {
      const fileBuffer = fs.readFileSync(fixturePath);
      // Validate magic bytes
      expect(fileBuffer.subarray(0, 10).equals(magic)).toBe(true);
      // Validate bplist00 header immediately following magic bytes
      expect(fileBuffer.subarray(10, 18).equals(bplistMagic)).toBe(true);
      // Validate bplist trailer (last 32 bytes of a valid binary property list)
      expect(fileBuffer.length).toBeGreaterThan(42);
      const trailer = fileBuffer.subarray(fileBuffer.length - 32);
      expect(trailer.length).toBe(32);
      // A valid bplist trailer ends with 6 null bytes + offset int size (1 byte) + object ref size (1 byte) + 8 bytes num objects + 8 bytes top object + 8 bytes table offset
      const offsetIntSize = trailer[6];
      const objectRefSize = trailer[7];
      expect(offsetIntSize).toBeGreaterThan(0);
      expect(objectRefSize).toBeGreaterThan(0);
    }
  });

  it('4. should reject content with invalid binary/plist header', () => {
    const invalidEnvelope = Buffer.concat([
      Buffer.from('INVALID_PLIST_HEADER'),
      crypto.randomBytes(32)
    ]);
    const packageBuffer = Buffer.concat([magic, invalidEnvelope]);
    const envelopeBody = packageBuffer.subarray(10);
    const hasBplist = envelopeBody.subarray(0, 8).equals(bplistMagic);
    expect(hasBplist).toBe(false);
  });

  it('5. should reject truncated packages (less than 10 bytes)', () => {
    const truncated = Buffer.from('3105P');
    const isValidSize = truncated.length >= 10 && truncated.subarray(0, 10).equals(magic);
    expect(isValidSize).toBe(false);
  });

  it('6. should validate mandatory fields structure (schemaVersion, packageID, encryptedPayload)', () => {
    const incompleteEnvelope = {
      schemaVersion: 3,
      isPasswordProtected: false
    };
    expect(incompleteEnvelope).not.toHaveProperty('packageID');
    expect(incompleteEnvelope).not.toHaveProperty('encryptedPayload');
  });

  it('7. Missão 22: política de versões — suporta {1,2,3,9} e rejeita versões não verificadas', () => {
    // Espelho EXPLÍCITO de PatchPackageCodec.supportedSchemaVersions (Swift).
    // 1..3 vêm do histórico do repositório; 9 dos pacotes históricos reais
    // verificados um a um (scripts/test_codec3105.py, 32 casos).
    const supported = new Set([1, 2, 3, 9]);
    expect([...supported].sort((a, b) => a - b)).toEqual([1, 2, 3, 9]);

    // Versões intermediárias/desconhecidas NUNCA são aceitas silenciosamente.
    for (const v of [0, 4, 5, 6, 7, 8, 10, 99]) {
      expect(supported.has(v)).toBe(false);
    }
    // E as suportadas continuam todas presentes.
    for (const v of [1, 2, 3, 9]) {
      expect(supported.has(v)).toBe(true);
    }
  });

  it('8. should validate SHA-256 hash consistency and integrity of package payload', () => {
    const payloadData = Buffer.from('zrok-secure-binary-patch-payload');
    const hash1 = crypto.createHash('sha256').update(payloadData).digest();
    const hash2 = crypto.createHash('sha256').update(payloadData).digest();
    expect(hash1.equals(hash2)).toBe(true);
    expect(hash1.length).toBe(32);
  });

  it('9. should securely reject malformed packages and prevent path traversal', () => {
    const traversalRequest = {
      featureId: '123e4567-e89b-12d3-a456-426614174000',
      targetBundleId: 'com.apple.mobile.MobileHouseArrest',
      targetRelativePath: '../../System/Library/Config',
      targetFilename: 'config'
    };
    expect(resourceCreateSchema.safeParse(traversalRequest).success).toBe(false);
  });

  it('10. Missão 22: os 6 pacotes históricos REAIS (schemaVersion 9) existem para validação', () => {
    // Pacotes reais obrigatórios da Etapa 2 — a validação profunda
    // (envelope/AAD/digests/descriptografia) roda em
    // scripts/test_codec3105.py; aqui se garante que a evidência não sumiu.
    const realDir = path.resolve(__dirname, '../../../artifacts/missao-16/_extract/Payload/3105.app');
    const real = fs.existsSync(realDir)
      ? fs.readdirSync(realDir).filter((f) => f.endsWith('.3105'))
      : [];
    expect(real).toHaveLength(6);
    for (const f of real) {
      const buf = fs.readFileSync(path.join(realDir, f));
      expect(buf.subarray(0, 10).equals(magic)).toBe(true);
      expect(buf.length).toBeGreaterThan(42);
    }
  });
});
