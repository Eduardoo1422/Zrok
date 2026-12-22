import React, { useEffect, useState } from 'react';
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
  createCategory,
  downloadResourceFile,
} from '../../services/api';
import type { Category, Feature, Resource, ResourceVersion } from '../../types';
import { formatBytes, validatePatchFile } from '../../utils/format';

interface PatchesViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

/**
 * Recursos e Patches — fluxo ÚNICO de administração dos recursos do catálogo.
 *
 * Antes existiam duas telas ("Gestão de HS" e "Patches .3105") que administravam
 * as duas metades da MESMA entidade: o HS é o registro (`Feature`) e o arquivo
 * `.3105` é o pacote (`Resource`/`ResourceVersion`) associado a ele. Aqui elas
 * foram unificadas num único fluxo:
 *   visualizar → cadastrar → editar → enviar/validar .3105 → associar →
 *   versionar → publicar/despublicar → ver informações e histórico → baixar.
 *
 * Campos técnicos (`Target Bundle ID`, `Target Relative Path`, `Icon Name`)
 * continuam enviados ao backend com seus valores padrão — são obrigatórios no
 * contrato de upload — mas não são expostos ao administrador.
 */

/** Valores internos obrigatórios no contrato de upload (`resourceCreateSchema`). */
const DEFAULT_TARGET_BUNDLE_ID = 'com.apple.mobile.MobileHouseArrest';
const DEFAULT_TARGET_RELATIVE_PATH = 'Documents/patch.plist';
const DEFAULT_ICON_NAME = 'scope';

/** Slug simples e determinístico (mesma regra usada pela tela antiga de categorias). */
function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Newest (resource, version) pair across all resources of a patch. */
function getLatest(feat: Feature): { resource?: Resource; version?: string } {
  let best: { resource?: Resource; version?: string } = {};
  let bestTs = -1;
  for (const r of feat.resources || []) {
    const v = r.versions && r.versions[0];
    const ts = v ? new Date(v.createdAt).getTime() : 0;
    if (ts >= bestTs) {
      bestTs = ts;
      best = { resource: r, version: v?.version };
    }
  }
  return best;
}

function formatSize(bytes?: number): string {
  return formatBytes(bytes);
}

