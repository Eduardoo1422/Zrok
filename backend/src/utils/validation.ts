import { z } from 'zod';

export const licenseCreateSchema = z.object({
  days: z.number().int().positive(),
  maxDevices: z.number().int().positive().default(1),
  notes: z.string().optional(),
  customKey: z.string().min(3).max(50).regex(/^[A-Z0-9\-]+$/, 'Invalid custom key format').optional(),
});

export const categoryCreateSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  enabled: z.boolean().default(true),
});

// Missão 17.1: categories previously had only create/list — there was no way
// to disable one, so "disabled category" could never reach the published iOS
// catalog. All fields optional: PATCH-style partial update.
export const categoryUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
});

export const resourceCreateSchema = z.object({
  featureId: z.string().uuid(),
  targetBundleId: z.string().min(1),
  targetRelativePath: z.string().min(1).refine(val => !val.includes('..') && !val.startsWith('/'), {
    message: 'Invalid targetRelativePath: Path traversal or absolute paths are not allowed'
  }),
  // Destination filename inside the target bundle. This is intentionally a
  // separate, validated field from the uploaded `filename` (the original name
  // of the file as received). It defaults to the uploaded file's basename when
  // omitted by the caller, but is always validated to be a bare filename with
  // no path separators (prevents path traversal / confusing the two concepts).
  targetFilename: z.string().min(1).refine(val => !val.includes('/') && !val.includes('\\') && val !== '..' && val !== '.', {
    message: 'Invalid targetFilename: must be a bare filename (no path separators)'
  }).optional(),
});

// Optional metadata when uploading a NEW VERSION of an existing resource
// (`POST /admin/resource/:id/version`). Every path-bearing field applies the
// exact same security rules as `resourceCreateSchema` above, so replacing a
// package can never widen the attack surface of the original upload.
export const resourceVersionSchema = z.object({
  targetBundleId: z.string().min(1).optional(),
  targetRelativePath: z.string().min(1).refine(val => !val.includes('..') && !val.startsWith('/'), {
    message: 'Invalid targetRelativePath: Path traversal or absolute paths are not allowed'
  }).optional(),
  targetFilename: z.string().min(1).refine(val => !val.includes('/') && !val.includes('\\') && val !== '..' && val !== '.', {
    message: 'Invalid targetFilename: must be a bare filename (no path separators)'
  }).optional(),
  // Explicit version label, e.g. "1.4.0". Optional: when omitted the service
  // derives the next sequential number and enforces it never duplicates an
  // existing version of the same resource.
  version: z.string().min(1).max(32).regex(/^\d+\.\d+\.\d+$/, {
    message: 'Invalid version: expected numeric format X.Y.Z'
  }).optional(),
  releaseNotes: z.string().max(2000).optional(),
});

export const featureCreateSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  categoryId: z.string().uuid(),
  iconName: z.string().min(1),
  enabled: z.boolean().default(true),
  status: z.enum(['GREEN', 'YELLOW', 'RED']).default('GREEN'),
});

// Whitelist for PATCH-style updates of a patch/feature (rename, description,
// icon, category, availability, operational status). Anything else — including
// `id` and `deletedAt` — is rejected/stripped so callers can never rewrite
// the permanent identifier or forge an archive state through this endpoint.
export const featureUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  categoryId: z.string().uuid().optional(),
  iconName: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
  status: z.enum(['GREEN', 'YELLOW', 'RED']).optional(),
}).strict();

export const appConfigSchema = z.object({
  tabs: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    icon: z.string().min(1),
    order: z.number().int().nonnegative(),
    elements: z.array(z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      description: z.string().optional(),
      icon: z.string().min(1),
      type: z.enum(['toggle', 'action', 'info', 'card', 'separator']),
      enabled: z.boolean(),
      order: z.number().int().nonnegative(),
      // Permanent link from a published element to the backend Resource that
      // backs it (the .3105 package). `version` mirrors ResourceVersion.version
      // at publish time so the iOS catalog can display it without an extra
      // endpoint. `status` is the operational state (GREEN/YELLOW/RED) that the
      // iOS maps to Disponível / Em manutenção / Em desenvolvimento.
      resourceId: z.string().uuid().optional(),
      version: z.string().max(32).optional(),
      status: z.enum(['GREEN', 'YELLOW', 'RED']).optional(),
      // SHA-256 of the package file published with this element — the iOS
      // client verifies the downloaded bytes against it before decoding.
      sha256: z.string().length(64).optional(),
      // Destination bundle of the package (compatibility/destination
      // metadata): lets the client pre-flight the target container before
      // downloading or applying.
      targetBundleId: z.string().min(1).max(255).optional()
    }).refine(
      // CONTRACT GUARD: an element the iOS would Execute (type "action") MUST
      // carry a real resource id. Publishing without one is what made devices
      // fall back to the element id and download a 404 — an explicit error
      // here prevents that state from ever being saved again.
      (el) => el.type !== 'action' || !!el.resourceId,
      { message: 'Contract violation: elements of type "action" require a valid resourceId (uuid)', path: ['resourceId'] }
    ))
  })).min(1),
  hero: z.object({
    imageUrl: z.string().optional(),
    title: z.string().min(1),
    subtitle: z.string().optional()
  }),
  theme: z.object({
    background: z.string().min(1),
    cardBackground: z.string().min(1),
    textColor: z.string().min(1),
    secondaryText: z.string().min(1),
    buttonColor: z.string().min(1),
    accentColor: z.string().min(1),
    borderColor: z.string().min(1)
  })
});

export const deviceSyncStatusSchema = z.object({
  deviceIdentifier: z.string().min(1).max(128),
  platform: z.string().optional(),
  appVersion: z.string().optional(),
  syncedVersion: z.number().int().positive(),
  syncStatus: z.enum(['synced', 'pending', 'offline', 'error'])
});
