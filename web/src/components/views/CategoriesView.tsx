import React, { useEffect, useState } from 'react';
import { getCategories, createCategory, updateCategory } from '../../services/api';
import type { Category } from '../../types';

interface CategoriesViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export default function CategoriesView({ onNotify }: CategoriesViewProps) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function loadCategories() {
    setLoading(true);
    try {
      const data = await getCategories();
      setCategories(data || []);
    } catch (err: any) {
      onNotify(err.message || 'Failed to load categories', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCategories();
  }, []);

  async function handleToggle(cat: Category) {
    // Missão 17.1: disable/enable a category; the backend propagates to
    // the published iOS catalog.
    if (cat.enabled && !window.confirm(
      `Desativar a categoria "${cat.name}"?\n\nA alteração é propagada ao catálogo iOS publicado (os HS dela ficam indisponíveis).`
    )) return;
    try {
      await updateCategory(cat.id, { enabled: !cat.enabled });
      onNotify(cat.enabled ? 'Categoria desativada — propagada ao catálogo iOS' : 'Categoria ativada');
      loadCategories();
    } catch (err: any) {
      onNotify(err.message || 'Falha ao atualizar categoria', 'error');
    }
  }

  function openCreate() {
    setEditing(null);
    setName('');
    setSlug('');
    setEnabled(true);
    setShowModal(true);
  }

  function openEdit(cat: Category) {
    setEditing(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setEnabled(cat.enabled);
    setShowModal(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editing) {
        await updateCategory(editing.id, { name, slug, enabled });
        onNotify('Categoria atualizada com sucesso!');
      } else {
        await createCategory({ name, slug, enabled });
        onNotify('Categoria criada com sucesso!');
      }
      setShowModal(false);
      setName('');
      setSlug('');
      setEnabled(true);
      setEditing(null);
      loadCategories();
    } catch (err: any) {
      onNotify(err.message || (editing ? 'Falha ao atualizar categoria' : 'Falha ao criar categoria'), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const query = search.trim().toLowerCase();
  const filtered = categories.filter(
    (c) => !query || c.name.toLowerCase().includes(query) || c.slug.toLowerCase().includes(query)
  );

  return (
    <div className="content-body">
      <div className="table-container">
        <div className="table-header-row">
          <div>
            <div className="table-title">Categorias</div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Seções de agrupamento do catálogo. Desativar propaga ao catálogo iOS publicado.
            </div>
          </div>
          <button className="btn btn-primary" onClick={openCreate}>+ Nova Categoria</button>
        </div>

        <div className="filter-row">
          <input
            type="search"
            className="search-input"
            placeholder="Buscar por nome ou slug…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar categoria"
          />
          <span className="filter-count">
            {loading ? '…' : `${filtered.length} de ${categories.length}`}
          </span>
        </div>

        {loading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>Carregando categorias…</div>
        ) : categories.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhuma categoria ainda. Use “+ Nova Categoria”.
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhuma categoria corresponde à busca.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Slug</th>
                <th>Status</th>
                <th>Ações</th>
                <th>Criada em</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((cat) => (
                <tr key={cat.id}>
                  <td style={{ fontWeight: 600 }}>{cat.name}</td>
                  <td><code>{cat.slug}</code></td>
                  <td>
                    <span className={`badge ${cat.enabled ? 'badge-active' : 'badge-warning'}`}>
                      {cat.enabled ? 'Ativa' : 'Desativada'}
                    </span>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button
                      className="btn"
                      style={{ padding: '4px 10px', fontSize: '12px', marginRight: '6px', background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}
                      onClick={() => openEdit(cat)}
                    >
                      Editar
                    </button>
                    <button
                      className={cat.enabled ? 'btn' : 'btn btn-primary'}
                      onClick={() => handleToggle(cat)}
                      style={{ padding: '4px 10px', fontSize: '12px', ...(cat.enabled ? { background: 'var(--bg-card)', border: '1px solid var(--warning)', color: 'var(--warning)' } : {}) }}
                    >
                      {cat.enabled ? 'Desativar' : 'Ativar'}
                    </button>
                  </td>
                  <td>{new Date(cat.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">{editing ? 'Editar Categoria' : 'Nova Categoria'}</div>
              <button className="close-btn" onClick={() => setShowModal(false)}>✕</button>
            </div>

            <form onSubmit={handleCreate} className="modal-form">
              <label>
                Nome da categoria
                <input
                  type="text"
                  placeholder="ex.: Funções HS"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!editing) {
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''));
                    }
                  }}
                  required
                />
              </label>

              <label>
                Slug (identificador URL-friendly)
                <input
                  type="text"
                  placeholder="ex.: funcoes-hs"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </label>

              <label style={{ flexDirection: 'row', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Ativa
              </label>

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Salvando…' : editing ? 'Salvar alterações' : 'Criar Categoria'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
