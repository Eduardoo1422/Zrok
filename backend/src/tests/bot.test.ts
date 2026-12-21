/**
 * Missão 17 — Testes do bot Telegram (Telegraf, menu inline).
 *
 * O bot nunca havia sido coberto por testes (jest.config excluía src/bot/**).
 * Estes testes exercitam o dispatch de comandos/callbacks com:
 *  - Telegraf mockado (captura handlers registrados e mensagens emitidas);
 *  - Prisma (db) mockado;
 *  - LicenseService mockado.
 *
 * Nenhuma mensagem real é enviada a usuários do Telegram.
 */

jest.mock('telegraf', () => {
  class FakeTelegraf {
    handlers: any[] = [];
    middlewares: any[] = [];
    catchHandler: any = null;
    constructor(_token: string) {}
    use(...mw: any[]) {
      this.middlewares.push(...mw);
      return this;
    }
    command(name: string, ...mw: any[]) {
      this.handlers.push({ kind: 'command', trigger: name, mw });
      return this;
    }
    action(trigger: any, ...mw: any[]) {
      this.handlers.push({ kind: 'action', trigger, mw });
      return this;
    }
    launch() {}
    stop(_reason?: string) {}
    catch(handler: any) {
      this.catchHandler = handler;
      return this;
    }
    on(type: string, ...mw: any[]) {
      this.handlers.push({ kind: 'text', trigger: type, mw });
      return this;
    }
  }
  const Markup: any = {
    inlineKeyboard: (rows: any[]) => ({ inline_keyboard: rows }),
    button: { callback: (text: string, callback_data: string) => ({ text, callback_data }) },
  };
  return { Telegraf: FakeTelegraf, Markup };
});

// db é mockado: os métodos REAIS de LicenseService (listLicenses, countLicenses,
// getLicenseById, getUsageStats) executam contra o Prisma falso.
jest.mock('../db', () => ({
  db: {
    licenseKey: { findMany: jest.fn(), findUnique: jest.fn(), count: jest.fn(), update: jest.fn() },
    device: { count: jest.fn() },
    auditLog: { findMany: jest.fn(), create: jest.fn() },
  },
}));

import { config } from '../config';
import { initBot, stopBot } from '../bot/bot';
import { db } from '../db';
import { LicenseService } from '../services/license.service';

const ADMIN_ID = '999888777';
const STRANGER_ID = '111222333';

let botInstance: any;

const makeCtx = (fromId: string, data: string | null, trigger: any) => {
  const ctx: any = {
    from: { id: fromId },
    reply: jest.fn().mockResolvedValue(undefined),
    editMessageText: jest.fn().mockResolvedValue(undefined),
    answerCbQuery: jest.fn().mockResolvedValue(undefined),
  };
  if (data !== null) {
    ctx.callbackQuery = { data };
    if (trigger instanceof RegExp) ctx.match = trigger.exec(data);
    else ctx.match = [data];
  }
  return ctx;
};

const runChain = async (mw: any[], ctx: any) => {
  let i = 0;
  const next = async () => {
    if (i >= mw.length) return;
    const fn = mw[i];
    i += 1; // avança ANTES de invocar, senão o middleware chama next() para sempre
    await fn(ctx, next);
  };
  await next();
};

const findCommand = (name: string) =>
  botInstance.handlers.find((h: any) => h.kind === 'command' && h.trigger === name);

const findTextHandler = () =>
  botInstance.handlers.find((h: any) => h.kind === 'text');

const findAction = (data: string) =>
  botInstance.handlers.find(
    (h: any) =>
      h.kind === 'action' &&
      (typeof h.trigger === 'string' ? h.trigger === data : h.trigger.test(data))
  );

const action = async (data: string, fromId = ADMIN_ID) => {
  const h = findAction(data);
  if (!h) throw new Error(`Nenhum handler registrado para callback "${data}"`);
  const ctx = makeCtx(fromId, data, h.trigger);
  await runChain(h.mw, ctx);
  return ctx;
};

