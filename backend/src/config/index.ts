import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  API_PORT: z.string().default('3000'),
  JWT_SECRET: z.string().min(32),
  ZROK_HMAC_SECRET: z.string().min(32),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_ADMIN_IDS: z.string().default(''),
  STORAGE_PATH: z.string().default('./uploads'),
  // Missão 21 — driver de armazenamento dos pacotes .3105 (ver
  // services/storage/driver.ts). Padrão `local` = filesystem do serviço.
  STORAGE_DRIVER: z.string().default('local'),
  MAX_UPLOAD_SIZE: z.string().optional().refine(val => !val || (!isNaN(parseInt(val, 10)) && parseInt(val, 10) > 0), {
    message: 'MAX_UPLOAD_SIZE must be a positive integer in bytes'
  }),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default('zrok-external-patches')
});

const env = envSchema.parse(process.env);

export const config = {
  dbUrl: env.DATABASE_URL,
  port: parseInt(process.env.PORT || env.API_PORT, 10),
  jwtSecret: env.JWT_SECRET,
  hmacSecret: env.ZROK_HMAC_SECRET,
  telegramBotToken: env.TELEGRAM_BOT_TOKEN,
  telegramAdminIds: env.TELEGRAM_ADMIN_IDS.split(',').map(id => id.trim()).filter(Boolean),
  storagePath: env.STORAGE_PATH,
  storageDriver: env.STORAGE_DRIVER,
  maxUploadSize: env.MAX_UPLOAD_SIZE ? parseInt(env.MAX_UPLOAD_SIZE, 10) : 10 * 1024 * 1024, // 10MB default
  supabaseUrl: env.SUPABASE_URL,
  supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  supabaseStorageBucket: env.SUPABASE_STORAGE_BUCKET
};
