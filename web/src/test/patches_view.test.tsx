/**
 * Missão 21 — Testes de integração de componente (Testing Library + jsdom)
 * para `components/views/PatchesView.tsx`.
 *
 * Cobre os fluxos exigidos pela missão:
 *  1. cadastro de patch (modal → createFeature → lista recarregada);
 *  2. upload de pacote .3105 válido (uploadResource com o arquivo);
 *  3. edição de metadados (updateFeature);
 *  4. publicação (publishPatch + badge "Publicado" após reload do catálogo);
 *  5. despublicação (unpublishPatch);
 *  6. nova versão do recurso (uploadResourceVersion);
 *  7. erro da API no cadastro (onNotify com tipo 'error' + modal aberto);
 *  8. upload para patch criado sem pacote (ramo uploadResource da edição).
 *
 * A API é 100% mockada no módulo (`vi.mock('../services/api')`, caminho
 * relativo ESTE arquivo) — nenhum fetch real, nenhuma rede.
 * A validação de magic bytes usa o utilitário REAL (`validatePatchFile`):
 * os arquivos de teste válidos começam com `3105PATCH\0`.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PatchesView from '../components/views/PatchesView';
import {
  getFeatures,
  getFeatureDetail,
  getCategories,
  getPublishedCatalog,
  createFeature,
  updateFeature,
  deleteFeature,
  restoreFeature,
  publishPatch,
  unpublishPatch,
  uploadResource,
  uploadResourceVersion,
} from '../services/api';
import type { Category, Feature, Resource, ResourceVersion } from '../types';

// Mock do módulo de API: todas as funções importadas por PatchesView viram
// vi.fn() — os testes definem as implementações em beforeEach.
vi.mock('../services/api', () => ({
  getFeatures: vi.fn(),
  getFeatureDetail: vi.fn(),
  getCategories: vi.fn(),
  getPublishedCatalog: vi.fn(),
  createFeature: vi.fn(),
  updateFeature: vi.fn(),
  deleteFeature: vi.fn(),
  restoreFeature: vi.fn(),
  publishPatch: vi.fn(),
  unpublishPatch: vi.fn(),
  uploadResource: vi.fn(),
  uploadResourceVersion: vi.fn(),
  createCategory: vi.fn(),
  downloadResourceFile: vi.fn(),
}));

const iso = '2026-12-17T00:00:00.000Z';

const category: Category = {
  id: 'cat-1',
  name: 'HS',
  slug: 'hs',
  enabled: true,
  createdAt: iso,
  updatedAt: iso,
};

const version: ResourceVersion = {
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
};

const resource: Resource = {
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
  versions: [version],
};

const featureWithResource: Feature = {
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
  category,
  resources: [resource],
};

/** Patch criado ainda sem nenhum pacote .3105 enviado. */
const featureWithoutResource: Feature = {
  ...featureWithResource,
  id: 'feat-2',
  name: 'HS SEM PACOTE',
  description: 'patch criado sem pacote',
  resources: [],
};

/** Feature devolvida pelo createFeature fake. */
const createdFeature: Feature = {
  id: 'feat-new',
  name: 'HS NOVO',
  description: 'novo',
  categoryId: 'cat-1',
  iconName: 'scope',
  enabled: true,
  status: 'GREEN',
  deletedAt: null,
  createdAt: iso,
  updatedAt: iso,
  category,
  resources: [],
};

/** Catálogo iOS publicado SEM o resource res-1 (nada publicado). */
const catalogEmpty = { version: 1, publishedAt: iso, config: { tabs: [] } };

/** Catálogo iOS publicado CONTENDO o resource res-1 (badge "Publicado"). */
const catalogPublished = {
  version: 2,
  publishedAt: iso,
  config: { tabs: [{ elements: [{ resourceId: 'res-1' }] }] },
};

/**
 * Pacote .3105 válido: extensão correta, não vazio e magic bytes
 * `3105PATCH\0` nos primeiros 10 bytes — passa no validatePatchFile REAL.
 */