beforeAll(() => {
  // Spies instalados uma única vez sobre o service REAL; as leituras
  // (listLicenses/countLicenses/getLicenseById/getUsageStats) rodam de verdade
  // contra o Prisma mockado.
  jest.spyOn(LicenseService, 'createLicense').mockResolvedValue({ key: 'ZROK-DEFAULT' } as any);
  jest.spyOn(LicenseService, 'pauseIndividual').mockResolvedValue(undefined as any);
  jest.spyOn(LicenseService, 'resumeIndividual').mockResolvedValue(undefined as any);
  jest.spyOn(LicenseService, 'revoke').mockResolvedValue(undefined as any);
  jest.spyOn(LicenseService, 'rotateLicense').mockResolvedValue(undefined as any);
});

beforeEach(async () => {
  jest.clearAllMocks();
  // Restaura implementações padrão (testes anteriores podem ter injetado falhas).
  (LicenseService.createLicense as jest.Mock).mockResolvedValue({ key: 'ZROK-DEFAULT' });
  (LicenseService.pauseIndividual as jest.Mock).mockResolvedValue(undefined);
  (LicenseService.resumeIndividual as jest.Mock).mockResolvedValue(undefined);
  (LicenseService.revoke as jest.Mock).mockResolvedValue(undefined);
  (LicenseService.rotateLicense as jest.Mock).mockResolvedValue(undefined);
  // Nova instância por teste: isola o rate limiter (Map por instância) e os handlers.
  // initBot() é assíncrono (aguarda o launch); com o Telegraf mockado o launch
  // resolve imediatamente, então o await retorna a instância registrada.
  botInstance = await initBot();
  // Allowlist de administradores controlada por teste (config é singleton).
  config.telegramAdminIds = [ADMIN_ID];
});

describe('inicialização', () => {
  test('registra comando /start e todos os callbacks do menu', () => {
    expect(findCommand('start')).toBeDefined();
    ['menu_home', 'menu_gen', 'menu_users', 'menu_stats', 'menu_logs', 'menu_search'].forEach((c) => {
      expect(findAction(c)).toBeDefined();
    });
  });

  test('todos os callbacks administrativos têm middleware de autorização', () => {
    for (const h of botInstance.handlers) {
      if (h.kind === 'command' && h.trigger === 'start') continue;
      expect(typeof h.mw[0]).toBe('function');
      // O primeiro middleware deve ser o adminMiddleware (valida allowlist).
      expect(h.mw.length).toBeGreaterThanOrEqual(2);
    }
  });

  // --- Missão 17.8: inicialização aguardada + log de recebimento de updates ---

  test('initBot é assíncrono, retorna a instância e registra o middleware de log de updates', async () => {
    const pending = initBot();
    expect(pending).toBeInstanceOf(Promise);
    const inst: any = await pending; // o mock do Telegraf expõe `middlewares`
    expect(inst).toBeTruthy();
    expect(inst.middlewares.length).toBeGreaterThan(0);
  });

  test('middleware de log registra a atualização recebida e repassa o controle', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const logMw = botInstance.middlewares[0];
      const next = jest.fn().mockResolvedValue(undefined);
      await logMw(
        { updateType: 'message', update: { update_id: 185216730 }, from: { id: 42 }, message: { text: '/start' } },
        next
      );
      expect(next).toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[bot] update received'));
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('cmd=/start'));
    } finally {
      logSpy.mockRestore();
    }
  });

  test('stopBot não lança quando não há instância ativa', () => {
    expect(() => stopBot('test')).not.toThrow();
  });
});

