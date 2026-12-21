import { Request, Response, NextFunction } from 'express';

type AttemptRecord = { count: number; resetAt: number };

// Hard cap so an attacker spraying unique IPs cannot grow the in-memory
// maps without bound between cleanup ticks.
const MAX_TRACKED_KEYS = 10_000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

interface RateLimiterOptions {
  windowMs: number;
  /** Limit for mutating requests (POST/PUT/PATCH/DELETE and unknown methods). */
  maxAttempts: number;
  /** Optional, more generous limit for read-only requests (GET/HEAD/OPTIONS). */
  maxReadOnlyAttempts?: number;
  message: string;
}

function createRateLimiter(options: RateLimiterOptions) {
  const attempts = new Map<string, AttemptRecord>();

  const interval = setInterval(() => {
    const now = Date.now();
    for (const [key, data] of attempts.entries()) {
      if (now > data.resetAt) {
        attempts.delete(key);
      }
    }
  }, CLEANUP_INTERVAL_MS);
  // Never keep the Node process alive just for cleanup timers.
  interval.unref();

  const evictIfNeeded = () => {
    if (attempts.size < MAX_TRACKED_KEYS) return;
    // Drop expired entries first, then the oldest inserted key.
    const now = Date.now();
    for (const [key, data] of attempts.entries()) {
      if (now > data.resetAt) attempts.delete(key);
    }
    while (attempts.size >= MAX_TRACKED_KEYS) {
      const oldest = attempts.keys().next().value;
      if (oldest === undefined) break;
      attempts.delete(oldest);
    }
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    // Requests without a method (unit-test mocks, malformed requests) are
    // treated as mutating so they always count against the strict budget.
    const method = (req.method || 'POST').toUpperCase();
    const isReadOnly = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

    const limit = isReadOnly && options.maxReadOnlyAttempts
      ? options.maxReadOnlyAttempts
      : options.maxAttempts;
    // Separate buckets: a read-heavy admin page load must not consume the
    // mutation budget that protects license creation/migration/rotation.
    const key = `${ip}:${isReadOnly ? 'ro' : 'rw'}`;

    const now = Date.now();
    let record = attempts.get(key);
    if (!record || now > record.resetAt) {
      evictIfNeeded();
      attempts.set(key, { count: 1, resetAt: now + options.windowMs });
      return next();
    }

    record.count++;
    if (record.count > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      if (typeof (res as any).setHeader === 'function') {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      return res.status(429).json({ error: options.message, code: 'RATE_LIMITED' });
    }

    return next();
  };
}

/**
 * Public license endpoints (validate / register-username).
 * Strict per-IP budget: 20 requests/minute.
 */
export const validateRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 20,
  message: 'Too many requests, please try again later.',
});

/**
 * Admin API (runs after authMiddleware + adminMiddleware).
 * 30 mutating requests/minute per IP; read-only list/get calls get a more
 * generous 120/minute so legitimate dashboard usage is not locked out.
 *
 * NOTE: this is per-process/in-memory. With multiple Render instances each
 * instance counts separately (see RELATORIO_MISSAO_9.md — distributed limits
 * are a documented pending item requiring shared infrastructure).
 */
export const adminRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 30,
  maxReadOnlyAttempts: 120,
  message: 'Too many administrative requests, please try again later.',
});

/**
 * Login (POST /auth/login) — proteção contra brute force.
 * Endpoint público, sem autenticação: orçamento estrito de 10 tentativas/min por IP.
 */
export const loginRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 10,
  message: 'Too many login attempts, please try again later.',
});

/**
 * Device sync (POST /device/sync-status) — escrita pública (dispositivos iOS).
 * Evita que anônimos inflacionem o array `devices` do AppConfig sem limite.
 */
export const deviceSyncRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 30,
  message: 'Too many device sync requests, please try again later.',
});

/**
 * Download de recurso pelo app (POST /client/resource/:id/download) — público,
 * porém exige licença válida e lê arquivo do disco: 30 requisições/min por IP.
 */
export const clientDownloadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 30,
  message: 'Too many download requests, please try again later.',
});
