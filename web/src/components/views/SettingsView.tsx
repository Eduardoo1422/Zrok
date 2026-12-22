import { useCallback, useEffect, useState } from 'react';
import {
  checkApiHealth,
  getPublishedCatalog,
  getAppConfig,
  saveAppDraft,
  publishAppConfig,
  logout,
} from '../../services/api';
import type { AuthUser } from '../../types';

interface SettingsViewProps {
  user: AuthUser | null;
}

type ThemeKey =
  | 'background'
  | 'cardBackground'
  | 'textColor'
  | 'secondaryText'
  | 'buttonColor'
  | 'accentColor'
  | 'borderColor';

const THEME_FIELDS: { key: ThemeKey; label: string; hint: string }[] = [
  { key: 'background', label: 'Fundo', hint: 'Preto' },
  { key: 'cardBackground', label: 'Cartões', hint: 'Cinza escuro' },
  { key: 'borderColor', label: 'Bordas', hint: 'Cinza' },
  { key: 'textColor', label: 'Texto principal', hint: 'Branco' },
  { key: 'secondaryText', label: 'Texto secundário', hint: 'Cinza' },
  { key: 'buttonColor', label: 'Botões / seleção', hint: 'Laranja-dourado' },
  { key: 'accentColor', label: 'Indicador positivo', hint: 'Verde' },
];

/**
 * Configurações do painel — somente o que pertence ao painel administrativo:
 * ambiente/conectividade, sessão e a APARÊNCIA publicada do aplicativo.
 *
 * NÃO há gestão de keys, licenças ou administradores aqui: essas operações são
 * exclusivas do bot Telegram (o contrato HTTP de licenças nem é exposto por
 * `services/api`).
 *
 * A aparência publicada usa os MESMOS endpoints da antiga tela "Catálogo iOS"
 * (`GET /admin/config`, `PUT /admin/config/draft`, `POST /admin/config/publish`)
 * — não foi criado nenhum segundo sistema de publicação.
 */
export default function SettingsView({ user }: SettingsViewProps) {
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';

  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [catalog, setCatalog] = useState<{ version: number; publishedAt?: string } | null>(null);

  // Aparência publicada do app
  const [config, setConfig] = useState<any>(null);
  const [theme, setTheme] = useState<Record<ThemeKey, string> | null>(null);
  const [themeLoading, setThemeLoading] = useState(true);
  const [themeError, setThemeError] = useState<string | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const [publishingTheme, setPublishingTheme] = useState(false);
  const [themeMsg, setThemeMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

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

  const loadTheme = useCallback(async () => {
    setThemeLoading(true);
    setThemeError(null);
    try {
      const cfg = await getAppConfig();
      setConfig(cfg);
      setTheme({ ...(cfg?.theme || {}) } as Record<ThemeKey, string>);
    } catch (err: any) {
      setThemeError(err.message || 'Falha ao carregar a configuração publicada');
    } finally {
      setThemeLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    loadTheme();
  }, [refresh, loadTheme]);

  async function handleSaveTheme(publish: boolean) {
    if (!config || !theme) return;
    setThemeMsg(null);
    setSavingTheme(true);
    try {
      const draft = { ...config, theme };
      await saveAppDraft(draft);
      setConfig(draft);
      if (publish) {
        setPublishingTheme(true);
        try {
          await publishAppConfig();
          setThemeMsg({ text: 'Aparência salva e publicada no aplicativo.', type: 'success' });
        } finally {
          setPublishingTheme(false);
        }
      } else {
        setThemeMsg({ text: 'Aparência salva como rascunho. Publique para o aplicativo aplicar.', type: 'success' });
      }
      refresh();
    } catch (err: any) {
      setThemeMsg({ text: err.message || 'Falha ao salvar a aparência', type: 'error' });
    } finally {
      setSavingTheme(false);
    }
  }

  return (
    <div className="content-body">
      <div className="card" style={{ maxWidth: '760px' }}>
        <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Aparência do aplicativo</h2>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
          Cores da configuração publicada que o aplicativo iOS consome. Salvar grava o rascunho;
          publicar incrementa a versão do catálogo e o app sincroniza automaticamente.
        </p>

        {themeLoading ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Carregando configuração publicada…
          </div>
        ) : themeError ? (
          <div style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '13px', color: 'var(--danger)', marginBottom: '12px' }}>{themeError}</div>
            <button className="btn btn-secondary" onClick={loadTheme}>Tentar novamente</button>
          </div>
        ) : theme ? (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '16px',
              }}
            >
              {THEME_FIELDS.map((f) => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {f.label} <span style={{ opacity: 0.7 }}>· {f.hint}</span>
                  </span>
                  <span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(theme[f.key] || '') ? theme[f.key] : '#000000'}
                      onChange={(e) => setTheme({ ...theme, [f.key]: e.target.value })}
                      style={{
                        width: '42px',
                        height: '32px',
                        padding: 0,
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px',
                        background: 'transparent',
                        cursor: 'pointer',
                      }}
                      aria-label={f.label}
                    />
                    <input
                      type="text"
                      value={theme[f.key] || ''}
                      onChange={(e) => setTheme({ ...theme, [f.key]: e.target.value })}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px',
                        padding: '7px 10px',
                        fontSize: '13px',
                        color: 'var(--text-primary)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    />
                  </span>
                </label>
              ))}
            </div>

            {themeMsg && (
              <div
                style={{
                  marginTop: '16px',
                  fontSize: '13px',
                  color: themeMsg.type === 'success' ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {themeMsg.text}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '20px' }}>
              <button
                className="btn btn-secondary"
                onClick={() => handleSaveTheme(false)}
                disabled={savingTheme}
              >
                {savingTheme ? 'Salvando…' : 'Salvar rascunho'}
              </button>
              <button
                className="btn btn-primary"
                onClick={() => handleSaveTheme(true)}
                disabled={savingTheme || publishingTheme}
              >
                {publishingTheme ? 'Publicando…' : 'Salvar e publicar'}
              </button>
            </div>
          </>
        ) : null}
      </div>

      <div className="card" style={{ maxWidth: '760px' }}>
        <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Painel e conectividade</h2>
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
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Catálogo publicado:</span>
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
                Painel web: recursos (HS), arquivos .3105, publicação e configurações do painel.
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