describe('autorização (allowlist de admins)', () => {
  test('/start de usuário não autorizado recebe ACCESS DENIED com ID e parse_mode HTML', async () => {
    const h = findCommand('start');
    const ctx = makeCtx(STRANGER_ID, null, null);
    await runChain(h.mw, ctx);
    expect(ctx.reply).toHaveBeenCalledTimes(1);
    const [text, extra] = ctx.reply.mock.calls[0];
    expect(text).toContain('ACCESS DENIED');
    expect(extra).toEqual({ parse_mode: 'HTML' });
  });

  test('/start de admin recebe o menu principal com botões', async () => {
    const h = findCommand('start');
    const ctx = makeCtx(ADMIN_ID, null, null);
    await runChain(h.mw, ctx);
    const [, extra] = ctx.reply.mock.calls[0];
    expect(extra.inline_keyboard.length).toBeGreaterThan(0);
    const labels = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(labels).toEqual(expect.arrayContaining(['menu_gen', 'menu_users', 'menu_stats', 'menu_logs']));
  });

  test('usuário não autorizado NÃO executa callbacks administrativos (autorização por callback)', async () => {
    const ctx = await action('menu_gen', STRANGER_ID);
    expect(ctx.editMessageText).not.toHaveBeenCalled();
    expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('ACCESS DENIED'));
  });

  test('allowlist vazia nega a todos', async () => {
    config.telegramAdminIds = [];
    const ctx = await action('menu_users', ADMIN_ID);
    expect(ctx.editMessageText).not.toHaveBeenCalled();
    expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('ACCESS DENIED'));
  });
});

describe('menu de geração de keys', () => {
  test('menu_gen mostra as 8 durações e botão voltar', async () => {
    const ctx = await action('menu_gen');
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('DURATION');
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(
      expect.arrayContaining(['gen_3h', 'gen_6h', 'gen_12h', 'gen_1d', 'gen_3d', 'gen_7d', 'gen_15d', 'gen_30d', 'menu_home'])
    );
  });

  test('gen_1d cria a licença com os parâmetros corretos e mostra a key', async () => {
    (LicenseService.createLicense as jest.Mock).mockResolvedValue({ key: 'ZROK-TEST-KEY' });
    const ctx = await action('gen_1d');
    expect(LicenseService.createLicense).toHaveBeenCalledWith(
      1,
      1,
      'Created via Bot (1 Day)',
      ADMIN_ID
    );
    expect(ctx.editMessageText).toHaveBeenCalledTimes(1);
    const [text] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('KEY GENERATED');
    expect(text).toContain('ZROK-TEST-KEY');
    // O resultado precisa oferecer navegação (não deixar o usuário preso).
    const extra = ctx.editMessageText.mock.calls[0][1];
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['menu_gen', 'menu_home']));
  });

  test('duração em horas usa rótulo e expiração coerentes', async () => {
    (LicenseService.createLicense as jest.Mock).mockResolvedValue({ key: 'ZROK-H' });
    await action('gen_3h');
    expect(LicenseService.createLicense).toHaveBeenCalledWith(
      0.125,
      1,
      'Created via Bot (3 Hours)',
      ADMIN_ID
    );
    const [text] = (await action('gen_3h')).editMessageText.mock.calls[0];
    expect(text).toContain('after first use');
  });

  test('callback de duração inválida é respondido (não deixa o botão em carregamento)', async () => {
    const ctx = await action('gen_nonsense');
    expect(LicenseService.createLicense).not.toHaveBeenCalled();
    // Deve haver resposta ao usuário (answerCbQuery ou mensagem), nunca silêncio.
    const answered = ctx.answerCbQuery.mock.calls.length + ctx.reply.mock.calls.length;
    expect(answered).toBeGreaterThan(0);
  });

  test('falha do service responde com erro e volta ao menu (sem crashar)', async () => {
    (LicenseService.createLicense as jest.Mock).mockRejectedValue(new Error('DB down'));
    const ctx = await action('gen_7d');
    expect(LicenseService.createLicense).toHaveBeenCalled();
    // O guard responde ao callback e oferece saída — o usuário não fica preso.
    expect(ctx.answerCbQuery).toHaveBeenCalledWith(
      expect.stringContaining('could not be completed'),
      { show_alert: true }
    );
    expect(ctx.editMessageText).toHaveBeenCalledWith(
      expect.stringContaining('error occurred'),
      expect.objectContaining({
        inline_keyboard: [[expect.objectContaining({ callback_data: 'menu_home' })]],
      })
    );
  });

  test('resultado gerado usa parse_mode seguro (sem MarkdownV2 malformado)', async () => {
    (LicenseService.createLicense as jest.Mock).mockResolvedValue({ key: 'ZROK-A.B_C' });
    const ctx = await action('gen_1d');
    const [, extra] = ctx.editMessageText.mock.calls[0];
    const pm = extra.parse_mode;
    if (pm === 'MarkdownV2') {
      // Em MarkdownV2, parênteses/pontos fora de trechos escapados são inválidos.
      const text = ctx.editMessageText.mock.calls[0][0];
      const unescaped = text.replace(/\\[()\\[\].{}#+\-=!|>]/g, '');
      expect(unescaped).not.toMatch(/[().]/);
    } else {
      expect(['HTML', 'Markdown', undefined]).toContain(pm);
    }
  });
});

