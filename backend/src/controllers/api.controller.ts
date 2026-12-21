import { Request, Response } from 'express';
import { AuthService } from '../services/core.service';
import { LicenseService } from '../services/license.service';
import { LicenseError } from '../utils/licenseErrors';
import { FeatureService, StorageService, ConfigService } from '../services/data.service';
import { db } from '../db';
import crypto from 'crypto';

export const AuthController = {
  login: async (req: Request, res: Response) => {
    try {
      const { username, password } = req.body;
      const result = await AuthService.login(username, password);
      res.json(result);
    } catch (e: any) {
      res.status(401).json({ error: e.message });
    }
  }
};

export const LicenseController = {
  validate: async (req: Request, res: Response) => {
    try {
      const { key, deviceIdentifier } = req.body ?? {};
      if (typeof key !== 'string' || !key.trim() || typeof deviceIdentifier !== 'string' || !deviceIdentifier.trim()) {
        const err = new LicenseError('INVALID_REQUEST', 'key and deviceIdentifier are required');
        return res.status(LicenseError.httpStatus(err.code)).json(err.toJSON());
      }
      const ip = req.ip || (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress;
      const result = await LicenseService.validateLicense(key, deviceIdentifier, ip);
      res.json(result);
    } catch (e: any) {
      // Typed license errors carry a stable `code` the iOS client keys off of
      // (never the human-readable message). Anything else is an unexpected
      // server failure and must never be reported as a license rejection.
      if (e instanceof LicenseError) {
        res.status(LicenseError.httpStatus(e.code)).json(e.toJSON());
      } else {
        console.error('[license/validate] unexpected error:', e);
        res.status(500).json({ error: 'Internal error', code: 'INTERNAL_ERROR' });
      }
    }
  },

  registerUsername: async (req: Request, res: Response) => {
    try {
      const { licenseId, username, deviceIdentifier, usernameToken } = req.body;
      const result = await LicenseService.registerUsername(licenseId, username, deviceIdentifier, usernameToken);
      res.json(result);
    } catch (e: any) {
      // Missão 19.3 — só mensagens de negócio estáveis do serviço chegam ao
      // cliente; falhas inesperadas (Prisma, I/O, config) viram 500 tipado
      // sem vazar consultas, caminhos internos ou stack traces.
      if (e instanceof LicenseError) {
        return res.status(LicenseError.httpStatus(e.code)).json(e.toJSON());
      }
      if (e instanceof Error && KNOWN_REGISTER_ERRORS.has(e.message)) {
        return res.status(400).json({ error: e.message });
      }
      console.error('[register-username] unexpected error:', e);
      res.status(500).json({ error: 'Internal error', code: 'INTERNAL_ERROR' });
    }
  }
};

/**
 * Missão 19.3 — whitelist de mensagens de negócio emitidas por
 * LicenseService.registerUsername(). Qualquer outro erro é inesperado e NÃO
 * pode ser repassado cru ao cliente (um erro Prisma, por exemplo, contém o
 * modelo/campos do banco em `message`).
 */
const KNOWN_REGISTER_ERRORS = new Set<string>([
  'Invalid username length',
  'Missing username registration token',
  'Invalid or expired username registration token',
  'Username registration token already used',
  'Username registration token expired',
  'Token does not match license or device',
  'License not found',
  'License is not active',
  'Username already registered',
  'Device not authorized for this license',
  'Username already taken',
]);

export const FeatureController = {
  bootstrap: async (req: Request, res: Response) => {
    try {
      // Missão 28: o catálogo público só inclui features com recurso
      // verdadeiramente disponível (arquivo legível + tamanho + SHA-256
      // conferidos) — "habilitada" sozinha não basta. A verificação é a
      // mesma do catálogo publicado (verifyVersionIntegrity), sem regra
      // duplicada no controller.
      const features = await FeatureService.getAvailableForBootstrap();
      // Missão 17: endpoint público — não expor o caminho interno de
      // armazenamento (storageKey). O app iOS consome o catálogo publicado
      // via /config/published; o painel só precisa de metadados.
      const sanitize = (f: any) => ({
        ...f,
        resources: (f.resources || []).map((r: any) => {
          const { storageKey: _omit, versions, ...rest } = r;
          return {
            ...rest,
            versions: (versions || []).map(({ storageKey: _vOmit, ...v }: any) => v),
          };
        }),
      });
      res.json({ features: features.map(sanitize) });
    } catch (e: any) {
      res.status(500).json({ error: 'Internal error' });
    }
  }
};

export const ResourceClientController = {
  download: async (req: Request, res: Response) => {
    try {
      const { key, deviceIdentifier } = req.body;
      if (!key || !deviceIdentifier) {
        return res.status(401).json({ error: 'License validation credentials required' });
      }

      // Validate active license and device association
      const ip = req.ip || (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress;
      await LicenseService.validateLicense(key, deviceIdentifier, ip);

      const resource = await db.resource.findUnique({
        where: { id: req.params.id },
        include: {
          feature: { include: { category: true } },
          // ALL versions: the download must serve the PUBLISHED version
          // (element.version), not blindly the newest upload — otherwise a
          // new version published without re-publish would break the
          // catalog's SHA-256 (Missão 20.6 P1 / Missão 21 §5).
          versions: { orderBy: { createdAt: 'desc' } }
        }
      });

      // deletedAt: an archived patch must never be downloadable by direct id
      // (Missão 17 — defense in depth alongside the update guard).
      if (!resource || resource.feature.deletedAt || !resource.feature.enabled || !resource.feature.category.enabled) {
        return res.status(404).json({ error: 'Resource not found or feature disabled' });
      }

      // Operational state gate (Missão 14): a patch in development (RED) is
      // not released for execution — explicit refusal instead of serving a
      // package the operator has not approved. YELLOW (Em manutenção) stays
      // downloadable with a warning shown by the UI.
      if (resource.feature.status === 'RED') {
        return res.status(409).json({ error: 'Patch is under development and not released yet', code: 'PATCH_IN_DEVELOPMENT' });
      }

      // Publicação é pré-requisito de download (Missão 21, Etapa 5): um
      // recurso cadastrado mas NÃO publicado no catálogo não é baixável
      // por id (fecha o gap P3 da Missão 20.6).
      const publishedElement = await ConfigService.findPublishedElement(resource.id);
      if (!publishedElement) {
        return res.status(404).json({ error: 'Patch not published — unavailable for download', code: 'PATCH_NOT_PUBLISHED' });
      }

      // Serve exatamente a VERSÃO publicada (a que o catálogo anunciou),
      // não a versão mais nova do storage.
      const version = publishedElement.version
        ? resource.versions.find((v: any) => v.version === publishedElement.version)
        : undefined;
      if (!version || !version.storageKey) {
        return res.status(404).json({ error: 'Published resource version not found', code: 'PATCH_VERSION_NOT_FOUND' });
      }

      // Verify storage integrity (SHA256). Reading the stored bytes can also
      // fail (missing file / invalid key / storage offline) and MUST NOT fall
      // into the generic outer catch, which used to report it as a misleading
      // 401 — a missing package is a storage problem (500 STORAGE_ERROR), not
      // an auth one. Missão 25: a leitura passa pelo driver ativo (local ou
      // Supabase), sem depender de caminho físico.
      let fileBuffer: Buffer;
      try {
        fileBuffer = await StorageService.getFileBuffer(version.storageKey);
      } catch (readError: any) {
        console.error(`[download] stored file unreadable: resource=${req.params.id} version=${version.version} key=${version.storageKey} err=${readError?.message}`);
        return res.status(500).json({ error: 'Stored package file is missing or unreadable', code: 'STORAGE_ERROR' });
      }
      const computedHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
      if (computedHash !== version.sha256) {
        console.error(`[download] integrity failure: resource=${req.params.id} version=${version.version} expected=${version.sha256} actual=${computedHash}`);
        return res.status(500).json({ error: 'Stored resource integrity validation failed', code: 'INTEGRITY_ERROR' });
      }

      const downloadName = version.targetFilename || resource.filename;

      // Best-effort audit trail: records that a device is actively using
      // this patch. Safe removal reports recent downloads as evidence of
      // active use. A logging failure must never block the download.
      db.auditLog.create({
        data: { action: 'RESOURCE_DOWNLOADED', targetId: resource.id, details: `version ${version.version}` }
      }).catch(() => {});

      // Missão 25: driver local continua usando res.download(caminho); com
      // driver remoto (Supabase) não existe caminho físico — os bytes já
      // lidos são enviados com o mesmo Content-Disposition.
      if (StorageService.supportsFilePath()) {
        res.download(StorageService.getFilePath(version.storageKey), downloadName);
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${downloadName.replace(/["\\]/g, '')}"`);
        res.send(fileBuffer);
      }
    } catch (e: any) {
      // Missão 17 — contrato tipado: erros de licença devem carregar o `code`
      // (ex.: LICENSE_REVOKED) para o iOS invalidar a sessão local. O 401
      // genérico caía no `default` do app e mantinha a sessão viva.
      if (e instanceof LicenseError) {
        return res.status(LicenseError.httpStatus(e.code)).json(e.toJSON());
      }
      // Missão 19.3 — qualquer outra falha é inesperada (Prisma, storage, I/O)
      // e NUNCA deve vazar mensagem interna nem ser reportada como 401:
      // 500 tipado sem stack trace; o iOS trata 5xx como temporário
      // (preserva a sessão) conforme o contrato em licenseErrors.ts.
      console.error('[download] unexpected error:', e);
      res.status(500).json({ error: 'Internal error', code: 'INTERNAL_ERROR' });
    }
  }
};
