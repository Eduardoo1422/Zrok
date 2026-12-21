import { useCallback, useEffect, useState } from 'react';
import {
  getFeatures,
  getResources,
  getCategories,
  getPublishedCatalog,
} from '../../services/api';
import type { Category, Feature, Resource } from '../../types';
import { formatBytes } from '../../utils/format';

type TabId = 'dashboard' | 'patches' | 'resources' | 'categories' | 'editor' | 'settings';

interface DashboardViewProps {
  onNavigate: (tab: TabId) => void;
}

interface ChangeEntry {
  id: string;
  kind: 'HS' | 'Patch';
  label: string;
  detail: string;
  at: string;
  tab: TabId;
}

/**
 * Dashboard com APENAS dados reais do backend (Missão 17.9):
 *  - features (HS): total, publicados (presentes no catálogo published),
 *    desativados (enabled=false) e arquivados (deletedAt) — vem de GET /admin/feature;
 *  - patches .3105: total e versões — vem de GET /admin/resource;
 *  - categorias — GET /admin/category;
 *  - estado do catálogo publicado — GET /config/published (público).
 * Não existe endpoint de estatísticas/atividade no backend: as contagens são
 * derivadas das listagens reais e "Últimas alterações" usa updatedAt/createdAt
 * dessas mesmas listagens (documentado em AUDITORIA_PAINEL_WEB_17_9.md).
 */
export default function DashboardView({ onNavigate }: DashboardViewProps) {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [catalogVersion, setCatalogVersion] = useState<number | null>(null);
  const [catalogPublishedAt, setCatalogPublishedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [featData, resData, catData, pub] = await Promise.all([
        getFeatures(),
        getResources(),
        getCategories(),
        // Endpoint público: se falhar, o card mostra "—" (não derruba o dashboard).
        getPublishedCatalog().catch(() => null),
      ]);
      setFeatures(featData.features || []);
      setResources(resData.resources || []);
      setCategories(catData || []);

      const ids = new Set<string>();
      const tabs: any[] = pub?.config?.tabs || [];
      for (const tab of tabs) {
        for (const el of tab.elements || []) {
          if (el?.resourceId) ids.add(el.resourceId);
        }
      }
      setPublishedIds(ids);
      setCatalogVersion(pub?.version ?? null);
      setCatalogPublishedAt(pub?.publishedAt ?? null);
    } catch (err: any) {
      setError(err.message || 'Falha ao carregar dados do backend');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const active = features.filter((f) => !f.deletedAt);
  const archived = features.filter((f) => !!f.deletedAt);
  const disabled = active.filter((f) => !f.enabled);
  const publishedCount = active.filter((f) =>
    (f.resources || []).some((r) => publishedIds.has(r.id))
  ).length;
  const totalVersions = resources.reduce((n, r) => n + (r.versions?.length || 0), 0);
  const activeCategories = categories.filter((c) => c.enabled).length;

  const changes: ChangeEntry[] = [
    ...features.map((f) => ({
      id: f.id,
      kind: 'HS' as const,
      label: f.name,
      detail: f.deletedAt
        ? 'Arquivado'
        : f.enabled
          ? `Ativo · ${f.category?.name || 'sem categoria'}`
          : 'Desativado',
      at: f.updatedAt,
      tab: 'patches' as TabId,
    })),
    ...resources.map((r) => ({
      id: r.id,
      kind: 'Patch' as const,
      label: r.filename,
      detail: r.versions?.[0]
        ? `v${r.versions[0].version} · ${formatBytes(r.fileSize)}`
        : formatBytes(r.fileSize),
      at: r.updatedAt,
      tab: 'resources' as TabId,
    })),
  ]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 8);

  const statCard = (
    tab: TabId,
    title: string,
    value: React.ReactNode,
    desc: string
  ) => (
    <div className="card" onClick={() => onNavigate(tab)} style={{ cursor: 'pointer' }}>
      <div className="card-title">{title}</div>
      <div className="card-value">{loading ? '…' : value}</div>
      <div className="card-desc">{desc}</div>
    </div>
  );

  if (error) {
    return (
      <div className="content-body">
        <div className="card" style={{ textAlign: 'center', padding: '32px' }}>
          <div className="card-title" style={{ color: 'var(--danger)' }}>
            Falha ao carregar o dashboard
          </div>
          <div className="card-desc" style={{ margin: '8px 0 16px' }}>{error}</div>
          <button className="btn btn-primary" onClick={loadData}>Tentar novamente</button>
        </div>
      </div>
    );
  }

  return (
    <div className="content-body">
      <div className="grid-4">
        {statCard('patches', 'HS Ativos', active.length, 'Recursos do catálogo (não arquivados)')}
        {statCard('patches', 'Publicados', publishedCount, 'Presentes no catálogo iOS publicado')}
        {statCard('resources', 'Patches .3105', resources.length, 'Pacotes enviados ao backend')}
        {statCard('categories', 'Categorias', activeCategories, 'Seções habilitadas do catálogo')}
      </div>

      <div className="grid-4" style={{ marginTop: '16px' }}>
        <div className="card" onClick={() => onNavigate('patches')} style={{ cursor: 'pointer' }}>
          <div className="card-title">Desativados</div>
          <div className="card-value">{loading ? '…' : disabled.length}</div>
          <div className="card-desc">HS com disponibilidade desligada</div>
        </div>
        <div className="card" onClick={() => onNavigate('patches')} style={{ cursor: 'pointer' }}>
          <div className="card-title">Arquivados</div>
          <div className="card-value">{loading ? '…' : archived.length}</div>
          <div className="card-desc">Removidos com segurança (restauráveis)</div>
        </div>
        <div className="card" onClick={() => onNavigate('resources')} style={{ cursor: 'pointer' }}>
          <div className="card-title">Versões</div>
          <div className="card-value">{loading ? '…' : totalVersions}</div>
          <div className="card-desc">Versões .3105 com histórico preservado</div>
        </div>
        <div className="card" onClick={() => onNavigate('editor')} style={{ cursor: 'pointer' }}>
          <div className="card-title">Catálogo iOS</div>
          <div className="card-value">
            {loading ? '…' : catalogVersion !== null ? `v${catalogVersion}` : '—'}
          </div>
          <div className="card-desc">
            {catalogPublishedAt
              ? `Publicado em ${new Date(catalogPublishedAt).toLocaleString()}`
              : 'Versão publicada do app'}
          </div>
        </div>
      </div>

      <div className="table-container" style={{ marginTop: '20px' }}>
        <div className="table-header-row">
          <div>
            <div className="table-title">Últimas alterações</div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Ordenado por atualização real vinda do backend.
            </div>
          </div>
          <button className="btn btn-secondary" onClick={() => onNavigate('resources')}>
            View All
          </button>
        </div>

        {loading ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Carregando dados reais do backend…
          </div>
        ) : changes.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhum HS ou patch cadastrado ainda.{' '}
            <button
              className="btn btn-primary"
              style={{ marginTop: '12px' }}
              onClick={() => onNavigate('patches')}
            >
              Criar o primeiro HS
            </button>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th>Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr
                  key={`${c.kind}-${c.id}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onNavigate(c.tab)}
                >
                  <td style={{ fontWeight: 600 }}>{c.label}</td>
                  <td>
                    <span className={`badge ${c.kind === 'HS' ? 'badge-active' : 'badge-neutral'}`}>
                      {c.kind === 'HS' ? '🎯 HS' : '📦 .3105'}
                    </span>
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>{c.detail}</td>
                  <td style={{ color: 'var(--text-muted)' }}>
                    {new Date(c.at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