describe('usuários e ciclo de vida de licenças', () => {
  const license = (over: any = {}) => ({
    id: 'lic-1',
    username: 'alice',
    status: 'ACTIVE',
    maskedKey: 'ZROK-****-ABCDE',
    createdAt: new Date('2026-01-01'),
    expiresAt: new Date('2026-12-31'),
    devices: [{ lastSeenAt: new Date('2026-06-01'), lastIp: '10.0.0.1', deviceIdentifier: 'dev-1' }],
    ...over,
  });

  test('lista de usuários exibe licenças e botão voltar', async () => {
    (db.licenseKey.count as jest.Mock).mockResolvedValue(2);
    (db.licenseKey.findMany as jest.Mock).mockResolvedValue([license(), license({ id: 'lic-2', username: 'bob', status: 'PAUSED' })]);
    const ctx = await action('menu_users');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('USERS LIST');
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['user_view_lic-1', 'user_view_lic-2', 'menu_home']));
  });

  test('lista vazia informa e oferece volta', async () => {
    (db.licenseKey.count as jest.Mock).mockResolvedValue(0);
    (db.licenseKey.findMany as jest.Mock).mockResolvedValue([]);
    const ctx = await action('menu_users');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('No users found');
    expect(extra.inline_keyboard.flat().map((b: any) => b.callback_data)).toContain('menu_home');
  });

  test('detalhe da licença oferece suspend/revoke conforme status', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockResolvedValue(license());
    const ctx = await action('user_view_lic-1');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('alice');
    expect(text).toContain('ZROK-****-ABCDE'); // key mascarada, nunca a key completa
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['user_suspend_lic-1', 'user_revoke_ask_lic-1', 'menu_users']));
  });

  test('licença revogada não oferece revogar de novo', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockResolvedValue(license({ status: 'REVOKED' }));
    const ctx = await action('user_view_lic-1');
    const data = ctx.editMessageText.mock.calls[0][1].inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).not.toContain('user_revoke_ask_lic-1');
  });

  test('revogação exige confirmação antes de executar', async () => {
    const ctx = await action('user_revoke_ask_lic-1');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('CONFIRM');
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['user_revoke_confirm_lic-1']));
    expect(LicenseService.revoke).not.toHaveBeenCalled();
  });

  test('confirmação de revogação chama o service com adminId', async () => {
    (LicenseService.revoke as jest.Mock).mockResolvedValue(undefined);
    const ctx = await action('user_revoke_confirm_lic-1');
    expect(LicenseService.revoke).toHaveBeenCalledWith('lic-1', ADMIN_ID);
    expect(ctx.editMessageText).toHaveBeenCalled();
  });

  test('cancelar na confirmação volta para o detalhe sem revogar', async () => {
    const ctx = await action('user_view_lic-1');
    expect(LicenseService.revoke).not.toHaveBeenCalled();
    expect(ctx.editMessageText).toHaveBeenCalled();
  });

  test('suspender e reativar chamam o service', async () => {
    (LicenseService.pauseIndividual as jest.Mock).mockResolvedValue(undefined);
    (LicenseService.resumeIndividual as jest.Mock).mockResolvedValue(undefined);
    await action('user_suspend_lic-1');
    expect(LicenseService.pauseIndividual).toHaveBeenCalledWith('lic-1', ADMIN_ID);
    await action('user_resume_lic-1');
    expect(LicenseService.resumeIndividual).toHaveBeenCalledWith('lic-1', ADMIN_ID);
  });
});

