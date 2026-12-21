import { useCallback, useEffect, useState } from 'react';
import { checkApiHealth, getPublishedCatalog, logout } from '../../services/api';
import type { AuthUser } from '../../types';

interface SettingsViewProps {
  user: AuthUser | null;
}

/**
 * Configurações gerais do painel (Missão 17.9) — APENAS leitura de dados
 * reais. Não há campos editáveis de secrets/tokens aqui: segredos vivem no
 * `.env` do backend e nunca chegam ao navegador.
 */
export default function SettingsView({ user }: SettingsViewProps) {
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';

  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [catalog, setCatalog] = useState<{ version: number; publishedAt?: string } | null>(null);

  const refresh = useCallback(async () => {
    setChecking(true);
    const [ok, pub] = await Promise.all([
      checkApiHealth(),
      getPublishedCatalog().catch(() => null),
    ]);
    setApiOnline(ok);
    setCatalog(pub ? { version: pub.version, publishedAt: pub.publishedAt } : null);
    setChecking(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="content-body">
      <div className="card" style={{ maxWidth: '720px' }}>
        <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Configurações do Painel</h2>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
          Informações de ambiente e conectividade do painel administrativo ZROK. Somente leitura —
          segredos (tokens, senhas) vivem no servidor e não são exibidos aqui.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Endpoint da API:</span>
            <div className="code-box">
              <span>{apiUrl}</span>
            </div>
          </div>

          <div>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Status da API:</span>
            <div className="code-box" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: apiOnline ? 'var(--success)' : apiOnline === false ? 'var(--danger)' : 'var(--text-secondary)' }}>
                {checking ? 'Verificando…' : apiOnline ? 'Online' : apiOfflineLabel(apiOnline)}
              </span>
              <button className="btn btn-secondary" style={{ padding: '4px 12px', fontSize: '12px' }} onClick={refresh} disabled={checking}>
                {checking ? '…' : 'Verificar agora'}
              </button>
            </div>
          </div>

          <div>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Sessão atual:</span>
            <div className="code-box">
              <span>{user ? `${user.username} (${user.role})` : 'Não autenticado'}</span>
            </div>
          </div>

          <div>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Catálogo iOS publicado:</span>
            <div className="code-box">
              <span>
                {catalog
                  ? `v${catalog.version}${catalog.publishedAt ? ` — publicado em ${new Date(catalog.publishedAt).toLocaleString()}` : ''}`
                  : 'Indisponível (backend offline)'}
              </span>
            </div>
          </div>

          <div>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Divisão de responsabilidades:</span>
            <div className="code-box" style={{ fontSize: '12px', lineHeight: 1.7 }}>
              <span>
                Painel web: HS/recursos, patches .3105, categorias e catálogo.
                <br />
                Bot Telegram: keys, licenças e ciclo de acesso (fora deste painel).
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn btn-secondary" onClick={logout}>
              Encerrar sessão
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function apiOfflineLabel(apiOnline: boolean | null): string {
  return apiOnline === null ? 'Não verificado' : 'Offline';
}
