/**
 * Missão 21 — Etapa 6: abstração de armazenamento de pacotes .3105.
 *
 * Todo acesso aos arquivos publicados passa pela interface `StorageDriver`,
 * de modo que o backend nunca dependa diretamente de um filesystem
 * específico. O driver é escolhido pela variável de ambiente
 * `STORAGE_DRIVER` (padrão: `local`).
 *
 * Drivers disponíveis:
 *  - `local`: filesystem do serviço (o comportamento histórico, byte a byte).
 *  - `supabase`: Supabase Storage (bucket privado) — Missão 25. Requer
 *    `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `SUPABASE_STORAGE_BUCKET`
 *    apenas no backend. A service role key NUNCA sai do servidor.
 *  - `s3`: NÃO habilitado — exige instalar `@aws-sdk/client-s3` e credenciais
 *    reais (nada foi inventado/configurado aqui). Selecioná-lo produz um erro
 *    explícito na primeira operação, nunca silêncio.
 *
 * Em produção (Render) há dois caminhos documentados: Persistent Disk +
 * `STORAGE_DRIVER=local` (docs/STORAGE_PERSISTENTE_RENDER.md) ou bucket
 * privado no Supabase + `STORAGE_DRIVER=supabase` (docs/RELATORIO_DIAGNOSTICO_
 * SUPABASE_STORAGE.md). O padrão continua sendo `local`.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '../../config';

export interface StoredFile {
  storageKey: string;
  sha256: string;
}

export interface StorageDriver {
  /** Identificador do driver (para logs/diagnóstico). */
  readonly name: string;
  /** Grava os bytes e devolve a chave + SHA-256 calculado. */
  save(buffer: Buffer): Promise<StoredFile>;
  /** Lê os bytes inteiros de uma chave. Lança "File not found" se ausente. */
  read(storageKey: string): Promise<Buffer>;
  /** Informa se a chave existe (chaves inválidas nunca existem). */
  exists(storageKey: string): Promise<boolean>;
  /** Remove o arquivo da chave (idempotente). */
  remove(storageKey: string): Promise<void>;
  /**
   * Caminho local do arquivo. Somente drivers com filesystem local podem
   * devolver um caminho; drivers remotos lançam erro explícito (os pontos de
   * serviço que usam caminho estão identificados no relatório da missão).
   */
  path(storageKey: string): string;
  /**
   * Caminho-base do driver quando ele tem filesystem local (para diagnóstico
   * de prontidão). Drivers remotos omitem o método ou devolvem null.
   */
  basePath?(): string | null;
}

/**
 * Valida que uma storage key é um valor seguro no formato UUID e resolve
 * para um caminho dentro do diretório configurado, impedindo path traversal.
 * (Mensagem preservada da implementação original — os testes dependem dela.)
 */
export function validateStorageKey(storageKey: string): void {
  if (!storageKey || typeof storageKey !== 'string') {
    throw new Error('Invalid storage key: missing or non-string');
  }
  // Reject any path separators or parent references
  if (/[\/\\]/.test(storageKey) || storageKey === '..' || storageKey === '.') {
    throw new Error('Invalid storage key: contains path separators');
  }
  if (!/^[a-f0-9\-]+$/.test(storageKey.toLowerCase())) {
    throw new Error('Invalid storage key: must be alphanumeric (UUID format)');
  }
}

