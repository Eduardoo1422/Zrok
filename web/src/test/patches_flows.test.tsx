/**
 * Missão 21 — Etapa 8: fluxos do painel web (Gestão de HS).
 *
 * Cobre os fluxos exigidos pelo plano da missão:
 *   1. cadastro (createFeature) + upload do primeiro pacote .3105;
 *   2. metadados (updateFeature — nome/descrição/categoria/estado);
 *   3. publicar (POST /admin/patch/:id/publish);
 *   4. despublicar (POST /admin/patch/:id/unpublish);
 *   5. versões (uploadResourceVersion — substituir pacote = nova versão);
 *   6. erros (falha da API → toast de erro, sem passar adiante).
 *
 * Abordagem: App REAL renderizado + fetch mockado no formato exato dos
 * endpoints reais (mesmo padrão de navigation.test.tsx). Nenhum arquivo de
 * produção é modificado para os testes passarem.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const iso = '2026-12-19T00:00:00.000Z';

/** HS publicado (res-1 no catálogo) — mesmo formato real de GET /admin/feature. */
const publishedFeature = {
  id: 'feat-1',
  name: 'HS ALTO',
  description: 'HS acima da cabeça do inimigo',
  categoryId: 'cat-1',
  iconName: 'scope',
  enabled: true,
  status: 'GREEN',
  deletedAt: null,
  createdAt: iso,
  updatedAt: iso,
  category: { id: 'cat-1', name: 'HS', enabled: true },
  resources: [
    {
      id: 'res-1',
      featureId: 'feat-1',
      filename: 'HS ALTO.3105',
      mimeType: 'application/octet-stream',
      fileSize: 2048,
      sha256: 'a'.repeat(64),
      targetBundleId: 'com.example.game',
      targetRelativePath: 'Documents/Data',
      targetFilename: 'HS ALTO.3105',
      versions: [
        {
          id: 'ver-1',
          resourceId: 'res-1',
          version: '1.0.0',
          filename: 'HS ALTO.3105',
          storageKey: 'uuid',
          fileSize: 2048,
          sha256: 'a'.repeat(64),
          targetBundleId: 'com.example.game',
          targetRelativePath: 'Documents/Data',
          targetFilename: 'HS ALTO.3105',
          createdAt: iso,
        },
      ],
    },
  ],
};

/** HS sem pacote e NÃO publicado — alvo do fluxo de publicação. */
const unpublishedFeature = {
  id: 'feat-2',
  name: 'HS NOVO',
  description: 'Aguardando primeira publicação',
  categoryId: 'cat-1',
  iconName: 'scope',
  enabled: true,
  status: 'GREEN',
  deletedAt: null,
  createdAt: iso,
  updatedAt: iso,
  category: { id: 'cat-1', name: 'HS', enabled: true },
  resources: [],
};

/** Router de respostas fake, METHOD-aware (POST/PUT diferem de GET). */
const route = async (input: unknown, init?: RequestInit): Promise<Response> => {
  const url = String(input);
  const method = (init?.method || 'GET').toUpperCase();

  if (url.includes('/api/health')) return jsonResponse({ status: 'ok' });
  if (url.includes('/config/published'))
    return jsonResponse({
      version: 3,
      publishedAt: iso,
      config: { tabs: [{ id: 'home', elements: [{ resourceId: 'res-1' }] }] },
    });
  if (url.includes('/admin/category'))
    return jsonResponse([
      { id: 'cat-1', name: 'HS', slug: 'hs', enabled: true, createdAt: iso, updatedAt: iso },
    ]);
  if (url.includes('/bootstrap'))
    return jsonResponse({ features: [publishedFeature, unpublishedFeature] });

  // Cadastro: POST /admin/feature devolve o recurso criado (como o backend).
  if (method === 'POST' && url.endsWith('/admin/resource/res-1/version'))
    return jsonResponse({ ok: true, version: '1.1.0' }, 201);
  if (method === 'POST' && url.endsWith('/admin/resource'))
    return jsonResponse({ id: 'res-3', filename: 'novo.3105' }, 201);
  if (method === 'POST' && url.endsWith('/admin/feature'))
    return jsonResponse({ id: 'feat-3', name: 'HS CRIADO', resources: [] }, 201);
  if (method === 'PUT' && url.includes('/admin/feature/feat-1'))
    return jsonResponse(publishedFeature);
  if (method === 'POST' && url.includes('/admin/patch/feat-1/unpublish'))
    return jsonResponse({ removed: 1, publishedVersion: 4 });
  if (method === 'POST' && url.includes('/admin/patch/feat-2/publish'))
    return jsonResponse({
      published: true,
      featureId: 'feat-2',
      resourceId: 'res-2',
      version: '1.0.0',
      publishedVersion: 5,
    });

  if (method === 'GET' && url.endsWith('/admin/feature/feat-1'))
    return jsonResponse(publishedFeature);
  if (method === 'GET' && url.endsWith('/admin/feature'))
    return jsonResponse({ features: [publishedFeature, unpublishedFeature] });

  return jsonResponse({});
};