export default function PatchesView({ onNotify }: PatchesViewProps) {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingFeature, setEditingFeature] = useState<Feature | null>(null);
  const [detailFeature, setDetailFeature] = useState<Feature | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Form state — somente campos do fluxo administrativo real (nome, descrição,
  // categoria, status operacional, arquivo .3105). Target Bundle ID, Target
  // Relative Path e Icon Name NÃO são expostos: seguem os valores padrão
  // internos porque o contrato de upload/criação os exige.
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [iconName, setIconName] = useState(DEFAULT_ICON_NAME);
  const [status, setStatus] = useState<'GREEN' | 'YELLOW' | 'RED'>('GREEN');
  const [file, setFile] = useState<File | null>(null);
  // Nova versão do .3105 (substituição): campos opcionais do backend.
  const [newVersion, setNewVersion] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  // Categorias são criadas aqui de forma inline: a tela dedicada foi removida,
  // mas o backend exige categoria para cadastrar um HS.
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Missão 17.9: busca/filtro no cliente (o backend não expõe query params de
  // busca/paginação — documentado em AUDITORIA_PAINEL_WEB_17_9.md).
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<
    'all' | 'active' | 'disabled' | 'archived' | 'published'
  >('all');
  // Resource ids presentes no catálogo iOS publicado (GET /config/published).
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [unpublishingId, setUnpublishingId] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    try {
      const [featData, catData, pub] = await Promise.all([
        getFeatures(),
        getCategories(),
        getPublishedCatalog().catch(() => null),
      ]);
      setFeatures(featData.features || []);
      setCategories(catData || []);
      const ids = new Set<string>();
      const tabs: any[] = pub?.config?.tabs || [];
      for (const tab of tabs) {
        for (const el of tab.elements || []) {
          if (el?.resourceId) ids.add(el.resourceId);
        }
      }
      setPublishedIds(ids);
      if (catData && catData.length > 0 && !categoryId) {
        setCategoryId(catData[0].id);
      }
    } catch (err: any) {
      onNotify(err.message || 'Falha ao carregar HS', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function openCreateModal() {
    setEditingFeature(null);
    setName('');
    setDescription('');
    setIconName(DEFAULT_ICON_NAME);
    setStatus('GREEN');
    setFile(null);
    setNewVersion('');
    setReleaseNotes('');
    setNewCategoryName('');
    if (categories.length > 0) setCategoryId(categories[0].id);
    setShowModal(true);
  }

  function openEditModal(feat: Feature) {
    setEditingFeature(feat);
    setName(feat.name);
    setDescription(feat.description);
    setCategoryId(feat.categoryId);
    setIconName(feat.iconName || DEFAULT_ICON_NAME);
    setStatus((feat.status as any) || 'GREEN');
    setFile(null);
    setNewVersion('');
    setReleaseNotes('');
    setNewCategoryName('');
    setShowModal(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (file) {
      // Validação no cliente com as MESMAS regras do backend (magic bytes,
      // extensão, tamanho). Não substitui a validação do servidor.
      const fileErr = await validatePatchFile(file);
      if (fileErr) {
        onNotify(fileErr, 'error');
        return;
      }
    }
    setSubmitting(true);
    try {
      if (editingFeature) {
        // Rename / metadata / category / status (permanent id unchanged)
        await updateFeature(editingFeature.id, {
          name,
          description,
          categoryId,
          iconName,
          status,
        });
        if (file) {
          const formData = new FormData();
          const latest = getLatest(editingFeature);
          if (latest.resource) {
            // Replace = NEW VERSION of the existing resource (history kept)
            formData.append('file', file);
            if (newVersion.trim()) formData.append('version', newVersion.trim());
            if (releaseNotes.trim()) formData.append('releaseNotes', releaseNotes.trim());
            await uploadResourceVersion(latest.resource.id, formData);
          } else {
            // Patch was created without a package yet: first upload creates it.
            // Target bundle/path são internos: obrigatórios no contrato de
            // upload, sem necessidade de expor ao administrador.
            formData.append('featureId', editingFeature.id);
            formData.append('targetBundleId', DEFAULT_TARGET_BUNDLE_ID);
            formData.append('targetRelativePath', DEFAULT_TARGET_RELATIVE_PATH);
            formData.append('file', file);
            await uploadResource(formData);
          }
        }
        onNotify('HS atualizado com sucesso!');
      } else {
        // Create new patch (requires the first .3105 package)
        if (!file) {
          onNotify('Selecione um arquivo .3105 para enviar.', 'error');
          setSubmitting(false);
          return;
        }
        const feature = await createFeature({
          name,
          description,
          categoryId,
          iconName,
          enabled: true,
          status,
        });

        const formData = new FormData();
        formData.append('featureId', feature.id);
        formData.append('targetBundleId', DEFAULT_TARGET_BUNDLE_ID);
        formData.append('targetRelativePath', DEFAULT_TARGET_RELATIVE_PATH);
        formData.append('file', file);

        await uploadResource(formData);
        onNotify('HS criado e pacote .3105 enviado com sucesso!');
      }

      setShowModal(false);
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Operation failed', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleAvailability(feat: Feature) {
    setBusyId(feat.id);
    try {
      await updateFeature(feat.id, { enabled: !feat.enabled });
      onNotify(feat.enabled
        ? `"${feat.name}" disabled — no longer available.`
        : `"${feat.name}" enabled — available again.`);
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Falha ao alterar disponibilidade', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handlePublish(feat: Feature) {
    setBusyId(feat.id);
    try {
      const result = await publishPatch(feat.id);
      onNotify(`"${feat.name}" publicado no catálogo iOS (versão ${result.version || '?'} · catálogo v${result.publishedVersion}).`);
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Falha ao publicar HS', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnpublish(feat: Feature) {
    if (
      !window.confirm(
        `Despublicar "${feat.name}" do catálogo iOS?\n\nOs elementos saem do draft e do published (versão do catálogo é incrementada). Arquivos, versões e o próprio HS são preservados.`
      )
    )
      return;
    setUnpublishingId(feat.id);
    try {
      const res = await unpublishPatch(feat.id);
      if (res.removed > 0) {
        onNotify(
          `"${feat.name}" despublicado do catálogo (catálogo v${res.publishedVersion}).`
        );
      } else {
        onNotify(`"${feat.name}" não estava publicado — nada a remover.`);
      }
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Falha ao despublicar HS', 'error');
    } finally {
      setUnpublishingId(null);
    }
  }

  async function handleRemove(feat: Feature) {
    if (!window.confirm(
      `Arquivar o HS "${feat.name}"?\n\nEle será arquivado (restaurável): recursos, histórico de versões e arquivos armazenados são preservados.`
    )) return;
    setBusyId(feat.id);
    try {
      const res = await deleteFeature(feat.id);
      const warn = res.recentDownloads > 0
        ? ` ⚠ ${res.recentDownloads} download(ns) nas últimas 48h.`
        : '';
      onNotify(`HS arquivado. ${res.preserved.versions} versão(ões) preservada(s) e restaurável(s).${warn}`);
      loadData();
    } catch (err: any) {
      const msg = String(err.message || '');
      if (msg.includes('PATCH_ENABLED')) {
        if (window.confirm('Este HS ainda está disponível. Desativar e arquivar agora?')) {
          try {
            await updateFeature(feat.id, { enabled: false });
            const res = await deleteFeature(feat.id);
            onNotify(`HS desativado e arquivado. ${res.preserved.versions} versão(ões) preservada(s) e restaurável(s).`);
            loadData();
          } catch (err2: any) {
            onNotify(err2.message || 'Falha ao arquivar HS', 'error');
          }
        }
      } else {
        onNotify(msg || 'Falha ao arquivar HS', 'error');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(feat: Feature) {
    if (!window.confirm(`Restaurar o HS "${feat.name}" para a lista administrativa?`)) return;
    setBusyId(feat.id);
    try {
      await restoreFeature(feat.id);
      onNotify(`"${feat.name}" restaurado. Reative a disponibilidade para publicá-lo novamente.`);
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Failed to restore patch', 'error');
    } finally {
      setBusyId(null);
    }
  }

  /** Cria uma categoria de forma inline (a tela dedicada foi removida). */
  async function handleCreateCategory() {
    const nm = newCategoryName.trim();
    if (!nm) return;
    const slug = slugify(nm);
    if (!slug) {
      onNotify('Informe um nome de categoria válido.', 'error');
      return;
    }
    setCreatingCategory(true);
    try {
      const cat = await createCategory({ name: nm, slug, enabled: true });
      setCategories((prev) => [...prev, cat]);
      setCategoryId(cat.id);
      setNewCategoryName('');
      onNotify(`Categoria "${cat.name}" criada e selecionada.`);
    } catch (err: any) {
      onNotify(err.message || 'Falha ao criar categoria', 'error');
    } finally {
      setCreatingCategory(false);
    }
  }

  /** Download do arquivo .3105 associado (quando permitido pelo backend). */
  async function handleDownload(res: Resource) {
    setBusyId(res.id);
    try {
      await downloadResourceFile(res.id, res.targetFilename || res.filename);
      onNotify('Download iniciado');
    } catch (err: any) {
      onNotify(err.message || 'Falha no download', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function openDetails(feat: Feature) {
    setDetailLoading(true);
    try {
      const full = await getFeatureDetail(feat.id);
      setDetailFeature(full);
    } catch (err: any) {
      onNotify(err.message || 'Failed to load patch details', 'error');
    } finally {
      setDetailLoading(false);
    }
  }

  function getStatusBadge(st: string = 'GREEN') {
    // Availability states (Missão 14) — each has defined behavior in the
    // panel AND in the API:
    //   GREEN  -> Disponível     (download/execução permitidos)
    //   YELLOW -> Em manutenção  (backend serve o download — contrato M14
    //                             test-pinado — mas o app iOS BLOQUEIA a
    //                             execução; ver ZrokPublishedTabsView)
    //   RED    -> Em desenvolvimento (download recusado com 409 no backend)
    //   enabled=false overrides everything -> Desativado (404 no backend)
    switch (st) {
      case 'GREEN':
        return <span className="badge badge-active">🟢 Disponível</span>;
      case 'YELLOW':
        return <span className="badge badge-warning">🟡 Em manutenção</span>;
      case 'RED':
        return <span className="badge badge-neutral">🔵 Em desenvolvimento</span>;
      default:
        return <span className="badge">🟢 Disponível</span>;
    }
  }

  function isPublished(feat: Feature): boolean {
    return (feat.resources || []).some((r) => publishedIds.has(r.id));
  }

  // Filtros (Missão 17.9): busca por nome/descrição/categoria + estado.
  const query = search.trim().toLowerCase();
  const matchesQuery = (f: Feature) =>
    !query ||
    f.name.toLowerCase().includes(query) ||
    (f.description || '').toLowerCase().includes(query) ||
    (f.category?.name || '').toLowerCase().includes(query);

  const filteredFeatures = features.filter((f) => {
    if (!matchesQuery(f)) return false;
    switch (stateFilter) {
      case 'active':
        return !f.deletedAt && f.enabled;
      case 'disabled':
        return !f.deletedAt && !f.enabled;
      case 'archived':
        return !!f.deletedAt;
      case 'published':
        return !f.deletedAt && isPublished(f);
      default:
        return true;
    }
  });

  const activeFeatures = filteredFeatures.filter((f) => !f.deletedAt);
  const archivedFeatures = filteredFeatures.filter((f) => f.deletedAt);

  const smallBtn = (label: string, onClick: () => void, color?: string, disabled?: boolean): React.ReactNode => (
    <button
      className="btn"
      style={{
        padding: '4px 10px',
        fontSize: '12px',
        marginRight: '6px',
        background: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        ...(color ? { color, borderColor: `${color}50` } : {}),
      }}
      onClick={onClick}
      disabled={disabled}
    >
      {label}
    </button>
  );

  return (
    <div className="content-body">
      <div className="table-container">
        <div className="table-header-row">
          <div>
            <div className="table-title">Recursos e Patches</div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Um único fluxo para o HS e o arquivo .3105 dele: cadastrar, editar, enviar,
              versionar, publicar, despublicar, inspecionar o histórico e baixar.
            </div>
          </div>
          <button className="btn btn-primary" onClick={openCreateModal}>+ Novo HS</button>
        </div>

        {/* Busca + filtro de estado (dados filtrados no cliente) */}
        <div className="filter-row">
          <input
            type="search"
            className="search-input"
            placeholder="Buscar por nome, descrição ou categoria…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar HS"
          />
          <select
            className="filter-select"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as any)}
            aria-label="Filtrar por estado"
          >
            <option value="all">Todos os estados</option>
            <option value="active">Ativos</option>
            <option value="published">Publicados</option>
            <option value="disabled">Desativados</option>
            <option value="archived">Arquivados</option>
          </select>
          <span className="filter-count">
            {loading ? '…' : `${filteredFeatures.length} de ${features.length}`}
          </span>
        </div>

        {loading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>Carregando HS…</div>
        ) : features.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhum HS cadastrado ainda. Use “+ Novo HS” para criar o primeiro.
          </div>
        ) : filteredFeatures.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhum HS corresponde à busca/filtro.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nome do HS</th>
                <th>Descrição</th>
                <th>Categoria</th>
                <th>Catálogo</th>
                <th>Status</th>
                <th>Disponibilidade</th>
                <th>Versão</th>
                <th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {activeFeatures.map((feat) => {
                const latest = getLatest(feat);
                const published = isPublished(feat);
                return (
                  <tr key={feat.id}>
                    <td style={{ fontWeight: 600 }}>{feat.name}</td>
                    <td style={{ color: 'var(--text-secondary)' }}>{feat.description}</td>
                    <td>{feat.category?.name || 'Sem categoria'}</td>
                    <td>
                      {published ? (
                        <span className="badge badge-active" title="Presente no catálogo iOS publicado">✔ Publicado</span>
                      ) : (
                        <span className="badge badge-neutral" title="Fora do catálogo iOS publicado">○ Não publicado</span>
                      )}
                    </td>
                    <td>{getStatusBadge(feat.status)}</td>
                    <td>
                      {feat.enabled ? (
                        <span className="badge badge-active">✅ Ativo</span>
                      ) : (
                        <span className="badge badge-warning">🚫 Desativado</span>
                      )}
                    </td>
                    <td><code>{latest.version || '—'}</code></td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {smallBtn('Detalhes', () => openDetails(feat), undefined, busyId === feat.id)}
                      {smallBtn('Editar', () => openEditModal(feat), undefined, busyId === feat.id)}
                      {latest.resource &&
                        smallBtn('Baixar .3105', () => handleDownload(latest.resource!), undefined, busyId === latest.resource!.id)}
                      {published
                        ? smallBtn('Despublicar', () => handleUnpublish(feat), 'var(--warning)', unpublishingId === feat.id)
                        : smallBtn('Publicar', () => handlePublish(feat), 'var(--success)', busyId === feat.id)}
                      {smallBtn(feat.enabled ? 'Desativar' : 'Ativar', () => handleToggleAvailability(feat), 'var(--warning)', busyId === feat.id)}
                      {smallBtn('Arquivar', () => handleRemove(feat), 'var(--danger)', busyId === feat.id)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {archivedFeatures.length > 0 && (
        <div className="table-container" style={{ marginTop: '20px' }}>
          <div className="table-header-row">
            <div>
              <div className="table-title">HS arquivados (removidos com segurança)</div>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Preservados com todas as versões e arquivos. Restaure para trazê-los de volta.
              </div>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Nome do HS</th>
                <th>Arquivado em</th>
                <th>Versões</th>
                <th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {archivedFeatures.map((feat) => (
                <tr key={feat.id}>
                  <td style={{ fontWeight: 600, opacity: 0.7 }}>{feat.name}</td>
                  <td>{feat.deletedAt ? new Date(feat.deletedAt).toLocaleString() : '—'}</td>
                  <td><code>{(feat.resources || []).reduce((n, r) => n + (r.versions?.length || 0), 0)}</code></td>
                  <td style={{ textAlign: 'right' }}>
                    {smallBtn('Restaurar', () => handleRestore(feat), 'var(--success)', busyId === feat.id)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '600px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div className="modal-title">{editingFeature ? 'Editar HS' : 'Novo HS (pacote .3105)'}</div>
                {editingFeature && (
                  isPublished(editingFeature) ? (
                    <span className="badge badge-active" title="Presente no catálogo iOS publicado">✔ Publicado</span>
                  ) : (
                    <span className="badge badge-neutral" title="Fora do catálogo iOS publicado">○ Não publicado</span>
                  )
                )}
              </div>
              <button className="close-btn" onClick={() => setShowModal(false)}>✕</button>
            </div>

            <form onSubmit={handleSave} className="modal-form">
              <label>
                Nome do HS
                <input
                  type="text"
                  placeholder="ex.: HS ALTO"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>

              <label>
                Descrição
                <textarea
                  placeholder="Descrição do que este HS faz…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  required
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <label>
                  Categoria
                  <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </label>

                <label>
                  Status operacional
                  <select value={status} onChange={(e) => setStatus(e.target.value as any)} required>
                    <option value="GREEN">🟢 Disponível (execução permitida)</option>
                    <option value="YELLOW">🟡 Em manutenção (execução bloqueada no app)</option>
                    <option value="RED">🔵 Em desenvolvimento (execução bloqueada)</option>
                  </select>
                </label>
              </div>

              {/* A tela de categorias foi removida, mas o backend exige categoria
                  para cadastrar um HS: a criação acontece aqui, sem uma página à parte. */}
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                <label style={{ flex: 1 }}>
                  Nova categoria (opcional)
                  <input
                    type="text"
                    placeholder="ex.: Aimbot"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleCreateCategory}
                  disabled={creatingCategory || !newCategoryName.trim()}
                  style={{ marginBottom: '2px' }}
                >
                  {creatingCategory ? '…' : 'Criar'}
                </button>
              </div>

              <label>
                {editingFeature
                  ? (getLatest(editingFeature).resource
                      ? 'Substituir .3105 (cria nova versão, histórico preservado)'
                      : 'Enviar .3105 para este HS')
                  : 'Arquivo .3105'}
                <input
                  type="file"
                  accept=".3105,application/octet-stream"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  {...(!editingFeature ? { required: true } : {})}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Precisa ser um pacote válido .3105 iniciando com magic bytes <code>3105PATCH\0</code> e até 10 MB — as mesmas regras validadas pelo servidor.
                </span>
              </label>

              {file && editingFeature && !!getLatest(editingFeature).resource && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <label>
                    Nova versão (opcional)
                    <input
                      type="text"
                      placeholder="ex.: 1.2.0"
                      value={newVersion}
                      onChange={(e) => setNewVersion(e.target.value)}
                    />
                  </label>
                  <label>
                    Notas de release (opcional)
                    <input
                      type="text"
                      placeholder="O que mudou nesta versão…"
                      value={releaseNotes}
                      onChange={(e) => setReleaseNotes(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px' }}>
                <button type="button" className="btn" onClick={() => setShowModal(false)} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Salvando…' : (editingFeature ? 'Atualizar HS' : 'Salvar & Enviar .3105')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailFeature && (
        <div className="modal-overlay" onClick={() => setDetailFeature(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '720px' }}>
            <div className="modal-header">
              <div className="modal-title">Detalhes do HS — {detailFeature.name}</div>
              <button className="close-btn" onClick={() => setDetailFeature(null)}>✕</button>
            </div>
            <div className="modal-form">
              {detailLoading ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>Carregando detalhes…</div>
              ) : (
                <>
                  <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                    <div><strong>ID:</strong> <code>{detailFeature.id}</code></div>
                    <div><strong>Descrição:</strong> {detailFeature.description}</div>
                    <div><strong>Catálogo:</strong> {isPublished(detailFeature) ? 'Publicado' : 'Não publicado'}</div>
                    <div><strong>Disponibilidade:</strong> {detailFeature.enabled ? 'Ativa' : 'Desativada'}
                      {detailFeature.deletedAt ? ' · Arquivado' : ''}</div>
                  </div>

                  {(detailFeature.resources || []).length === 0 ? (
                    <div style={{ color: 'var(--text-muted)', padding: '16px 0' }}>Nenhum pacote .3105 enviado ainda.</div>
                  ) : (
                    (detailFeature.resources || []).map((res) => (
                      <div key={res.id} style={{ marginBottom: '16px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span>
                            📦 {res.filename} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({formatSize(res.fileSize)})</span>
                          </span>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '4px 10px', fontSize: '12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}
                            onClick={() => handleDownload(res)}
                            disabled={busyId === res.id}
                          >
                            {busyId === res.id ? '…' : 'Baixar .3105'}
                          </button>
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                          → {res.targetBundleId} / {res.targetRelativePath}/{res.targetFilename}
                        </div>
                        <table>
                          <thead>
                            <tr>
                              <th>Versão</th>
                              <th>Enviado em</th>
                              <th>Tamanho</th>
                              <th>SHA-256</th>
                              <th>Notas</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(res.versions || []).map((v: ResourceVersion) => (
                              <tr key={v.id}>
                                <td><code>{v.version}</code></td>
                                <td>{new Date(v.createdAt).toLocaleString()}</td>
                                <td>{formatSize(v.fileSize)}</td>
                                <td><code title={v.sha256}>{v.sha256.slice(0, 12)}…</code></td>
                                <td style={{ color: 'var(--text-secondary)' }}>{v.releaseNotes || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))
                  )}
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                <button type="button" className="btn" onClick={() => setDetailFeature(null)} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>Fechar</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