/**
 * Driver local: o comportamento histórico do StorageService, byte a byte
 * (escrita atômica via tmp+rename, contenção de caminho, mesmas mensagens
 * de erro). Os arquivos existentes e as referências (storageKey no banco)
 * continuam válidos sem migração alguma.
 */
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local';

  private baseDir(): string {
    return path.resolve(config.storagePath);
  }

  private resolve(storageKey: string): string {
    validateStorageKey(storageKey);
    const filePath = path.join(config.storagePath, storageKey);
    const resolvedPath = path.resolve(filePath);
    const resolvedStorage = this.baseDir();
    if (!resolvedPath.startsWith(resolvedStorage + path.sep) && resolvedPath !== resolvedStorage) {
      throw new Error('Invalid file path: path traversal detected');
    }
    return resolvedPath;
  }

  ensureStoragePath(): void {
    try {
      fs.mkdirSync(config.storagePath, { recursive: true });
    } catch (e: any) {
      if (e.code !== 'EEXIST') throw e;
    }
  }

  basePath(): string {
    return this.baseDir();
  }

  async save(buffer: Buffer): Promise<StoredFile> {
    this.ensureStoragePath();
    const storageKey = crypto.randomUUID();
    const filePath = this.resolve(storageKey);

    // Write file atomically: write to temp then rename
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, filePath);

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { storageKey, sha256 };
  }

  path(storageKey: string): string {
    const filePath = this.resolve(storageKey);
    if (!fs.existsSync(filePath)) {
      throw new Error('File not found');
    }
    return filePath;
  }

  async read(storageKey: string): Promise<Buffer> {
    return fs.readFileSync(this.path(storageKey));
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      return fs.existsSync(this.resolve(storageKey));
    } catch {
      return false;
    }
  }

  async remove(storageKey: string): Promise<void> {
    const filePath = this.resolve(storageKey);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
}

/**
 * Missão 25 — driver Supabase Storage (bucket privado).
 *
 * Contrato idêntico ao local: mesma `storageKey` (UUID) como nome do objeto,
 * mesmo SHA-256 calculado sobre os bytes, mesmas mensagens de erro relevantes
 * (`File not found`, `Invalid storage key`). Não há segunda abstração — este
 * classe implementa `StorageDriver`.
 *
 * Garantias:
 *  - bucket privado: nenhuma URL pública é gerada (`getPublicUrl` não é usado);
 *  - `upsert: false` + chave UUID ⇒ nunca sobrescreve um objeto existente;
 *  - após gravar, o objeto é RELIDO e o SHA-256 conferido — se divergir, o
 *    objeto é removido e a operação falha (nunca devolve chave sem bytes
 *    íntegros);
 *  - credenciais (service role) vêm apenas de `config` e ficam no servidor;
 *    mensagens de erro são higienizadas para nunca vazar o token.
 */
export class SupabaseStorageDriver implements StorageDriver {
  readonly name = 'supabase';

  /** Teto rígido do plano Supabase Free por arquivo (50 MB). */
  private static readonly FREE_MAX_FILE_BYTES = 50 * 1024 * 1024;

  private readonly bucket: string;
  private client: SupabaseClient | null = null;

