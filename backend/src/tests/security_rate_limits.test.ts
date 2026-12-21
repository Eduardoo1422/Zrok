/**
 * Missão 17 — Rate limiting dos endpoints públicos.
 *
 * Antes desta missão, POST /auth/login, POST /device/sync-status e
 * POST /client/resource/:id/download não tinham nenhum rate limit, o que
 * permitia brute force de credenciais e inflação do array `devices`.
 *
 * Os testes usam payloads inválidos para não escrever em banco.
 */
const request = require('supertest');
const { app } = require('../app');

describe('Rate limiting dos endpoints públicos (Missão 17)', () => {
  test('POST /auth/login retorna 429 após 10 tentativas (anti brute force)', async () => {
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ username: 'nao-existe', password: 'senha-errada' });
      expect(res.status).not.toBe(429);
    }

    const blocked = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'nao-existe', password: 'senha-errada' });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Too many login attempts/);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  test('POST /device/sync-status retorna 429 após 30 envios', async () => {
    for (let i = 0; i < 30; i += 1) {
      const res = await request(app)
        .post('/api/v1/device/sync-status')
        .send({}); // payload inválido: passa pelo limitador e falha na validação
      expect(res.status).not.toBe(429);
    }

    const blocked = await request(app)
      .post('/api/v1/device/sync-status')
      .send({});

    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Too many device sync requests/);
  });

  test('POST /client/resource/:id/download retorna 429 após 30 tentativas', async () => {
    for (let i = 0; i < 30; i += 1) {
      const res = await request(app)
        .post('/api/v1/client/resource/00000000-0000-0000-0000-000000000000/download')
        .send({}); // sem credenciais: 401 imediato, sem leitura de arquivo
      expect(res.status).not.toBe(429);
    }

    const blocked = await request(app)
      .post('/api/v1/client/resource/00000000-0000-0000-0000-000000000000/download')
      .send({});

    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Too many download requests/);
  });

  test('limitadores não afetam endpoints públicos de leitura (bootstrap)', async () => {
    const res = await request(app).get('/api/v1/bootstrap');
    expect(res.status).toBe(200);
  });
});
