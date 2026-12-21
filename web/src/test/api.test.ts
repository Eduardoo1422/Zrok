/**
 * Missão 17 — Testes da camada de API do painel web.
 * Exercitam apiRequest/checkApiHealth/auth do localStorage com fetch mockado.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiRequest, checkApiHealth, isAuthenticated, getStoredUser, logout } from '../services/api';

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checkApiHealth (status real da API)', () => {
  test('retorna true quando GET /api/health responde ok', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(checkApiHealth()).resolves.toBe(true);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/health');
  });

  test('retorna false quando o backend está indisponível', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    await expect(checkApiHealth()).resolves.toBe(false);
  });

  test('retorna false quando a API responde erro', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'down' }, 503)));
    await expect(checkApiHealth()).resolves.toBe(false);
  });
});

describe('apiRequest', () => {
  test('envia Authorization Bearer quando há token salvo', async () => {
    localStorage.setItem('zrok_admin_token', 'token-de-teste');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/admin/category');

    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-de-teste');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  test('não envia Authorization sem token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/bootstrap');

    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBeNull();
  });

  test('propaga a mensagem de erro do backend', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Forbidden: Admin access required' }, 403)));

    await expect(apiRequest('/admin/feature')).rejects.toThrow('Forbidden: Admin access required');
  });

  test('usa mensagem genérica quando a resposta não tem corpo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));

    await expect(apiRequest('/admin/feature')).rejects.toThrow('HTTP 500');
  });

  test('envia FormData sem Content-Type forçado (boundary do navegador)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: '1' }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/admin/resource', { method: 'POST', body: new FormData() });

    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Content-Type')).toBeNull();
  });
});

describe('sessão administrativa', () => {
  test('isAuthenticated é false sem token', () => {
    expect(isAuthenticated()).toBe(false);
  });

  test('isAuthenticated é true com token e getStoredUser lê o usuário', () => {
    localStorage.setItem('zrok_admin_token', 'abc');
    localStorage.setItem('zrok_admin_user', JSON.stringify({ id: '1', username: 'admin', role: 'ADMIN' }));

    expect(isAuthenticated()).toBe(true);
    expect(getStoredUser()?.username).toBe('admin');
  });

  test('logout remove as chaves da sessão', () => {
    localStorage.setItem('zrok_admin_token', 'abc');
    localStorage.setItem('zrok_admin_user', '{}');

    logout();

    expect(isAuthenticated()).toBe(false);
    expect(getStoredUser()).toBeNull();
  });
});
