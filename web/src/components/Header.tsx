import { useEffect, useState } from 'react';
import { checkApiHealth } from '../services/api';
import type { TabType } from './Sidebar';

interface HeaderProps {
  currentTab: TabType;
}

export default function Header({ currentTab }: HeaderProps) {
  const titles: Record<TabType, string> = {
    dashboard: 'Dashboard — Visão Geral',
    patches: 'Gestão de HS — Recursos do Catálogo',
    resources: 'Patches .3105 — Pacotes',
    categories: 'Categorias',
    editor: 'Catálogo iOS — Editor Visual',
    settings: 'Configurações',
  };

  // Status real da API: o badge anterior era fixo ("API Online") e mentia
  // quando o backend estava fora do ar.
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    checkApiHealth().then((ok) => {
      if (alive) setApiOnline(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const statusLabel = apiOnline === null ? 'Checking…' : apiOnline ? 'API Online' : 'API Offline';

  return (
    <header className="header">
      <div className="header-title">
        <h1>{titles[currentTab]}</h1>
      </div>
      <div className="header-right">
        <div className="status-badge" title={apiOnline === false ? 'Backend indisponível' : undefined}>
          <div
            className="status-dot"
            style={apiOnline === false ? { background: 'var(--danger)' } : apiOnline === null ? { background: 'var(--warning)' } : undefined}
          ></div>
          <span>{statusLabel}</span>
        </div>
      </div>
    </header>
  );
}
