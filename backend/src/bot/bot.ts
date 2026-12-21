import { Telegraf, Markup } from 'telegraf';
import { config } from '../config';
import { LicenseService } from '../services/license.service';
import { db } from '../db';
import { LicenseStatus } from '@prisma/client';

/** Itens por página no menu de usuários (mantém o teclado dentro dos limites do Telegram). */
const USERS_PAGE_SIZE = 8;
/** Rate limiting por usuário — defesa em profundidade além da allowlist de admins. */
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
/** Escapa texto para uso dentro de mensagens HTML do Telegram. */
const escapeHtml = (value: string): string =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Formato de ID de licença (UUID) usado pela busca por ID via texto. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Instância ativa do bot — garante inicialização única por processo. */
let activeBot: Telegraf | null = null;

export const initBot = async (): Promise<Telegraf | null> => {
  if (!config.telegramBotToken) {
    console.log('Telegram bot disabled: TELEGRAM_BOT_TOKEN not configured');
    return null;
  }

  if (activeBot) {
    console.log('[bot] already running — duplicate initialization skipped');
    return activeBot;
  }

  const bot = new Telegraf(config.telegramBotToken);

  // Log de recebimento de atualizações (sem credenciais): evidência nos logs
  // de que o polling está entregando mensagens aos handlers.
  bot.use(async (ctx: any, next: () => Promise<void>) => {
    const text = typeof ctx.message?.text === 'string' ? ctx.message.text : '';
    const cmd = text.startsWith('/') ? ` cmd=${text.split(/\s+/)[0].slice(0, 32)}` : '';
    console.log(
      `[bot] update received: type=${ctx.updateType} id=${ctx.update?.update_id} from=${ctx.from?.id ?? '?'}${cmd}`
    );
    await next();
  });

  // --- Rate limiting por usuário (in-memory, por processo) ---
  const rateHits = new Map<string, { count: number; resetAt: number }>();
  const allowAction = (userId: string): boolean => {
    const now = Date.now();
    const entry = rateHits.get(userId);
    if (!entry || now > entry.resetAt) {
      rateHits.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      return true;
    }
    entry.count += 1;
    return entry.count <= RATE_LIMIT_MAX;
  };

  /** Responde ao callback sem nunca lançar (mensagem antiga/expirada). */
  const answer = async (ctx: any, text: string, showAlert = false): Promise<void> => {
    try {
      await ctx.answerCbQuery(text, { show_alert: showAlert });
    } catch {
      // callback já expirado — nada a fazer
    }
  };

  /**
   * Autorização em CADA callback: compara o Telegram user ID do remetente com a
   * allowlist configurada (TELEGRAM_ADMIN_IDS). Um usuário não autorizado não
   * executa a operação mesmo chamando o callback diretamente.
   */
  const adminMiddleware = async (ctx: any, next: () => Promise<void>) => {
    const userId = ctx.from?.id.toString();
    if (!config.telegramAdminIds.includes(userId || '')) {
      return ctx.reply(`ACCESS DENIED\n\nThis account is not authorized\nto access ZROK Control.`);
    }
    if (!allowAction(userId || '')) {
      if (ctx.callbackQuery) return answer(ctx, '⚠️ Too many actions. Wait one minute.', true);
      return ctx.reply('⚠️ Too many actions. Please wait one minute.');
    }
    return next();
  };

  const getAdminId = (ctx: any) => ctx.from?.id.toString() || 'unknown';

  /**
   * Envolve um handler: qualquer exceção vira mensagem amigável com saída para o
   * menu — o usuário nunca fica preso numa tela sem resposta.
   */
  const guard = (handler: (ctx: any) => Promise<any> | any) => async (ctx: any) => {
    try {
      await handler(ctx);
    } catch (err: any) {
      const message = String(err?.message || err);
      // Cliques repetidos e mensagens antigas são condições normais do Telegram,
      // não falhas fatais. Responder ao callback encerra o indicador de loading
      // sem tentar editar novamente uma mensagem que já não pode ser editada.
      if (message.includes('message is not modified')) {
        await answer(ctx, 'Menu already up to date.');
        return;
      }
      if (message.includes('message to edit not found') || message.includes("message can't be edited")) {
        await answer(ctx, 'Menu expired. Send /start to reopen.');
        return;
      }
      console.error('[bot] handler error:', message);
      await answer(ctx, '⚠️ Action could not be completed.', true);
      try {
        await ctx.editMessageText(
          '⚠️ An error occurred while processing this action.',
          Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'menu_home')]])
        );
      } catch {
        // mensagem pode já ter sido apagada — silencioso
      }
    }
  };

  const mainMenu = () => Markup.inlineKeyboard([
    [Markup.button.callback('🔑 Generate Keys', 'menu_gen')],
    [Markup.button.callback('👥 Users', 'menu_users'), Markup.button.callback('📊 Analytics', 'menu_stats')],
    [Markup.button.callback('🔍 Search', 'menu_search')],
    [Markup.button.callback('📜 Activity', 'menu_logs')]
  ]);

  const HOME_TEXT = `ZROK CONTROL\n\nSystem Operational\nSelect an option:`;

  bot.command('start', guard((ctx: any) => {
    const userId = ctx.from?.id.toString() || '';
    if (!config.telegramAdminIds.includes(userId)) {
      return ctx.reply(
        `ACCESS DENIED\n\nYour Telegram ID is: <code>${escapeHtml(userId)}</code>\nThis account is not authorized to access ZROK Control.`,
        { parse_mode: 'HTML' }
      );
    }
    return ctx.reply(`ZROK CONTROL\n\nSystem Operational\nSelect an option:`, mainMenu());
  }));

  // --- HOME ---
  bot.action('menu_home', adminMiddleware, guard(async (ctx: any) => {
    await ctx.editMessageText(HOME_TEXT, mainMenu());
  }));

  // --- SEARCH (buscar licença por ID) ---
  bot.action('menu_search', adminMiddleware, guard(async (ctx: any) => {
    await ctx.editMessageText(
      `🔍 SEARCH\nSend the license ID to view its details:`,
      Markup.inlineKeyboard([[Markup.button.callback('◀️ Cancel', 'menu_home')]])
    );
  }));

  // Entrada de texto: se parecer um UUID de license, mostra os detalhes.
  // Outros textos são ignorados (menus/callbacks continuam funcionando).
  bot.on('text', adminMiddleware, guard(async (ctx: any) => {
    const text = String(ctx.message?.text || '').trim();
    if (!UUID_RE.test(text)) return;
    const lic = await LicenseService.getLicenseById(text);
    if (!lic) {
      await ctx.reply('User not found.');
      return;
    }
    const detail = buildLicenseDetail(lic);
    await ctx.reply(detail.msg, { parse_mode: 'HTML', ...Markup.inlineKeyboard(detail.buttons) });
    await answer(ctx, 'Loaded.');
  }));

  // --- GENERATE KEYS ---
  bot.action('menu_gen', adminMiddleware, guard(async (ctx: any) => {
    await ctx.editMessageText(`🔑 SELECT DURATION\nChoose the validity period for the new key:`, Markup.inlineKeyboard([
      [Markup.button.callback('3 Hours', 'gen_3h'), Markup.button.callback('6 Hours', 'gen_6h')],
      [Markup.button.callback('12 Hours', 'gen_12h'), Markup.button.callback('1 Day', 'gen_1d')],
      [Markup.button.callback('3 Days', 'gen_3d'), Markup.button.callback('7 Days', 'gen_7d')],
      [Markup.button.callback('15 Days', 'gen_15d'), Markup.button.callback('30 Days', 'gen_30d')],
      [Markup.button.callback('◀️ Back', 'menu_home')]
    ]));
  }));

  const durations: Record<string, { days: number, label: string }> = {
    '3h': { days: 0.125, label: '3 Hours' },
    '6h': { days: 0.25, label: '6 Hours' },
    '12h': { days: 0.5, label: '12 Hours' },
    '1d': { days: 1, label: '1 Day' },
    '3d': { days: 3, label: '3 Days' },
    '7d': { days: 7, label: '7 Days' },
    '15d': { days: 15, label: '15 Days' },
    '30d': { days: 30, label: '30 Days' }
  };

  bot.action(/^gen_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    const type = ctx.match[1];
    const dur = durations[type];
    if (!dur) {
      // Nunca deixar o botão em carregamento sem resposta.
      return answer(ctx, 'Invalid duration selected.', true);
    }

    const { key } = await LicenseService.createLicense(dur.days, 1, `Created via Bot (${dur.label})`, getAdminId(ctx));
    const expiresText = dur.days < 1 ? `${dur.label} after first use` : `${dur.days} days after first use`;

    // HTML com escape (o MarkdownV2 anterior tinha parênteses/pontos não escapados,
    // o que fazia o Telegram rejeitar a mensagem e o admin não via a key gerada).
    await ctx.editMessageText(
      `✅ KEY GENERATED\n\nKey: <code>${escapeHtml(key)}</code> (tap to copy)\nDuration: ${dur.label}\nExpires: ${expiresText}\nStatus: ACTIVE`,
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('◀️ Back', 'menu_gen'), Markup.button.callback('🏠 Home', 'menu_home')]
        ])
      }
    );
    await answer(ctx, 'Key generated.');
  }));

  // --- USERS (lista paginada) ---
  const renderUsersPage = async (ctx: any, page: number) => {
    const total = await LicenseService.countLicenses();
    const totalPages = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
    const safePage = Math.min(Math.max(0, page), totalPages - 1);
    const licenses = await LicenseService.listLicenses(USERS_PAGE_SIZE, safePage * USERS_PAGE_SIZE);

    if (licenses.length === 0) {
      return ctx.editMessageText('No users found.', Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'menu_home')]]));
    }

    const buttons = licenses.map(l => [Markup.button.callback(`${l.username || 'Unregistered'} (${l.status})`, `user_view_${l.id}`)]);

    const nav: any[] = [];
    if (safePage > 0) nav.push(Markup.button.callback('◀️ Prev', `users_p${safePage - 1}`));
    if (safePage < totalPages - 1) nav.push(Markup.button.callback('▶️ Next', `users_p${safePage + 1}`));
    if (nav.length > 0) buttons.push(nav);
    buttons.push([Markup.button.callback('◀️ Back', 'menu_home')]);

    await ctx.editMessageText(`👥 USERS LIST (page ${safePage + 1}/${totalPages})\nSelect a user to view details:`, Markup.inlineKeyboard(buttons));
  };

  bot.action('menu_users', adminMiddleware, guard((ctx: any) => renderUsersPage(ctx, 0)));

  bot.action(/^users_p(\d+)$/, adminMiddleware, guard(async (ctx: any) => {
    await renderUsersPage(ctx, parseInt(ctx.match[1], 10));
  }));

  bot.action(/^user_view_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    const id = ctx.match[1];
    const lic = await LicenseService.getLicenseById(id);
    if (!lic) {
      await answer(ctx, 'User not found.');
      return;
    }
    const detail = buildLicenseDetail(lic);
    await ctx.editMessageText(detail.msg, { parse_mode: 'HTML', ...Markup.inlineKeyboard(detail.buttons) });
    await answer(ctx, 'Loaded.');
  }));

  bot.action(/^user_suspend_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    await LicenseService.pauseIndividual(ctx.match[1], getAdminId(ctx));
    await ctx.answerCbQuery('License suspended.');
    await ctx.editMessageText('✓ License suspended.', Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', `user_view_${ctx.match[1]}`)]]));
  }));

  bot.action(/^user_resume_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    await LicenseService.resumeIndividual(ctx.match[1], getAdminId(ctx));
    await ctx.answerCbQuery('License reactivated.');
    await ctx.editMessageText('✓ License reactivated.', Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', `user_view_${ctx.match[1]}`)]]));
  }));

  bot.action(/^user_revoke_ask_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    await ctx.editMessageText('⚠️ CONFIRM REVOKE\nThis action cannot be undone.', Markup.inlineKeyboard([
      [Markup.button.callback('Confirm Revoke', `user_revoke_confirm_${ctx.match[1]}`)],
      [Markup.button.callback('Cancel', `user_view_${ctx.match[1]}`)]
    ]));
  }));

  bot.action(/^user_revoke_confirm_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    await LicenseService.revoke(ctx.match[1], getAdminId(ctx));
    await ctx.answerCbQuery('License revoked.');
    await ctx.editMessageText('✓ License revoked.', Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'menu_users')]]));
  }));

  // --- RENEW / ROTATE (renovação da chave, com confirmação) ---
  bot.action(/^user_rotate_ask_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    await ctx.editMessageText('⚠️ CONFIRM ROTATE\nThis will generate a new key for this license. The old key will stop working.', Markup.inlineKeyboard([
      [Markup.button.callback('Confirm Rotate', `user_rotate_confirm_${ctx.match[1]}`)],
      [Markup.button.callback('Cancel', `user_view_${ctx.match[1]}`)]
    ]));
  }));

  bot.action(/^user_rotate_confirm_(.+)$/, adminMiddleware, guard(async (ctx: any) => {
    const id = ctx.match[1];
    const result = await LicenseService.rotateLicense(id, getAdminId(ctx));
    await ctx.answerCbQuery('Key rotated.');
    // A nova chave é mostrada uma única vez (contrato de segurança das keys).
    await ctx.editMessageText(
      `✅ KEY ROTATED\n\nNew Key: <code>${escapeHtml(result.key)}</code>\n\nThis is the only time the new key is shown.`,
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back to Details', `user_view_${id}`)]])
      }
    );
  }));

  // --- ANALYTICS ---
  bot.action('menu_stats', adminMiddleware, guard(async (ctx: any) => {
    const stats = await LicenseService.getUsageStats();
    return ctx.editMessageText(
      `📊 ZROK ANALYTICS\n\n• Total Keys: ${stats.totalKeys}\n• Active Keys: ${stats.activeKeys}\n• Linked Devices: ${stats.linkedDevices}`,
      Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'menu_home')]])
    );
  }));

  bot.action('menu_logs', adminMiddleware, guard(async (ctx: any) => {
    const logs = await db.auditLog.findMany({ take: 10, orderBy: { createdAt: 'desc' } });
    let msg = `📜 RECENT ACTIVITY:\n\n`;
    for (const log of logs) {
      msg += `• [${log.action}] (${log.createdAt.toLocaleTimeString()})`;
    }
    return ctx.editMessageText(msg, Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'menu_home')]]));
  }));

  // Tratamento global de erros: callbacks expirados, mensagens repetidas e
  // falhas inesperadas nunca deixam o usuário sem resposta.
  bot.catch(async (err: any, ctx: any) => {
    const message = String(err?.message || err);
    if (message.includes('message is not modified')) {
      await answer(ctx, 'Menu already up to date.');
      return;
    }
    if (message.includes('message to edit not found') || message.includes("message can't be edited")) {
      await answer(ctx, 'Menu expired. Send /start to reopen.');
      return;
    }
    console.error(`[bot] error on ${ctx?.updateType}:`, message);
    await answer(ctx, '⚠️ Action could not be completed.', true);
  });

  // Inicialização aguardada e com tratamento de erros: launch() só resolve
  // quando o polling encerra e rejeita em falha fatal (token inválido,
  // 409 Conflict, falha de rede). Enquanto o polling está saudável a promise
  // fica pendente e o processo permanece ativo (o polling mantém o event loop).
  activeBot = bot;
  try {
    await bot.launch({}, () => {
      console.log('ZROK Control Bot started (Inline Menu version)');
    });
  } catch (err) {
    console.error('[bot] polling failed:', err instanceof Error ? err.message : String(err));
    throw err;
  } finally {
    if (activeBot === bot) activeBot = null;
  }
  return bot;
};

