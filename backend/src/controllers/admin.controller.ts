import { Request, Response } from 'express';
import path from 'path';
import crypto from 'crypto';
import { LicenseService } from '../services/license.service';
import { CategoryService, FeatureService, ResourceService, StorageService, ConfigService } from '../services/data.service';
import { licenseCreateSchema, categoryCreateSchema, categoryUpdateSchema, featureCreateSchema, featureUpdateSchema, resourceCreateSchema, resourceVersionSchema, appConfigSchema, deviceSyncStatusSchema } from '../utils/validation';
import multer from 'multer';

// Extend Request type to include file
interface MulterRequest extends Request {
    file?: Express.Multer.File;
}

// Parse MAX_UPLOAD_SIZE safely with fallback
const parseMaxUploadSize = (): number => {
    const raw = process.env.MAX_UPLOAD_SIZE;
    if (!raw) return 10 * 1024 * 1024; // 10MB default
    const parsed = parseInt(raw, 10);
    if (isNaN(parsed) || parsed <= 0) return 10 * 1024 * 1024; // fallback
    return parsed;
};

const upload = multer({ 
    storage: multer.memoryStorage(),
    limits: { fileSize: parseMaxUploadSize() }
}).single('file');

export const AdminLicenseController = {
  create: async (req: Request, res: Response) => {
    try {
      const validated = licenseCreateSchema.parse(req.body);
      const result = await LicenseService.createLicense(validated.days, validated.maxDevices, validated.notes, (req as any).user.userId, validated.customKey);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  },
  checkAvailability: async (req: Request, res: Response) => {
    try {
      const { key } = req.body;
      if (!key) return res.status(400).json({ error: 'Key is required' });
      const available = await LicenseService.checkKeyAvailability(key);
      res.json({ available });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  },
  migrate: async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const result = await LicenseService.migrateLegacyLicense(id, (req as any).user?.userId);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  },
  rotate: async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const result = await LicenseService.rotateLicense(id, (req as any).user?.userId);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
};

export const AdminCategoryController = {
  create: async (req: Request, res: Response) => {
    try {
      const validated = categoryCreateSchema.parse(req.body);
      const result = await CategoryService.create(validated);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  },
  list: async (req: Request, res: Response) => {
    const categories = await CategoryService.getAll();
    res.json(categories);
  },
  // Missão 17.1: partial update. Disabling a category now propagates to the
  // published iOS catalog (CategoryService.update -> ConfigService.syncCategoryAvailability).
  update: async (req: Request, res: Response) => {
    try {
      const validated = categoryUpdateSchema.parse(req.body);
      if (!Object.keys(validated).length) {
        return res.status(400).json({ error: 'Nothing to update' });
      }
      const result = await CategoryService.update(req.params.id, validated);
      res.json(result);
    } catch (e: any) {
      res.status(e.status || 400).json({ error: e.message });
    }
  }
};

export const AdminFeatureController = {
  create: async (req: Request, res: Response) => {
    try {
      const validated = featureCreateSchema.parse(req.body);
      const result = await FeatureService.create(validated);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  },
  list: async (req: Request, res: Response) => {
    try {
      const features = await FeatureService.listForAdmin();
      res.json({ features });
    } catch (e: any) {
      res.status(500).json({ error: 'Internal error listing features' });
    }
  },
  get: async (req: Request, res: Response) => {
    try {
      const feature = await FeatureService.getDetail(req.params.id);
      if (!feature) {
        return res.status(404).json({ error: 'Feature not found' });
      }
      res.json(feature);
    } catch (e: any) {
      res.status(500).json({ error: 'Internal error loading feature' });
    }
  },
  update: async (req: Request, res: Response) => {
    try {
      // Whitelisted fields only (rename, description, icon, category,
      // availability, status) — `id` and `deletedAt` can't be forged here.
      const validated = featureUpdateSchema.parse(req.body);
      const result = await FeatureService.update(req.params.id, validated);
      res.json(result);
    } catch (e: any) {
      res.status(e.status || 400).json({ error: e.message });
    }
  },
  delete: async (req: Request, res: Response) => {
    try {
      // Safe removal: flags the patch as removed, unpublishes it from the
      // iOS catalog and preserves resources/versions/files (restorable).
      const result = await FeatureService.delete(req.params.id);
      res.json(result);
    } catch (e: any) {
      res.status(e.status || 400).json({ error: e.message });
    }
  },
  restore: async (req: Request, res: Response) => {
    try {
      const result = await FeatureService.restore(req.params.id);
      res.json(result);
    } catch (e: any) {
      res.status(e.status || 400).json({ error: e.message });
    }
  },
  /**
   * Publish a patch into the iOS catalog (AppConfig draft+published):
   * upserts an element permanently linked to the patch's newest resource
   * (id + resourceId = Resource.id, type "action", version mirrored) and
   * bumps publishedVersion so devices re-sync.
   */
  publish: async (req: Request, res: Response) => {
    try {
      const feature = await FeatureService.getDetail(req.params.featureId);
      if (!feature) {
        return res.status(404).json({ error: 'Feature not found' });
      }
      if (feature.deletedAt) {
        return res.status(409).json({ error: 'Feature is removed — restore it before publishing' });
      }
      if (!feature.resources || feature.resources.length === 0) {
        return res.status(409).json({ error: 'Feature has no .3105 resource — upload a package first' });
      }

      // Newest resource = the one whose latest version is the most recent
      // (guards against duplicate resources created by the legacy upload flow).
      let resource: any = null;
      let newest = -1;
      for (const r of feature.resources) {
        const ts = r.versions && r.versions[0] ? new Date(r.versions[0].createdAt).getTime() : 0;
        if (ts >= newest) { newest = ts; resource = r; }
      }
      const latestVersion = resource.versions && resource.versions[0];
      if (!latestVersion) {
        // Never publish a patch the devices could not download: the chosen
        // resource must already have at least one stored version.
        return res.status(409).json({
          error: 'Feature has no stored .3105 version — upload a package before publishing'
        });
      }
      const version = latestVersion.version;

      // Storage + integrity verification BEFORE the catalog changes: the
      // published element must point at a file that really exists and whose
      // SHA-256 matches the registered hash (a missing/corrupt file would
      // otherwise surface as a broken patch on every device).
      let storedSha256: string;
      try {
        // Missão 25: a verificação passa pelo driver ativo (local ou Supabase)
        // em vez de caminho físico — o mesmo contrato de mensagens.
        if (!(await StorageService.fileExists(latestVersion.storageKey))) {
          console.error(`[admin] publish blocked: stored file missing for feature=${feature.id} resource=${resource.id} version=${version} storageKey=${latestVersion.storageKey}`);
          return res.status(500).json({
            error: 'Stored package file is missing for the latest version — re-upload the .3105 before publishing'
          });
        }
        const fileBuffer = await StorageService.getFileBuffer(latestVersion.storageKey);
        storedSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
        if (storedSha256 !== latestVersion.sha256) {
          console.error(`[admin] publish blocked: SHA-256 mismatch for feature=${feature.id} resource=${resource.id} version=${version} expected=${latestVersion.sha256} actual=${storedSha256}`);
          return res.status(500).json({
            error: 'Stored package failed integrity verification (SHA-256 mismatch) — re-upload the .3105 before publishing'
          });
        }
      } catch (e: any) {
        if (String(e?.message).includes('File not found')) {
          // "File not found" significa que os bytes sumiram — reportado
          // explicitamente para o operador regravar, em vez de uma falha
          // genérica de verificação.
          console.error(`[admin] publish blocked: stored file missing for feature=${feature.id} resource=${resource.id} version=${version} storageKey=${latestVersion.storageKey} err=${e?.message}`);
          return res.status(500).json({
            error: 'Stored package file is missing for the latest version — re-upload the .3105 before publishing'
          });
        }
        console.error('[admin] publish storage verification failed:', e?.message);
        return res.status(500).json({ error: 'Could not verify the stored package file' });
      }

      const tabId = typeof req.body?.tabId === 'string' ? req.body.tabId : undefined;
      const config = await ConfigService.publishPatchElement({
        feature,
        resource,
        version,
        sha256: storedSha256,
        targetBundleId: latestVersion.targetBundleId || undefined,
        tabId
      });
      res.json({
        published: true,
        featureId: feature.id,
        resourceId: resource.id,
        version,
        sha256: storedSha256,
        publishedVersion: config.publishedVersion
      });
    } catch (e: any) {
      res.status(e.status || 500).json({ error: e.message || 'Internal error publishing patch' });
    }
  },

  /**
   * Despublica o patch do catálogo (Missão 17.9): remove TODOS os elementos
   * vinculados às resources desta feature do draft E do published,
   * reaproveitando ConfigService.removePatchElements — o mesmo caminho do
   * safe-remove, já coberto pelos testes. A versão publicada é incrementada
   * para os devices re-sincronizarem. Não apaga arquivo, resource, version
   * nem arquiva a feature: apenas tira do catálogo.
   */
  unpublish: async (req: Request, res: Response) => {
    try {
      const feature = await FeatureService.getDetail(req.params.featureId);
      if (!feature) {
        return res.status(404).json({ error: 'Feature not found' });
      }
      const resourceIds: string[] = (feature.resources || []).map((r: any) => r.id);
      if (resourceIds.length === 0) {
        return res.status(409).json({ error: 'Feature has no .3105 resource — nothing to unpublish' });
      }

      const removed = await ConfigService.removePatchElements(resourceIds);
      const config = await ConfigService.getConfig();
      res.json({
        unpublished: removed > 0,
        featureId: feature.id,
        removed,
        publishedVersion: config.publishedVersion
      });
    } catch (e: any) {
      res.status(e.status || 500).json({ error: e.message || 'Internal error unpublishing patch' });
    }
  }
};

export const AdminResourceController = {
    upload: (req: MulterRequest, res: Response) => {
        upload(req, res, async (err: any) => {
            if (err) return res.status(400).json({ error: err.message });
            if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

            try {
                const validated = resourceCreateSchema.parse(req.body);
                
                if (!(await FeatureService.exists(validated.featureId))) {
                    return res.status(404).json({ error: 'Feature not found' });
                }

                // Missão 17: magic bytes validados SEMPRE — antes a checagem
                // só rodava para nomes terminados em .3105, e um .bin/.zip
                // passava direto para o storage.
                const magic = Buffer.from('3105PATCH\0');
                if (req.file.buffer.length < 10 || !req.file.buffer.subarray(0, 10).equals(magic)) {
                    return res.status(400).json({ error: 'Invalid .3105 package: header magic bytes verification failed' });
                }

                const { storageKey, sha256 } = await StorageService.saveFile(req.file.buffer);
                
                // `targetFilename` is the destination filename inside the target
                // bundle and is distinct from the uploaded `filename` (the
                // original name as received). Default to the uploaded file's
                // basename when the client omits it; the controller always
                // forwards an explicit value to ResourceService.
                const targetFilename = validated.targetFilename ?? path.basename(req.file.originalname);
                
                try {
                    const resource = await ResourceService.create({
                        featureId: validated.featureId,
                        filename: req.file.originalname,
                        mimeType: req.file.mimetype,
                        fileSize: req.file.size,
                        sha256,
                        targetBundleId: validated.targetBundleId,
                        targetRelativePath: validated.targetRelativePath,
                        targetFilename,
                        storageKey
                    });
                    
                    res.json(resource);
                } catch (dbError: any) {
                    // Rollback: clean up file since DB failed
                    await StorageService.deleteFile(storageKey).catch(() => {});
                    throw dbError;
                }
            } catch (e: any) {
                res.status(400).json({ error: e.message });
            }
        });
    },
    list: async (req: Request, res: Response) => {
        try {
            const resources = await ResourceService.list();
            res.json({ resources });
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    },
    get: async (req: Request, res: Response) => {
        try {
            const resource = await ResourceService.getResourceWithVersions(req.params.id);
            if (!resource) {
                return res.status(404).json({ error: 'Resource not found' });
            }
            res.json(resource);
        } catch (e: any) {
            res.status(400).json({ error: e.message });
        }
    },
    addVersion: (req: MulterRequest, res: Response) => {
        upload(req, res, async (err: any) => {
            if (err) return res.status(400).json({ error: err.message });
            if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

            // Validate optional metadata with the exact same path-security
            // rules as the original upload BEFORE touching storage, so a
            // rejected payload never writes a file to disk.
            let validated;
            try {
                validated = resourceVersionSchema.parse(req.body);
            } catch (e: any) {
                return res.status(400).json({ error: e.message });
            }

            const resourceId = req.params.id;
            let storageKey: string | undefined;
            try {
                const resource = await ResourceService.getById(resourceId);
                if (!resource) {
                    return res.status(404).json({ error: 'Resource not found' });
                }

                // Missão 17: magic bytes validados SEMPRE — antes a checagem
                // só rodava para nomes terminados em .3105, e um .bin/.zip
                // passava direto para o storage.
                const magic = Buffer.from('3105PATCH\0');
                if (req.file.buffer.length < 10 || !req.file.buffer.subarray(0, 10).equals(magic)) {
                    return res.status(400).json({ error: 'Invalid .3105 package: header magic bytes verification failed' });
                }

                const saved = await StorageService.saveFile(req.file.buffer);
                storageKey = saved.storageKey;

                try {
                    const newVersion = await ResourceService.createVersion(resourceId, {
                        filename: req.file.originalname,
                        mimeType: req.file.mimetype,
                        storageKey: saved.storageKey,
                        fileSize: req.file.size,
                        sha256: saved.sha256,
                        targetBundleId: validated.targetBundleId,
                        targetRelativePath: validated.targetRelativePath,
                        targetFilename: validated.targetFilename,
                        releaseNotes: validated.releaseNotes,
                        version: validated.version
                    });
                    return res.json(newVersion);
                } catch (dbError: any) {
                    // Rollback: the file was written but the version was not
                    // persisted — remove it so storage never keeps orphans.
                    await StorageService.deleteFile(storageKey).catch(() => {});
                    if (dbError?.message === 'Resource not found') {
                        return res.status(404).json({ error: dbError.message });
                    }
                    if (typeof dbError?.message === 'string' && dbError.message.startsWith('Version already exists')) {
                        return res.status(409).json({ error: dbError.message });
                    }
                    // Unique constraint (resourceId, version) hit by a
                    // concurrent upload that passed the pre-check: same
                    // semantics as an explicit duplicate label.
                    if (dbError?.code === 'P2002') {
                        return res.status(409).json({
                            error: validated.version
                                ? `Version already exists: ${validated.version}`
                                : 'Version already exists: concurrent upload conflict — retry'
                        });
                    }
                    throw dbError;
                }
            } catch (e: any) {
                // Unexpected failure: never leak internals (consistent with
                // the typed INTERNAL_ERROR contract of the license API).
                console.error('[admin] addVersion failed:', e?.message);
                res.status(500).json({ error: 'Internal error while creating resource version' });
            }
        });
    }
};

// Add download controller (protected by auth + admin middleware at route level)
export const ResourceDownloadController = {
    download: async (req: Request, res: Response) => {
        try {
            const resource = await ResourceService.getResourceWithLatestVersion(req.params.id);
            if (!resource) {
                return res.status(404).json({ error: 'Resource not found' });
            }

            const version = resource.versions?.[0];
            if (!version || !version.storageKey) {
                return res.status(404).json({ error: 'Resource has no downloadable version' });
            }

            // Determine filename for download - use targetFilename, not client-provided original name
            const downloadName = version.targetFilename || 'download';

            // Missão 25: driver remoto não tem caminho físico — os bytes são
            // lidos pelo driver ativo e enviados com o mesmo disposition.
            if (StorageService.supportsFilePath()) {
                const filePath = StorageService.getFilePath(version.storageKey);
                res.download(filePath, downloadName, (err) => {
                    if (err) {
                        console.error('Download error:', err);
                        res.status(500).json({ error: 'Download failed' });
                    }
                });
            } else {
                const fileBuffer = await StorageService.getFileBuffer(version.storageKey);
                res.setHeader('Content-Type', 'application/octet-stream');
                res.setHeader('Content-Disposition', `attachment; filename="${downloadName.replace(/["\\]/g, '')}"`);
                res.send(fileBuffer);
            }
        } catch (e: any) {
            if (e.message.includes('not found') || e.message.includes('Invalid')) {
                return res.status(404).json({ error: e.message });
            }
            res.status(400).json({ error: e.message });
        }
    }
};

export const AdminConfigController = {
    get: async (req: Request, res: Response) => {
        try {
            const config = await ConfigService.getConfig();
            res.json(config);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    },
    updateDraft: async (req: Request, res: Response) => {
        try {
            const validated = appConfigSchema.parse(req.body);
            const updated = await ConfigService.saveDraft(validated);
            res.json(updated);
        } catch (e: any) {
            res.status(400).json({ error: e.message });
        }
    },
    publish: async (req: Request, res: Response) => {
        try {
            const updated = await ConfigService.publish();
            res.json(updated);
        } catch (e: any) {
            res.status(400).json({ error: e.message });
        }
    },
    getPublished: async (req: Request, res: Response) => {
        try {
            // Missão 21, Etapa 4: resposta derivada da fonte real (banco +
            // storage), sem placeholders e sem elementos não confirmados.
            const catalog = await ConfigService.getPublishedCatalog();
            res.json(catalog);
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    },
    syncStatus: async (req: Request, res: Response) => {
        try {
            const validated = deviceSyncStatusSchema.parse(req.body);
            const updated = await ConfigService.recordDeviceSync({
                deviceIdentifier: validated.deviceIdentifier,
                platform: validated.platform,
                appVersion: validated.appVersion,
                syncedVersion: validated.syncedVersion,
                syncStatus: validated.syncStatus
            });
            res.json({ success: true, devices: updated.devices });
        } catch (e: any) {
            res.status(400).json({ error: e.message });
        }
    }
};
