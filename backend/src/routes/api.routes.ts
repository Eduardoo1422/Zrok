import { Router } from 'express';
import { AuthController, LicenseController, FeatureController, ResourceClientController } from '../controllers/api.controller';
import { AdminLicenseController, AdminCategoryController, AdminFeatureController, AdminResourceController, ResourceDownloadController, AdminConfigController } from '../controllers/admin.controller';
import { authMiddleware } from '../middleware/auth';
import { adminMiddleware } from '../middleware/admin';
import { validateRateLimiter, adminRateLimiter, loginRateLimiter, deviceSyncRateLimiter, clientDownloadRateLimiter } from '../middleware/rateLimit';

const router = Router();

// Auth (rate limit explícito: endpoint público sensível a brute force)
router.post('/auth/login', loginRateLimiter, AuthController.login);

// Public / Protected / Client
router.post('/license/validate', validateRateLimiter, LicenseController.validate);
router.post('/license/register-username', validateRateLimiter, LicenseController.registerUsername);
router.get('/bootstrap', FeatureController.bootstrap);
router.get('/config/published', AdminConfigController.getPublished);
router.post('/device/sync-status', deviceSyncRateLimiter, AdminConfigController.syncStatus);
router.post('/client/resource/:id/download', clientDownloadRateLimiter, ResourceClientController.download);

// Admin Routes
router.use(authMiddleware, adminMiddleware, adminRateLimiter);

router.post('/admin/license', AdminLicenseController.create);
router.post('/admin/license/check-availability', AdminLicenseController.checkAvailability);
router.post('/admin/license/:id/migrate', AdminLicenseController.migrate);
router.post('/admin/license/:id/rotate', AdminLicenseController.rotate);
router.post('/admin/category', AdminCategoryController.create);
router.get('/admin/category', AdminCategoryController.list);
router.put('/admin/category/:id', AdminCategoryController.update);
router.post('/admin/feature', AdminFeatureController.create);
router.get('/admin/feature', AdminFeatureController.list);
router.get('/admin/feature/:id', AdminFeatureController.get);
router.put('/admin/feature/:id', AdminFeatureController.update);
router.delete('/admin/feature/:id', AdminFeatureController.delete);
router.post('/admin/feature/:id/restore', AdminFeatureController.restore);
router.post('/admin/patch/:featureId/publish', AdminFeatureController.publish);
router.post('/admin/patch/:featureId/unpublish', AdminFeatureController.unpublish);
router.post('/admin/resource', AdminResourceController.upload);
router.post('/admin/resource/:id/version', AdminResourceController.addVersion);
router.get('/admin/resource', AdminResourceController.list);
router.get('/admin/resource/:id', AdminResourceController.get);

// Config endpoints
router.get('/admin/config', AdminConfigController.get);
router.put('/admin/config/draft', AdminConfigController.updateDraft);
router.post('/admin/config/publish', AdminConfigController.publish);

// Download endpoint (protected by auth + admin via router.use above)
router.get('/admin/resource/:id/download', ResourceDownloadController.download);

export default router;