const validPackage = (name = 'HS TESTE.3105') =>
  new File(['3105PATCH\0payload-do-pacote'], name, {
    type: 'application/octet-stream',
  });

const getForm = () => document.querySelector('form') as HTMLFormElement;
const getFileInput = () =>
  document.querySelector('form input[type="file"]') as HTMLInputElement;

async function openCreateModal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '+ Novo HS' }));
  expect(screen.getByText('Novo HS (pacote .3105)')).toBeInTheDocument();
  await user.type(screen.getByPlaceholderText('ex.: HS ALTO'), 'HS NOVO');
  await user.type(
    screen.getByPlaceholderText('Descrição do que este HS faz…'),
    'patch criado no teste'
  );
}

let onNotify: (msg: string, type?: 'success' | 'error') => void;

beforeEach(() => {
  onNotify = vi.fn<(msg: string, type?: 'success' | 'error') => void>();
  vi.mocked(getFeatures).mockResolvedValue({ features: [] });
  vi.mocked(getFeatureDetail).mockResolvedValue(featureWithResource);
  vi.mocked(getCategories).mockResolvedValue([category]);
  vi.mocked(getPublishedCatalog).mockResolvedValue(catalogEmpty);
  vi.mocked(createFeature).mockResolvedValue(createdFeature);
  vi.mocked(updateFeature).mockResolvedValue(featureWithResource);
  vi.mocked(deleteFeature).mockResolvedValue({
    removed: true,
    featureId: 'feat-1',
    removedFromCatalog: 0,
    preserved: { resources: 1, versions: 1 },
    recentDownloads: 0,
    restorableVia: '/admin/feature/feat-1/restore',
  });
  vi.mocked(restoreFeature).mockResolvedValue(featureWithResource);
  vi.mocked(publishPatch).mockResolvedValue({
    published: true,
    featureId: 'feat-1',
    resourceId: 'res-1',
    version: '1.0.0',
    publishedVersion: 4,
  });
  vi.mocked(unpublishPatch).mockResolvedValue({
    unpublished: true,
    featureId: 'feat-1',
    removed: 1,
    publishedVersion: 3,
  });
  vi.mocked(uploadResource).mockResolvedValue(resource);
  vi.mocked(uploadResourceVersion).mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Missão 21 — PatchesView: fluxos de gestão de HS', () => {
  test('cadastro: modal → createFeature com os dados do formulário e lista recarregada', async () => {
    const user = userEvent.setup();
    render(<PatchesView onNotify={onNotify} />);

    expect(await screen.findByText(/Nenhum HS cadastrado ainda/)).toBeInTheDocument();

    await openCreateModal(user);
    await user.upload(getFileInput(), validPackage());
    fireEvent.submit(getForm());

    // 1) createFeature chamado com o payload do formulário
    await waitFor(() => {
      expect(createFeature).toHaveBeenCalledTimes(1);
      expect(createFeature).toHaveBeenCalledWith({
        name: 'HS NOVO',
        description: 'patch criado no teste',
        categoryId: 'cat-1',
        iconName: 'scope',
        enabled: true,
        status: 'GREEN',
      });
    });

    // 2) lista recarregada (2ª chamada de getFeatures após o sucesso)
    await waitFor(() =>
      expect(vi.mocked(getFeatures).mock.calls.length).toBeGreaterThanOrEqual(2)
    );

    expect(onNotify).toHaveBeenCalledWith(
      'HS criado e pacote .3105 enviado com sucesso!'
    );
    // modal fechado após o sucesso
    expect(screen.queryByText('Novo HS (pacote .3105)')).toBeNull();
  });

  test('upload: pacote .3105 válido é enviado via uploadResource com o arquivo selecionado', async () => {
    const user = userEvent.setup();
    render(<PatchesView onNotify={onNotify} />);

    expect(await screen.findByText(/Nenhum HS cadastrado ainda/)).toBeInTheDocument();

    await openCreateModal(user);
    const file = validPackage('PACOTE-NOVO.3105');
    await user.upload(getFileInput(), file);
    fireEvent.submit(getForm());

    await waitFor(() => expect(uploadResource).toHaveBeenCalledTimes(1));

    const formData = vi.mocked(uploadResource).mock.calls[0][0];
    expect(formData).toBeInstanceOf(FormData);
    const sent = formData.get('file');
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).name).toBe('PACOTE-NOVO.3105');
    expect(formData.get('featureId')).toBe('feat-new');
    expect(formData.get('targetBundleId')).toBe(
      'com.apple.mobile.MobileHouseArrest'
    );

    // validação do cliente passou (magic bytes reais) — sem notificação de erro
    expect(onNotify).toHaveBeenCalledWith(
      'HS criado e pacote .3105 enviado com sucesso!'
    );
    expect(onNotify).not.toHaveBeenCalledWith(expect.anything(), 'error');
  });

  test('metadados: editar patch existente chama updateFeature com os dados do formulário', async () => {
    const user = userEvent.setup();
    vi.mocked(getFeatures).mockResolvedValue({ features: [featureWithResource] });
    render(<PatchesView onNotify={onNotify} />);

    await screen.findByText('HS ALTO');
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByText('Editar HS')).toBeInTheDocument();
    // patch JÁ tem pacote → substituição vira nova versão (não recria recurso)
    expect(
      screen.getByText(/Substituir \.3105 \(cria nova versão/)
    ).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText('ex.: HS ALTO');
    await user.clear(nameInput);
    await user.type(nameInput, 'HS ALTO RENOMEADO');

    fireEvent.submit(getForm());

    await waitFor(() =>
      expect(updateFeature).toHaveBeenCalledWith('feat-1', {
        name: 'HS ALTO RENOMEADO',
        description: 'HS acima da cabeça do inimigo',
        categoryId: 'cat-1',
        iconName: 'scope',
        status: 'GREEN',
      })
    );
    // sem arquivo selecionado → nenhuma versão enviada
    expect(uploadResourceVersion).not.toHaveBeenCalled();
    expect(uploadResource).not.toHaveBeenCalled();
    expect(onNotify).toHaveBeenCalledWith('HS atualizado com sucesso!');
    await waitFor(() =>
      expect(vi.mocked(getFeatures).mock.calls.length).toBeGreaterThanOrEqual(2)
    );
  });

  test('publicar: chama publishPatch e o badge "Publicado" aparece após reload com o resourceId no catálogo', async () => {
    const user = userEvent.setup();
    let published = false;
    vi.mocked(getFeatures).mockResolvedValue({ features: [featureWithResource] });
    vi.mocked(getPublishedCatalog).mockImplementation(() =>
      Promise.resolve(published ? catalogPublished : catalogEmpty)
    );
    vi.mocked(publishPatch).mockImplementation(() => {
      published = true;
      return Promise.resolve({
        published: true,
        featureId: 'feat-1',
        resourceId: 'res-1',
        version: '1.0.0',
        publishedVersion: 4,
      });
    });

    render(<PatchesView onNotify={onNotify} />);
    await screen.findByText('HS ALTO');
    expect(screen.getByText('○ Não publicado')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() => expect(publishPatch).toHaveBeenCalledWith('feat-1'));

    // após o reload, o catálogo fake contém res-1 → badge muda para "Publicado"
    expect(await screen.findByText('✔ Publicado')).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(
      expect.stringContaining('publicado no catálogo iOS')
    );
    expect(screen.getByRole('button', { name: 'Despublicar' })).toBeInTheDocument();
  });

  test('despublicar: confirmação → unpublishPatch e volta para "Não publicado"', async () => {
    const user = userEvent.setup();
    let published = true;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(getFeatures).mockResolvedValue({ features: [featureWithResource] });
    vi.mocked(getPublishedCatalog).mockImplementation(() =>
      Promise.resolve(published ? catalogPublished : catalogEmpty)
    );
    vi.mocked(unpublishPatch).mockImplementation(() => {
      published = false;
      return Promise.resolve({
        unpublished: true,
        featureId: 'feat-1',
        removed: 1,
        publishedVersion: 3,
      });
    });

    render(<PatchesView onNotify={onNotify} />);
    expect(await screen.findByText('✔ Publicado')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Despublicar' }));

    await waitFor(() => expect(unpublishPatch).toHaveBeenCalledWith('feat-1'));
    expect(window.confirm).toHaveBeenCalled();

    // reload sem o resourceId no catálogo → badge volta para "Não publicado"
    expect(await screen.findByText('○ Não publicado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publicar' })).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith(
      expect.stringContaining('despublicado do catálogo')
    );
  });

  test('versões: substituir o .3105 de um patch existente chama uploadResourceVersion com o resource', async () => {
    const user = userEvent.setup();
    vi.mocked(getFeatures).mockResolvedValue({ features: [featureWithResource] });
    render(<PatchesView onNotify={onNotify} />);

    await screen.findByText('HS ALTO');
    await user.click(screen.getByRole('button', { name: 'Editar' }));

    const file = validPackage('HS ALTO v2.3105');
    await user.upload(getFileInput(), file);
    fireEvent.submit(getForm());

    await waitFor(() => expect(uploadResourceVersion).toHaveBeenCalledTimes(1));

    const [resourceId, formData] = vi.mocked(uploadResourceVersion).mock.calls[0];
    expect(resourceId).toBe('res-1');
    expect(formData).toBeInstanceOf(FormData);
    const sent = formData.get('file');
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).name).toBe('HS ALTO v2.3105');

    // os metadados são salvos antes da nova versão (mesmo handleSave)
    expect(updateFeature).toHaveBeenCalledWith(
      'feat-1',
      expect.objectContaining({ name: 'HS ALTO' })
    );
    expect(uploadResource).not.toHaveBeenCalled();
    expect(onNotify).toHaveBeenCalledWith('HS atualizado com sucesso!');
  });

  test('erro da API no cadastro: onNotify recebe a mensagem com tipo "error" e o modal permanece aberto', async () => {
    const user = userEvent.setup();
    vi.mocked(createFeature).mockRejectedValue(
      new Error('Já existe um HS com este nome')
    );
    render(<PatchesView onNotify={onNotify} />);

    expect(await screen.findByText(/Nenhum HS cadastrado ainda/)).toBeInTheDocument();

    await openCreateModal(user);
    await user.upload(getFileInput(), validPackage());
    fireEvent.submit(getForm());

    // mensagem de erro da API repassada com tipo 'error' (o toast é do App)
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith(
        'Já existe um HS com este nome',
        'error'
      )
    );

    // falhou antes do upload → nada enviado, modal continua aberto, sem reload
    expect(uploadResource).not.toHaveBeenCalled();
    expect(screen.getByText('Novo HS (pacote .3105)')).toBeInTheDocument();
    expect(vi.mocked(getFeatures).mock.calls).toHaveLength(1);
  });

  test('upload para patch criado sem pacote: edição chama uploadResource (cria o recurso)', async () => {
    const user = userEvent.setup();
    vi.mocked(getFeatures).mockResolvedValue({
      features: [featureWithoutResource],
    });
    render(<PatchesView onNotify={onNotify} />);

    await screen.findByText('HS SEM PACOTE');
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByText('Enviar .3105 para este HS')).toBeInTheDocument();

    await user.upload(getFileInput(), validPackage('HS SEM PACOTE.3105'));
    fireEvent.submit(getForm());

    await waitFor(() => expect(uploadResource).toHaveBeenCalledTimes(1));

    const formData = vi.mocked(uploadResource).mock.calls[0][0];
    expect(formData.get('featureId')).toBe('feat-2');
    const sent = formData.get('file');
    expect((sent as File).name).toBe('HS SEM PACOTE.3105');
    // sem resource anterior → NÃO vira versão
    expect(uploadResourceVersion).not.toHaveBeenCalled();
    expect(updateFeature).toHaveBeenCalledWith(
      'feat-2',
      expect.objectContaining({ name: 'HS SEM PACOTE' })
    );
    expect(onNotify).toHaveBeenCalledWith('HS atualizado com sucesso!');
  });
});
