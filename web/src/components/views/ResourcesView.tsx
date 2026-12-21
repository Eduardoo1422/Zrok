import React, { useEffect, useState } from 'react';
import {
  getResources,
  getFeatures,
  uploadResource,
  uploadResourceVersion,
  downloadResourceFile,
} from '../../services/api';
import type { Feature, Resource } from '../../types';
import { formatBytes, shortSha, validatePatchFile } from '../../utils/format';

interface ResourcesViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

/**
 * Patches .3105 — upload e substituição de pacotes (Missão 17.9).
 *
 * O frontend valida magic bytes/extensão/tamanho ANTES de enviar para dar
 * feedback imediato, mas o backend continua sendo a autoridade (mesmas
 * regras: `3105PATCH\0`, MAX_UPLOAD_SIZE). Nenhuma validação do servidor
 * é contornada ou enfraquecida.
 */
export default function ResourcesView({ onNotify }: ResourcesViewProps) {
  const [resources, setResources] = useState<Resource[]>([]);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modal de upload (novo resource)
  const [showModal, setShowModal] = useState(false);
  const [featureId, setFeatureId] = useState('');
  const [targetBundleId, setTargetBundleId] = useState('com.example.game');
  const [targetRelativePath, setTargetRelativePath] = useState('Documents/Data');
  const [targetFilename, setTargetFilename] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modal de nova versão (substituição)
  const [versionTarget, setVersionTarget] = useState<Resource | null>(null);
  const [newVersion, setNewVersion] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionSubmitting, setVersionSubmitting] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const [resData, bootData] = await Promise.all([
        getResources(),
        getFeatures(),
      ]);
      setResources(resData.resources || []);
      setFeatures(bootData.features || []);
      if (bootData.features && bootData.features.length > 0) {
        setFeatureId(bootData.features[0].id);
      }
    } catch (err: any) {
      onNotify(err.message || 'Falha ao carregar patches', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      onNotify('Selecione um arquivo .3105.', 'error');
      return;
    }
    // Mesmas regras do backend, aplicadas aqui só para feedback imediato.
    const fileErr = await validatePatchFile(file);
    if (fileErr) {
      onNotify(fileErr, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('featureId', featureId);
      formData.append('targetBundleId', targetBundleId);
      formData.append('targetRelativePath', targetRelativePath);
      if (targetFilename) {
        formData.append('targetFilename', targetFilename);
      }
      formData.append('file', file);

      await uploadResource(formData);
      onNotify('Patch .3105 enviado com sucesso!');
      setShowModal(false);
      setFile(null);
      setTargetFilename('');
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Falha ao enviar patch', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNewVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!versionTarget) return;
    if (!versionFile) {
      onNotify('Selecione o novo arquivo .3105.', 'error');
      return;
    }
    const fileErr = await validatePatchFile(versionFile);
    if (fileErr) {
      onNotify(fileErr, 'error');
      return;
    }

    setVersionSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', versionFile);
      if (newVersion.trim()) formData.append('version', newVersion.trim());
      if (releaseNotes.trim()) formData.append('releaseNotes', releaseNotes.trim());

      await uploadResourceVersion(versionTarget.id, formData);
      onNotify(
        `Nova versão enviada para "${versionTarget.filename}" (histórico preservado).`
      );
      setVersionTarget(null);
      setNewVersion('');
      setReleaseNotes('');
      setVersionFile(null);
      loadData();
    } catch (err: any) {
      onNotify(err.message || 'Falha ao enviar nova versão', 'error');
    } finally {
      setVersionSubmitting(false);
    }
  }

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

  const query = search.trim().toLowerCase();
  const filtered = resources.filter(
    (r) =>
      !query ||
      r.filename.toLowerCase().includes(query) ||
      (r.feature?.name || '').toLowerCase().includes(query) ||
      r.targetBundleId.toLowerCase().includes(query)
  );

  return (
    <div className="content-body">
      <div className="table-container">
        <div className="table-header-row">
          <div>
            <div className="table-title">Patches .3105 — Pacotes</div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Envie, substitua (nova versão) e baixe pacotes .3105. Todo upload é validado pelo servidor (magic bytes, SHA-256 e tamanho).
            </div>
          </div>
          <button className="btn btn-primary" onClick={() => setShowModal(true)}>
            + Upload Resource
          </button>
        </div>

        <div className="filter-row">
          <input
            type="search"
            className="search-input"
            placeholder="Buscar por arquivo, HS ou bundle…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar patch .3105"
          />
          <span className="filter-count">
            {loading ? '…' : `${filtered.length} de ${resources.length}`}
          </span>
        </div>

        {loading ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Carregando patches .3105…
          </div>
        ) : resources.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhum patch .3105 enviado ainda.
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Nenhum patch corresponde à busca.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Arquivo</th>
                <th>HS</th>
                <th>Bundle de destino</th>
                <th>Caminho / Nome</th>
                <th>Tamanho</th>
                <th>Versão</th>
                <th>SHA-256</th>
                <th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((res) => {
                const latest = res.versions?.[0];
                return (
                  <tr key={res.id}>
                    <td><code>{res.filename}</code></td>
                    <td>{res.feature?.name || 'Desconhecido'}</td>
                    <td><code>{res.targetBundleId}</code></td>
                    <td><code>{res.targetRelativePath}/{res.targetFilename}</code></td>
                    <td>{formatBytes(res.fileSize)}</td>
                    <td><code>{latest?.version || '—'}</code></td>
                    <td><code title={res.sha256}>{shortSha(res.sha256)}</code></td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        className="btn"
                        style={{ padding: '4px 10px', fontSize: '12px', marginRight: '6px', background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}
                        onClick={() => handleDownload(res)}
                        disabled={busyId === res.id}
                      >
                        {busyId === res.id ? '…' : 'Baixar'}
                      </button>
                      <button
                        className="btn"
                        style={{ padding: '4px 10px', fontSize: '12px', color: 'var(--accent)', borderColor: 'var(--accent)', background: 'var(--bg-card)' }}
                        onClick={() => {
                          setVersionTarget(res);
                          setNewVersion('');
                          setReleaseNotes('');
                          setVersionFile(null);
                        }}
                      >
                        Nova versão
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">Upload de Patch .3105</div>
              <button className="close-btn" onClick={() => setShowModal(false)}>✕</button>
            </div>

            <form onSubmit={handleUpload} className="modal-form">
              <label>
                HS associado
                <select value={featureId} onChange={(e) => setFeatureId(e.target.value)} required>
                  {features.map((feat) => (
                    <option key={feat.id} value={feat.id}>{feat.name}</option>
                  ))}
                </select>
              </label>

              <label>
                Target Bundle ID
                <input
                  type="text"
                  placeholder="ex.: com.tencent.ig"
                  value={targetBundleId}
                  onChange={(e) => setTargetBundleId(e.target.value)}
                  required
                />
              </label>

              <label>
                Target Relative Path (sem '..' ou '/' inicial)
                <input
                  type="text"
                  placeholder="ex.: Documents/UserData"
                  value={targetRelativePath}
                  onChange={(e) => setTargetRelativePath(e.target.value)}
                  required
                />
              </label>

              <label>
                Target Filename (nome de destino dentro do bundle)
                <input
                  type="text"
                  placeholder="ex.: config.dat (opcional)"
                  value={targetFilename}
                  onChange={(e) => setTargetFilename(e.target.value)}
                />
              </label>

              <label>
                Arquivo .3105
                <input
                  type="file"
                  accept=".3105,application/octet-stream"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  required
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Header obrigatório <code>3105PATCH\0</code>, extensão .3105 e até 10 MB — validado aqui e de novo pelo servidor.
                </span>
              </label>

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Enviando…' : 'Upload Resource'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {versionTarget && (
        <div className="modal-overlay" onClick={() => setVersionTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">Nova versão — {versionTarget.filename}</div>
              <button className="close-btn" onClick={() => setVersionTarget(null)}>✕</button>
            </div>

            <form onSubmit={handleNewVersion} className="modal-form">
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                A substituição cria uma <strong>nova versão</strong> com o histórico preservado —
                o arquivo anterior continua disponível.
              </div>

              <label>
                Versão (opcional — ex.: 1.2.0)
                <input
                  type="text"
                  placeholder="deixe vazio para gerar automaticamente"
                  value={newVersion}
                  onChange={(e) => setNewVersion(e.target.value)}
                />
              </label>

              <label>
                Notas de release (opcional)
                <textarea
                  rows={3}
                  placeholder="O que mudou nesta versão…"
                  value={releaseNotes}
                  onChange={(e) => setReleaseNotes(e.target.value)}
                />
              </label>

              <label>
                Novo arquivo .3105
                <input
                  type="file"
                  accept=".3105,application/octet-stream"
                  onChange={(e) => setVersionFile(e.target.files?.[0] || null)}
                  required
                />
              </label>

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setVersionTarget(null)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={versionSubmitting}>
                  {versionSubmitting ? 'Enviando…' : 'Enviar nova versão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