describe('métricas e atividade', () => {
  test('analytics contabiliza keys, ativas e dispositivos', async () => {
    (db.licenseKey.count as jest.Mock).mockResolvedValueOnce(10).mockResolvedValueOnce(7);
    (db.device.count as jest.Mock).mockResolvedValue(3);
    const ctx = await action('menu_stats');
    const [text] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('10');
    expect(text).toContain('7');
    expect(text).toContain('3');
  });

  test('activity lista logs recentes e tem volta', async () => {
    (db.auditLog.findMany as jest.Mock).mockResolvedValue([
      { action: 'KEY_CREATED', createdAt: new Date() },
      { action: 'LICENSE_REVOKED', createdAt: new Date() },
    ]);
    const ctx = await action('menu_logs');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('KEY_CREATED');
    expect(extra.inline_keyboard.flat().map((b: any) => b.callback_data)).toContain('menu_home');
  });
});

describe('navegação — usuário nunca fica preso', () => {
  test('menu_home volta ao menu principal', async () => {
    const ctx = await action('menu_home');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('ZROK CONTROL');
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['menu_gen', 'menu_users', 'menu_stats', 'menu_logs']));
  });

  test('todo callback de menu responde com mensagem editada ou answerCbQuery', async () => {
    for (const data of ['menu_home', 'menu_gen', 'menu_users', 'menu_stats', 'menu_logs']) {
      const ctx = await action(data);
      const interactions =
        ctx.editMessageText.mock.calls.length + ctx.answerCbQuery.mock.calls.length + ctx.reply.mock.calls.length;
      expect(interactions).toBeGreaterThan(0);
    }
  });
});

describe('rate limiting por usuário', () => {
  test('bloqueia usuário admin acima do limite de ações na janela', async () => {
    // 30 é o limite por janela de 60s; a 31ª ação deve ser recusada.
    for (let i = 0; i < 30; i += 1) await action('menu_home');
    const ctx = await action('menu_home');
    expect(ctx.editMessageText).not.toHaveBeenCalled();
    expect(ctx.answerCbQuery).toHaveBeenCalledWith(expect.stringContaining('Too many actions'), { show_alert: true });
  });

  test('allowlist é verificada antes de qualquer outra regra', async () => {
    config.telegramAdminIds = [];
    const ctx = await action('menu_home', STRANGER_ID);
    expect(ctx.reply).toHaveBeenCalledWith(expect.stringContaining('ACCESS DENIED'));
  });
});