/** Pacote .3105 VÁLIDO no cliente: magic bytes 3105PATCH\0 + payload. */
const validPatchFile = (name = 'pacote.3105') => {
  const magic = new TextEncoder().encode('3105PATCH\0');
  const payload = new TextEncoder().encode('bplist00-payload-de-teste');
  const bytes = new Uint8Array(magic.length + payload.length);
  bytes.set(magic, 0);
  bytes.set(payload, magic.length);
  return new File([bytes], name, { type: 'application/octet-stream' });
};

const goToPatchesTab = async (user: ReturnType<typeof userEvent.setup>) => {
  render(<App />);
  await screen.findByText('Dashboard — Visão Geral');
  await user.click(screen.getByRole('button', { name: /Gestão de HS/ }));
  // O mesmo texto aparece no Header e na tabela — escopo ao title da view.
  await screen.findByText('Gestão de HS — Recursos do Catálogo', {
    selector: '.table-title',
  });
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.setItem('zrok_admin_token', 'token-de-teste');
  localStorage.setItem(
    'zrok_admin_user',
    JSON.stringify({ id: '1', username: 'admin', role: 'ADMIN' })
  );
  fetchMock = vi.fn(route);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Missão 21 — fluxos do painel web (Gestão de HS)', () => {
  test('cadastro: cria o HS e envia o primeiro pacote .3105 (POST /admin/feature + POST /admin/resource)', async () => {
    const user = userEvent.setup();
    await goToPatchesTab(user);

    await user.click(await screen.findByRole('button', { name: '+ Novo HS' }));
    await user.type(screen.getByPlaceholderText('ex.: HS ALTO'), 'HS CRIADO');
    await user.type(
      screen.getByPlaceholderText('Descrição do que este HS faz…'),
      'cadastro via Missão 21'
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, validPatchFile());
    // jsdom marca input[type=file][required] como inválido mesmo com arquivo
    // selecionado (limitação do jsdom — mesma adotada em navigation.test):
    // fireEvent.submit dispara o MESMO handleSave real.
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);

    // Toast de sucesso do fluxo completo (cadastro + upload).
    expect(
      await screen.findByText('HS criado e pacote .3105 enviado com sucesso!')
    ).toBeInTheDocument();

    // POST /admin/feature com os metadados.
    const createCall = fetchMock.mock.calls.find(
      (c: any[]) => String(c[0]).endsWith('/admin/feature') && c[1]?.method === 'POST'
    );
    expect(createCall).toBeTruthy();
    const createBody = JSON.parse(String(createCall![1].body));
    expect(createBody.name).toBe('HS CRIADO');
    expect(createBody.description).toBe('cadastro via Missão 21');
    expect(createBody.categoryId).toBe('cat-1');
    expect(createBody.enabled).toBe(true);

    // POST /admin/resource com FormData: featureId devolvido + arquivo.
    const uploadCall = fetchMock.mock.calls.find(
      (c: any[]) => String(c[0]).endsWith('/admin/resource') && c[1]?.method === 'POST'
    );
    expect(uploadCall).toBeTruthy();
    const formData = uploadCall![1].body as FormData;
    expect(formData.get('featureId')).toBe('feat-3');
    const uploaded = formData.get('file') as File;
    expect(uploaded).toBeTruthy();
    expect(uploaded.name).toBe('pacote.3105');
  });

  test('metadados: Editar → PUT /admin/feature/:id com os campos atualizados', async () => {
    const user = userEvent.setup();
    await goToPatchesTab(user);

    const row = (await screen.findByText('HS ALTO')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Editar' }));

    const nameInput = screen.getByPlaceholderText('ex.: HS ALTO') as HTMLInputElement;
    expect(nameInput.value).toBe('HS ALTO');
    await user.clear(nameInput);
    await user.type(nameInput, 'HS ALTO RENOMEADO');
    await user.click(screen.getByRole('button', { name: 'Atualizar HS' }));

    expect(await screen.findByText('HS atualizado com sucesso!')).toBeInTheDocument();

    const putCall = fetchMock.mock.calls.find(
      (c: any[]) =>
        String(c[0]).includes('/admin/feature/feat-1') && c[1]?.method === 'PUT'
    );
    expect(putCall).toBeTruthy();
    const body = JSON.parse(String(putCall![1].body));
    expect(body.name).toBe('HS ALTO RENOMEADO');
    expect(body.description).toContain('HS acima da cabeça');
    // ID permanente: a URL usa o id original (não há recriação).
    expect(String(putCall![0])).toContain('/admin/feature/feat-1');
  });

  test('versões: substituir o pacote no Editar cria nova versão (POST /admin/resource/:id/version)', async () => {
    const user = userEvent.setup();
    await goToPatchesTab(user);

    const row = (await screen.findByText('HS ALTO')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Editar' }));

    // HS já tem resource → o arquivo vira NOVA VERSÃO (histórico preservado).
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, validPatchFile('substituicao.3105'));
    await user.click(screen.getByRole('button', { name: 'Atualizar HS' }));

    expect(await screen.findByText('HS atualizado com sucesso!')).toBeInTheDocument();

    const versionCall = fetchMock.mock.calls.find(
      (c: any[]) =>
        String(c[0]).endsWith('/admin/resource/res-1/version') && c[1]?.method === 'POST'
    );
    expect(versionCall).toBeTruthy();
    const formData = versionCall![1].body as FormData;
    expect((formData.get('file') as File).name).toBe('substituicao.3105');
    // E NÃO criou um resource novo (substituição = versão do existente).
    const newResourceCall = fetchMock.mock.calls.find(
      (c: any[]) =>
        String(c[0]).endsWith('/admin/resource') &&
        c[1]?.method === 'POST' &&
        !String(c[0]).includes('/version')
    );
    expect(newResourceCall).toBeFalsy();
  });

  test('publicar: botão Publicar chama POST /admin/patch/:id/publish e avisa o operador', async () => {
    const user = userEvent.setup();
    await goToPatchesTab(user);

    // feat-2 não está no catálogo fake → botão "Publicar".
    const row = (await screen.findByText('HS NOVO')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Publicar' }));

    expect(
      await screen.findByText(/"HS NOVO" publicado no catálogo iOS \(versão 1\.0\.0 · catálogo v5\)/)
    ).toBeInTheDocument();

    const publishCall = fetchMock.mock.calls.find(
      (c: any[]) =>
        String(c[0]).includes('/admin/patch/feat-2/publish') && c[1]?.method === 'POST'
    );
    expect(publishCall).toBeTruthy();
  });

  test('despublicar: confirmação → POST /admin/patch/:id/unpublish + aviso com a nova versão', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await goToPatchesTab(user);

    // feat-1 está no catálogo fake → botão "Despublicar".
    const row = (await screen.findByText('HS ALTO')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Despublicar' }));

    expect(
      await screen.findByText(/"HS ALTO" despublicado do catálogo \(catálogo v4\)/)
    ).toBeInTheDocument();

    const call = fetchMock.mock.calls.find(
      (c: any[]) =>
        String(c[0]).includes('/admin/patch/feat-1/unpublish') && c[1]?.method === 'POST'
    );
    expect(call).toBeTruthy();
  });

  test('erros: falha da API no cadastro mostra toast de erro e NÃO envia o pacote', async () => {
    const user = userEvent.setup();
    // O POST /admin/feature falha com a mensagem do backend.
    fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/admin/feature')) {
        return jsonResponse({ error: 'nome duplicado no catálogo' }, 400);
      }
      return route(input, init);
    });

    await goToPatchesTab(user);
    await user.click(await screen.findByRole('button', { name: '+ Novo HS' }));
    await user.type(screen.getByPlaceholderText('ex.: HS ALTO'), 'HS REPETIDO');
    await user.type(
      screen.getByPlaceholderText('Descrição do que este HS faz…'),
      'deve falhar'
    );
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, validPatchFile());
    // Mesma limitação do jsdom de input[type=file][required] dos testes
    // existentes: submit via fireEvent chama o handleSave real.
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);

    // A mensagem de erro do backend chega ao operador (toast type=error).
    expect(await screen.findByText('nome duplicado no catálogo')).toBeInTheDocument();

    // Como o cadastro falhou, o upload do pacote NUNCA é disparado.
    const uploadCall = fetchMock.mock.calls.find(
      (c: any[]) =>
        String(c[0]).endsWith('/admin/resource') && c[1]?.method === 'POST'
    );
    expect(uploadCall).toBeFalsy();

    // E o modal continua aberto para correção (não finge sucesso).
    expect(screen.getByText('Novo HS (pacote .3105)')).toBeInTheDocument();
  });
});
