/**
 * Missão 17.9 — Testes de navegação, gestão de HS/patches e separação de
 * responsabilidades do painel.
 *
 * Cobre:
 *  - as Áreas permitidas (HS/recursos, patches .3105, configurações);
 *  - navegação dos cards do Dashboard para abas válidas;
 *  - ausência de gestão de keys/licenças no painel (reservada ao bot);
 *  - Dashboard com contagens REAIS vinda do backend (não inventadas);
 *  - busca/filtro na Gestão de HS;
 *  - despublicação (POST /admin/patch/:id/unpublish);
 *  - validação de magic bytes .3105 no cliente (sem contornar o servidor).
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const iso = '2026-12-17T00:00:00.000Z';

/** HS fake com resource + versão (formato real de GET /admin/feature). */
const fakeFeature = {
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
      createdAt: iso,
      updatedAt: iso,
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

/** Router de respostas fake: devolve o formato que cada endpoint real retorna. */
const route = async (input: unknown): Promise<Response> => {
  const url = String(input);
  if (url.includes('/api/health')) return jsonResponse({ status: 'ok' });
  if (url.includes('/config/published'))
    return jsonResponse({
      version: 3,
      publishedAt: iso,
      config: { tabs: [{ elements: [{ resourceId: 'res-1' }] }] },
    });
  if (url.includes('/admin/category'))
    return jsonResponse([
      { id: 'cat-1', name: 'HS', slug: 'hs', enabled: true, createdAt: iso, updatedAt: iso },
    ]);
  if (url.includes('/bootstrap')) return jsonResponse({ features: [fakeFeature] });
  if (url.includes('/admin/resource')) return jsonResponse({ resources: [] });
  if (url.includes('/admin/feature')) return jsonResponse({ features: [fakeFeature] });
  if (url.includes('/admin/config')) return jsonResponse({ draft: null });
  if (url.includes('/admin/license')) return jsonResponse({ licenses: [] });
  return jsonResponse({});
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

describe('estrutura de navegação (Áreas 4 e 6)', () => {
  test('sidebar expõe dashboard, recursos/patches e configurações (estrutura Missão 30)', async () => {
    render(<App />);

    for (const label of ['Dashboard', 'Recursos e Patches', 'Configurações']) {
      expect(screen.getByRole('button', { name: new RegExp(label) })).toBeInTheDocument();
    }
    // Estruturas descontinuadas não podem reaparecer na navegação.
    expect(screen.queryByRole('button', { name: /Categorias/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Catálogo iOS/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Gestão de HS/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Patches \.3105/ })).toBeNull();
  });

  test('painel NÃO expõe nenhuma tela de keys ou licenças (reservadas ao bot)', async () => {
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    const sidebarLabels = screen
      .getAllByRole('button')
      .map((b) => b.textContent || '');
    expect(sidebarLabels.join(' ')).not.toMatch(/licen|key/i);
    expect(screen.queryByText(/generate license/i)).toBeNull();
    expect(screen.queryByText(/license keys/i)).toBeNull();
  });

  test('nenhuma chamada HTTP de licença é feita pelo painel', async () => {
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    const licenseCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/admin/license')
    );
    expect(licenseCalls).toHaveLength(0);
  });
});

describe('correção do Dashboard — navegação para abas válidas', () => {
  test('card de patches .3105 leva para a aba Recursos e Patches (não deixa conteúdo vazio)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    // Subtítulo único do card evita ambiguidade com o rótulo da sidebar.
    const card = screen.getByText('Pacotes enviados ao backend').closest('.card');
    expect(card).not.toBeNull();
    await user.click(card!);

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Recursos e Patches — HS e arquivos .3105'
      )
    );
  });

  test('card de HS leva para a aba Recursos e Patches', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByText('HS Ativos'));

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Recursos e Patches — HS e arquivos .3105'
      )
    );
  });

  test('botão Ver recursos leva para a aba Recursos e Patches', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: 'Ver recursos' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Recursos e Patches — HS e arquivos .3105'
      )
    );
  });

  test('todo título de aba existe (nenhum header renderiza vazio)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    const tabs = ['Dashboard', 'Recursos e Patches', 'Configurações'];
    for (const tab of tabs) {
      await user.click(screen.getByRole('button', { name: new RegExp(tab) }));
      const heading = await screen.findByRole('heading', { level: 1 });
      expect(heading.textContent).toBeTruthy();
      expect(heading.textContent).not.toBe('undefined');
    }
  });
});