describe('paginação da lista de usuários', () => {
  const manyLicenses = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `lic-${i}`,
      username: `user${i}`,
      status: 'ACTIVE',
      maskedKey: 'ZROK-****-X',
      createdAt: new Date(),
      expiresAt: null,
      devices: [],
    }));

  test('com poucos registros não mostra botões de página', async () => {
    (db.licenseKey.count as jest.Mock).mockResolvedValue(3);
    (db.licenseKey.findMany as jest.Mock).mockResolvedValue(manyLicenses(3));
    const ctx = await action('menu_users');
    const data = ctx.editMessageText.mock.calls[0][1].inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).not.toContain('users_p1');
    expect(data).toContain('menu_home');
  });

  test('com mais de uma página exibe navegação Next e consulta com offset', async () => {
    (db.licenseKey.count as jest.Mock).mockResolvedValue(20);
    (db.licenseKey.findMany as jest.Mock).mockResolvedValue(manyLicenses(8));
    const ctx = await action('menu_users');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('page 1/3');
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toContain('users_p1');
    expect(db.licenseKey.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 8, skip: 0 }));
  });

  test('avançar de página consulta com offset correto', async () => {
    (db.licenseKey.count as jest.Mock).mockResolvedValue(20);
    (db.licenseKey.findMany as jest.Mock).mockResolvedValue(manyLicenses(8));
    const ctx = await action('users_p1');
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('page 2/3');
    expect(db.licenseKey.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 8, skip: 8 }));
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['users_p0', 'users_p2']));
  });
});

describe('falhas de serviço não deixam o usuário preso', () => {
  test('erro na listagem responde com mensagem de erro e volta para o menu', async () => {
    (db.licenseKey.findMany as jest.Mock).mockRejectedValue(new Error('DB down'));
    const ctx = await action('menu_users');
    expect(ctx.editMessageText).toHaveBeenCalledWith(
      expect.stringContaining('error occurred'),
      expect.objectContaining({
        inline_keyboard: [[expect.objectContaining({ callback_data: 'menu_home' })]],
      })
    );
  });

  test('erro no detalhe da licença responde sem crashar', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockRejectedValue(new Error('boom'));
    const ctx = await action('user_view_lic-1');
    expect(ctx.answerCbQuery).toHaveBeenCalledWith(
      expect.stringContaining('could not be completed'),
      { show_alert: true }
    );
  });
});

describe('busca por ID (Missão 17.3)', () => {
  const license = (over: any = {}) => ({
    id: 'lic-1',
    username: 'alice',
    status: 'ACTIVE',
    maskedKey: 'ZROK-****-ABCDE',
    createdAt: new Date('2026-01-01'),
    expiresAt: new Date('2026-12-31'),
    devices: [{ lastSeenAt: new Date('2026-06-01'), lastIp: '10.0.0.1', deviceIdentifier: 'dev-1' }],
    ...over,
  });

  test('menu_search está registrado e o menu principal o oferece', async () => {
    expect(findAction('menu_search')).toBeDefined();
    const ctx = await action('menu_home');
    const data = ctx.editMessageText.mock.calls[0][1].inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['menu_search']));
  });

  test('texto com UUID mostra os detalhes da licença (busca por ID)', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockResolvedValue(license());
    const UUID = '12345678-1234-1234-1234-123456789abc';
    const ctx = makeCtx(ADMIN_ID, null, null);
    ctx.message = { text: UUID };
    const h = findTextHandler();
    expect(h).toBeDefined();
    await runChain(h.mw, ctx);
    expect(db.licenseKey.findUnique).toHaveBeenCalledWith({ where: { id: UUID }, include: { devices: true } });
    expect(ctx.reply).toHaveBeenCalled();
    const [msg, extra] = ctx.reply.mock.calls[0];
    expect(msg).toContain('alice');
    expect(msg).toContain('ZROK-****-ABCDE'); // key mascarada, nunca a completa
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining([
      'user_suspend_lic-1',
      'user_revoke_ask_lic-1',
      'user_rotate_ask_lic-1',
      'menu_users',
    ]));
  });

  test('texto que não é UUID é ignorado', async () => {
    const ctx = makeCtx(ADMIN_ID, null, null);
    ctx.message = { text: 'algum texto qualquer' };
    const h = findTextHandler();
    await runChain(h.mw, ctx);
    expect(ctx.reply).not.toHaveBeenCalled();
    expect(db.licenseKey.findUnique).not.toHaveBeenCalled();
  });
});