  constructor() {
    if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
      throw new Error(
        'Storage driver "supabase" requer SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY definidas no ambiente do backend.'
      );
    }
    if (!config.supabaseStorageBucket) {
      throw new Error('Storage driver "supabase" requer SUPABASE_STORAGE_BUCKET (bucket privado) definido.');
    }
    this.bucket = config.supabaseStorageBucket;
  }

  private getClient(): SupabaseClient {
    if (!this.client) {
      this.client = createClient(config.supabaseUrl as string, config.supabaseServiceRoleKey as string, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      });
    }
    return this.client;
  }

  /** Remove credenciais (JWT) de qualquer mensagem vinda do SDK. */
  private static sanitize(message: string | undefined): string {
    return String(message ?? 'erro desconhecido').replace(/eyJ[A-Za-z0-9._-]+/g, '[credencial]');
  }

  private static isNotFound(error: { message?: string; status?: number | string } | null): boolean {
    if (!error) return false;
    const status = Number(error.status);
    if (status === 404) return true;
    const msg = String(error.message ?? '').toLowerCase();
    return msg.includes('not found') || msg.includes('no such key') || msg.includes('404');
  }

  private static isBucketMissing(error: { message?: string } | null): boolean {
    return String(error?.message ?? '').toLowerCase().includes('bucket not found');
  }

  /** Valida a chave e devolve o nome do objeto (a própria storageKey). */
  private objectKey(storageKey: string): string {
    validateStorageKey(storageKey);
    return storageKey;
  }

  async save(buffer: Buffer): Promise<StoredFile> {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new Error('Invalid storage payload: empty or non-buffer');
    }
    const limit = Math.min(config.maxUploadSize, SupabaseStorageDriver.FREE_MAX_FILE_BYTES);
    if (buffer.length > limit) {
      const which = limit === SupabaseStorageDriver.FREE_MAX_FILE_BYTES ? 'Supabase Free (50 MB por arquivo)' : 'MAX_UPLOAD_SIZE';
      throw new Error(`Upload rejected: file exceeds ${which} limit (${buffer.length} bytes > ${limit} bytes)`);
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const storageKey = crypto.randomUUID();

    const { error } = await this.getClient().storage.from(this.bucket).upload(storageKey, buffer, {
      upsert: false, // nunca sobrescreve objeto existente
      contentType: 'application/octet-stream',
      cacheControl: '31536000'
    });
    if (error) {
      if (SupabaseStorageDriver.isBucketMissing(error)) {
        throw new Error(`Supabase Storage: bucket "${this.bucket}" não existe — crie o bucket privado antes de habilitar STORAGE_DRIVER=supabase.`);
      }
      throw new Error(`Supabase Storage: falha ao gravar o pacote (${SupabaseStorageDriver.sanitize(error.message)})`);
    }

    // Integridade: relê o objeto gravado e confere o hash antes de devolver.
    let stored: Buffer;
    try {
      stored = await this.read(storageKey);
    } catch (verifyError: unknown) {
      await this.remove(storageKey).catch(() => {});
      const msg = verifyError instanceof Error ? verifyError.message : String(verifyError);
      throw new Error(`Supabase Storage: gravação não pôde ser verificada (${msg})`);
    }
    const actual = crypto.createHash('sha256').update(stored).digest('hex');
    if (actual !== sha256) {
      await this.remove(storageKey).catch(() => {});
      throw new Error(`Supabase Storage: SHA-256 divergente após gravação (esperado ${sha256}, obtido ${actual})`);
    }

    return { storageKey, sha256 };
  }

  async read(storageKey: string): Promise<Buffer> {
    const key = this.objectKey(storageKey);
    const { data, error } = await this.getClient().storage.from(this.bucket).download(key);
    if (error) {
      if (SupabaseStorageDriver.isBucketMissing(error)) {
        throw new Error(`Supabase Storage: bucket "${this.bucket}" não existe.`);
      }
      if (SupabaseStorageDriver.isNotFound(error)) throw new Error('File not found');
      throw new Error(`Supabase Storage: falha ao ler o pacote (${SupabaseStorageDriver.sanitize(error.message)})`);
    }
    if (!data) throw new Error('File not found');
    return Buffer.from(await data.arrayBuffer());
  }

  async exists(storageKey: string): Promise<boolean> {
    let key: string;
    try {
      key = this.objectKey(storageKey);
    } catch {
      return false; // chaves inválidas nunca existem (paridade com o local)
    }
    const { data, error } = await this.getClient().storage.from(this.bucket).exists(key);
    if (error) {
      if (SupabaseStorageDriver.isNotFound(error)) return false;
      throw new Error(`Supabase Storage: falha ao verificar existência (${SupabaseStorageDriver.sanitize(error.message)})`);
    }
    return Boolean(data);
  }

  async remove(storageKey: string): Promise<void> {
    const key = this.objectKey(storageKey);
    const { error } = await this.getClient().storage.from(this.bucket).remove([key]);
    if (error) {
      if (SupabaseStorageDriver.isNotFound(error)) return; // idempotente
      throw new Error(`Supabase Storage: falha ao remover o pacote (${SupabaseStorageDriver.sanitize(error.message)})`);
    }
  }

  /** Drivers remotos não têm filesystem: erro explícito, nunca silêncio. */
  path(storageKey: string): string {
    validateStorageKey(storageKey);
    throw new Error(
      `Storage driver "supabase" não expõe caminho local: use StorageService.getFileBuffer() para ler os bytes (chave ${storageKey}).`
    );
  }
}

let cachedDriver: StorageDriver | null = null;