/**
 * Para o polling do bot com segurança (encerramento gracioso do processo).
 * Nunca lança: sem instância ativa apenas retorna.
 */
export const stopBot = (reason = 'shutdown'): void => {
  const bot = activeBot;
  if (!bot) return;
  try {
    bot.stop(reason);
    console.log(`[bot] polling stopped (${reason})`);
  } catch (err) {
    console.error('[bot] stop failed:', err instanceof Error ? err.message : String(err));
  } finally {
    activeBot = null;
  }
};

/**
 * Monta a mensagem de detalhes de uma licença (sem expor a key completa,
 * apenas a maskedKey) e os botões de ação permitidos pelo status.
 */
const buildLicenseDetail = (lic: any) => {
  const devices = (lic.devices || []).slice();
  devices.sort((a: any, b: any) => ((b.lastSeenAt?.getTime?.() ?? 0) - (a.lastSeenAt?.getTime?.() ?? 0)));
  const lastDevice = devices[0];
  const maskedKey = lic.maskedKey || 'ZROK-****-*****';

  let msg = `👤 USER DETAILS\n\n`;
  msg += `Username: ${lic.username || 'Not registered'}\n`;
  msg += `Key: <code>${escapeHtml(maskedKey)}</code>\n`;
  msg += `Status: ${lic.status}\n`;
  msg += `Created: ${lic.createdAt.toLocaleDateString()}\n`;
  msg += `Expires: ${lic.expiresAt?.toLocaleDateString() || 'Not activated'}\n`;
  msg += `Last IP: ${lastDevice?.lastIp || 'N/A'}\n`;
  msg += `Device: ${lastDevice?.deviceIdentifier || 'N/A'}`;

  const canSuspend = lic.status === LicenseStatus.ACTIVE;
  const canResume = lic.status === LicenseStatus.PAUSED;
  const canRevoke = lic.status !== LicenseStatus.REVOKED;
  const canRotate = [LicenseStatus.ACTIVE, LicenseStatus.PAUSED, LicenseStatus.EXPIRED].includes(lic.status);

  const buttons: any[][] = [];
  if (canSuspend) buttons.push([Markup.button.callback('⏸️ Suspend', `user_suspend_${lic.id}`)]);
  if (canResume) buttons.push([Markup.button.callback('▶️ Reactivate', `user_resume_${lic.id}`)]);
  if (canRevoke) buttons.push([Markup.button.callback('🚫 Revoke', `user_revoke_ask_${lic.id}`)]);
  if (canRotate) buttons.push([Markup.button.callback('🔁 Rotate', `user_rotate_ask_${lic.id}`)]);
  buttons.push([Markup.button.callback('◀️ Back to List', 'menu_users')]);

  return { msg, buttons };
};
