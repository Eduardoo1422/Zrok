import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { config } from './config';
import apiRoutes from './routes/api.routes';
import { initBot, stopBot } from './bot/bot';
import { verifyStorageReady } from './services/storage/driver';

dotenv.config();

const app = express();

app.set('trust proxy', 1);

const allowedWebOrigins = new Set([
  'http://localhost:5173',
  'https://3105-teal.vercel.app',
  ...(process.env.ADMIN_WEB_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean),
]);

app.use(cors({
  origin(origin, callback) {
    // Requests without Origin (health checks and server-to-server calls) remain valid.
    if (!origin || allowedWebOrigins.has(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
}));

app.use(express.json());

// Routes
app.use('/api/v1', apiRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Centralized error handling
app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Internal Server Error' });
  }
);

const PORT = config.port;

// Startup must never depend on a loosely-set NODE_ENV: production hosts that
// accidentally define NODE_ENV=test would otherwise silently never listen.
// Jest always sets JEST_WORKER_ID inside its workers, so that is the only
// reliable signal that we must NOT open a port or start background tasks.
const isTestRunner = Boolean(process.env.JEST_WORKER_ID);

async function startServer(): Promise<void> {
  // Missão 22, Etapa 5 — prontidão do armazenamento ANTES de servir requisições:
  // driver mal configurado (STORAGE_DRIVER desconhecido/`s3`) e storage não
  // gravável/lével interrompem o boot com erro EXPLÍCITO (nunca um backend
  // "saudável" que só falha no primeiro upload). Um caminho efêmero gera
  // aviso — nunca fallback silencioso.
  try {
    const r = await verifyStorageReady();
    if (r.ephemeralWarning) console.warn(`[storage] AVISO: ${r.ephemeralWarning}`);
    console.log(`[storage] driver=${r.driver} basePath=${r.basePath ?? '-'} status=ok (sonda write/read/sha/remove)`);
  } catch (err: unknown) {
    console.error(`[storage] FATAL — armazenamento não utilizável: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
    return;
  }

  const server = app.listen(PORT, () => {
    console.log(`Backend API running on port ${PORT}`);
    // Background tasks (Telegram bot) are initialized separately from the
    // HTTP server so a failure in one never blocks the other.
    startBackgroundTasks();
  });
  // Erros de listen (ex.: porta ocupada por outra instância) precisam aparecer
  // nos logs: sem isto o bot simplesmente nunca chegaria a iniciar o polling.
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[server] listen failed on port ${PORT}: ${err.code || err.message}`);
    if (err.code === 'EADDRINUSE') {
      console.error(
        '[server] another instance is already running — the duplicate exits to avoid a second bot (409 Conflict)'
      );
    }
    process.exit(1);
  });
}

function startBackgroundTasks(): void {
  // initBot() é assíncrono: aguarda o início do polling. Falhas de inicialização
  // (token inválido, 409 Conflict, falha de rede) são logadas sem derrubar a API.
  initBot().catch((err: unknown) => {
    console.error('[background] failed to initialize bot:', err instanceof Error ? err.message : String(err));
  });
}

/** Encerramento gracioso: para o polling do bot antes de sair. */
function handleShutdown(signal: string): void {
  console.log(`[shutdown] ${signal} received — stopping bot`);
  stopBot(signal);
  process.exit(0);
}

if (!isTestRunner) {
  startServer();
  process.once('SIGINT', () => handleShutdown('SIGINT'));
  process.once('SIGTERM', () => handleShutdown('SIGTERM'));
}

export { app, startServer, startBackgroundTasks };