describe('renovação (rotate) da licença (Missão 17.3)', () => {
  const license = (over: any = {}) => ({
    id: 'lic-1',
    username: 'alice',
    status: 'ACTIVE',
    maskedKey: 'ZROK-****-ABCDE',
    createdAt: new Date('2026-01-01'),
    expiresAt: new Date('2026-12-31'),
    devices: [],
    ...over,
  });

  test('detalhe de uma licença ativa oferece botão Rotate', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockResolvedValue(license());
    const ctx = await action('user_view_lic-1');
    const data = ctx.editMessageText.mock.calls[0][1].inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['user_rotate_ask_lic-1']));
  });

  test('confirmação de rotate exige confirmação antes de executar', async () => {
    const ctx = await action('user_rotate_ask_lic-1');
    expect(ctx.editMessageText).toHaveBeenCalled();
    const [text, extra] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('CONFIRM ROTATE');
    const data = extra.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(['user_rotate_confirm_lic-1', 'user_view_lic-1']));
    expect(LicenseService.rotateLicense).not.toHaveBeenCalled();
  });

  test('confirmação de rotate chama o service com adminId e mostra a nova key uma única vez', async () => {
    (LicenseService.rotateLicense as jest.Mock).mockResolvedValue({ key: 'ZROK-NEW-KEY' });
    const ctx = await action('user_rotate_confirm_lic-1');
    expect(LicenseService.rotateLicense).toHaveBeenCalledWith('lic-1', ADMIN_ID);
    expect(ctx.editMessageText).toHaveBeenCalled();
    const [text] = ctx.editMessageText.mock.calls[0];
    expect(text).toContain('KEY ROTATED');
    expect(text).toContain('ZROK-NEW-KEY');
  });

  test('licença revogada não oferece Rotate', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockResolvedValue(license({ status: 'REVOKED' }));
    const ctx = await action('user_view_lic-1');
    const data = ctx.editMessageText.mock.calls[0][1].inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).not.toContain('user_rotate_ask_lic-1');
  });
});

describe('tratamento de falhas (Missão 17.3)', () => {
  const license = (over: any = {}) => ({
    id: 'lic-1',
    username: 'alice',
    status: 'ACTIVE',
    maskedKey: 'ZROK-****-ABCDE',
    createdAt: new Date('2026-01-01'),
    expiresAt: new Date('2026-12-31'),
    devices: [],
    ...over,
  });

  test('callback expirado (editMessageText falha) não deixa o usuário preso', async () => {
    (db.licenseKey.findUnique as jest.Mock).mockResolvedValue(license());
    const ctx = makeCtx(ADMIN_ID, 'user_view_lic-1', /^user_view_(.+)$/);
    ctx.editMessageText.mockRejectedValue(new Error('message is not modified'));
    const h = findAction('user_view_lic-1');
    await runChain(h.mw, ctx);
    expect(ctx.answerCbQuery).toHaveBeenCalledWith(
      'Menu already up to date.',
      { show_alert: false }
    );
  });

  test('bot.catch responde a erro global sem crashar', async () => {
    const catchHandler = (botInstance as any).catchHandler;
    expect(catchHandler).toBeDefined();
    const ctx: any = { answerCbQuery: jest.fn().mockResolvedValue(undefined), updateType: 'callback' };
    await catchHandler(new Error('boom'), ctx);
    expect(ctx.answerCbQuery).toHaveBeenCalled();
  });

  test('bot.catch encerra callback de mensagem antiga sem tratar como falha fatal', async () => {
    const catchHandler = (botInstance as any).catchHandler;
    const ctx: any = { answerCbQuery: jest.fn().mockResolvedValue(undefined), updateType: 'callback' };
    await catchHandler(new Error('message to edit not found'), ctx);
    expect(ctx.answerCbQuery).toHaveBeenCalledWith(
      'Menu expired. Send /start to reopen.',
      { show_alert: false }
    );
  });
});