describe('conteúdo das áreas', () => {
  test('aba Recursos e Patches renderiza o gerenciamento de uploads .3105 (Área 4)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: /Recursos e Patches/ }));

    // Fluxo único: título da view + ação de cadastro (modal contém o input de upload .3105).
    expect(
      await screen.findByText('Recursos e Patches', { selector: '.table-title' })
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '+ Novo HS' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ Novo HS' }));
    expect(await screen.findByText('Novo HS (pacote .3105)')).toBeInTheDocument();
    expect(document.querySelector('form input[type="file"]')).not.toBeNull();
  });

  test('aba Settings renderiza informações somente leitura (Área 6)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: /Configurações/ }));

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Configurações'
    );
    // Sem campos editáveis de segredo no navegador.
    expect(screen.queryByLabelText(/token/i)).toBeNull();
    expect(screen.queryByLabelText(/secret/i)).toBeNull();
  });

  test('Header exibe status REAL da API (não um badge fixo)', async () => {
    render(<App />);

    expect(await screen.findByText('API Online')).toBeInTheDocument();
  });

  test('Header mostra API Offline quando o backend cai', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/api/health')) throw new Error('ECONNREFUSED');
      return route(input);
    });

    render(<App />);

    expect(await screen.findByText('API Offline')).toBeInTheDocument();
  });
});

describe('Missão 17.9 — dados reais, filtros, despublicação e validação', () => {
  test('Dashboard exibe contagens REAIS do backend (1 HS ativo, 1 publicado)', async () => {
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    // Contagens derivadas das listagens reais — nada fixo/inventado.
    await waitFor(() => {
      expect(screen.getByText('HS Ativos').parentElement).toHaveTextContent('1');
      expect(screen.getByText('Publicados').parentElement).toHaveTextContent('1');
    });
    // "Últimas alterações" usa updatedAt do backend.
    expect(await screen.findByText('Últimas alterações')).toBeInTheDocument();
    expect(screen.getByText('HS ALTO')).toBeInTheDocument();
  });

  test('Dashboard mostra estado de erro + "Tentar novamente" se o backend falhar', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/admin/feature')) throw new Error('ECONNREFUSED');
      return route(input);
    });

    render(<App />);

    expect(await screen.findByText('Falha ao carregar o dashboard')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });

  test('Gestão de HS: busca filtra a lista (filtro de cliente)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: /Recursos e Patches/ }));
    expect(await screen.findByText('HS ALTO')).toBeInTheDocument();

    const search = screen.getByLabelText('Buscar HS');
    await user.type(search, 'nome-que-nao-existe');

    await waitFor(() =>
      expect(screen.getByText('Nenhum HS corresponde à busca/filtro.')).toBeInTheDocument()
    );
  });

  test('Gestão de HS: botão Despublicar chama POST /admin/patch/:id/unpublish', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: /Recursos e Patches/ }));
    const unpublishBtn = await screen.findByRole('button', { name: 'Despublicar' });
    await user.click(unpublishBtn);

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        (c: any[]) =>
          String(c[0]).includes('/admin/patch/feat-1/unpublish') &&
          c[1]?.method === 'POST'
      );
      expect(call).toBeTruthy();
    });
  });

  test('Gestão de HS: HS publicado exibe badge "Publicado"', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: /Recursos e Patches/ }));

    // O resource res-1 está no config published fake -> badge de publicação.
    expect(await screen.findByText('✔ Publicado')).toBeInTheDocument();
  });

  test('upload recusa arquivo SEM magic bytes 3105PATCH\\0 antes de chamar o backend', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Dashboard — Visão Geral');

    await user.click(screen.getByRole('button', { name: /Recursos e Patches/ }));
    await user.click(await screen.findByRole('button', { name: '+ Novo HS' }));

    await user.type(screen.getByPlaceholderText('ex.: HS ALTO'), 'HS TESTE');
    await user.type(
      screen.getByPlaceholderText('Descrição do que este HS faz…'),
      'descrição de teste'
    );

    const invalid = new File(['not-a-patch'], 'fake.3105', {
      type: 'application/octet-stream',
    });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, invalid);

    // O jsdom marca input[type=file][required] como inválido mesmo com
    // arquivo selecionado (limitação do jsdom, não do navegador), o que
    // impediria o clique de disparar submit. fireEvent.submit chama o
    // MESMO handler real (handleSave) — a lógica testada é a mesma.
    const form = document.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);

    // Erro de validação exibido; NENHUMA chamada de criação ao backend.
    expect(
      await screen.findByText(/Magic bytes inválidos/)
    ).toBeInTheDocument();
    const createCalls = fetchMock.mock.calls.filter(
      (c: any[]) => String(c[0]).includes('/admin/feature') && c[1]?.method === 'POST'
    );
    expect(createCalls).toHaveLength(0);
  });
});