/**
 * Resolve um driver pelo nome (puro — testável sem cache/env). `s3` ou
 * desconhecido produzem erro explícito — nunca um fallback silencioso que
 * fingisse estar configurado.
 */
export function resolveStorageDriver(kind: string): StorageDriver {
  const normalized = (kind || 'local').toLowerCase();
  if (normalized === 'local') return new LocalStorageDriver();
  if (normalized === 'supabase') return new SupabaseStorageDriver();
  if (normalized === 's3') {
    throw new Error(
      'Storage driver "s3" não está habilitado: requer instalar @aws-sdk/client-s3 e configurar credenciais reais (ver RELATORIO_MISSAO_21.md — pendência manual).'
    );
  }
  throw new Error(`Storage driver desconhecido: "${normalized}" (valores aceitos: local, supabase)`);
}

/**
 * Fábrica do driver ativo (memoizada). `STORAGE_DRIVER` desconhecido ou não
 * habilitado produz um erro explícito na primeira operação — nunca silêncio.
 */
export function getStorageDriver(): StorageDriver {
  if (cachedDriver) return cachedDriver;
  cachedDriver = resolveStorageDriver(config.storageDriver || 'local');
  return cachedDriver;
}

/** Caminhos conhecidos como EFÊMEROS (apagados a cada deploy/restart). */
const EPHEMERAL_PREFIXES = ['/tmp/', '/var/tmp/', '/private/tmp/'];

export interface StorageReadiness {
  driver: string;
  /** Caminho base quando o driver tem filesystem local (null para remotos). */
  basePath: string | null;
  ephemeralWarning: string | null;
}

/**
 * Missão 22 — Etapa 5: verificação de prontidão do armazenamento no boot.
 *
 * 1. Resolve o driver ATIVO — `STORAGE_DRIVER` desconhecido/`s3` lança erro
 *    explícito aqui (nunca um fallback silencioso para efêmero).
 * 2. Garante o diretório (ensureStoragePath).
 * 3. Sonda de integridade ponta a ponta: grava → lê → confere SHA-256 →
 *    remove. Qualquer passo que falhe interrompe o boot com erro explícito:
 *    um backend sem storage utilizável não deveria subir "parecendo" saudável.
 * 4. Avisa (sem alterar comportamento) quando `STORAGE_PATH` aponta para um
 *    diretório efêmero conhecido — o operador é avisado, nunca silenciado.
 */
export async function verifyStorageReady(): Promise<StorageReadiness> {
  const driver = getStorageDriver(); // lança erro explícito se mal configurado

  const basePath = driver.basePath?.() ?? null;
  if (typeof (driver as unknown as { ensureStoragePath?: () => void }).ensureStoragePath === 'function') {
    (driver as unknown as { ensureStoragePath: () => void }).ensureStoragePath();
  }

  const probeText = `missao22-storage-probe-${Date.now()}`;
  const probe = Buffer.from(probeText, 'utf8');
  const { storageKey, sha256 } = await driver.save(probe);
  try {
    const back = await driver.read(storageKey);
    const actual = crypto.createHash('sha256').update(back).digest('hex');
    if (actual !== sha256 || back.toString('utf8') !== probeText) {
      throw new Error('sonda de armazenamento falhou na leitura (SHA-256 divergente)');
    }
    if (!(await driver.exists(storageKey))) {
      throw new Error('sonda de armazenamento: arquivo gravado não foi encontrado na verificação de existência');
    }
  } finally {
    await driver.remove(storageKey).catch(() => {});
  }

  const normalized = basePath ? path.resolve(basePath) + path.sep : '';
  const ephemeral = EPHEMERAL_PREFIXES.find((p) => normalized.startsWith(p));
  const ephemeralWarning = ephemeral
    ? `STORAGE_PATH (${basePath}) está em diretório EFÊMERO (${ephemeral}) — os pacotes .3105 serão PERDIDOS a cada deploy/restart. Em produção, monte um disco persistente e aponte STORAGE_PATH para ele (docs/STORAGE_PERSISTENTE_RENDER.md).`
    : null;

  return { driver: driver.name, basePath, ephemeralWarning };
}
