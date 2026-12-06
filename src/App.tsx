import React, { useEffect, useState } from 'react';
import {
  APP_VERSION,
  ExternalIpInfo,
  Language,
  LogEntry,
  NavTab,
  OFFICIAL_GITHUB_REPO,
  ProxyConfig,
  ThemeMode,
  TrafficPoint,
  TunnelMode,
  TunnelSettings,
  TunnelStats,
} from './types';
import {
  checkAdminPrivileges,
  fetchExternalIp,
  isTauriRuntime,
  restartAsAdmin,
  setWebAdminPreviewState,
  startTunnel,
  stopTunnel,
  subscribeTrayStopped,
  subscribeTunnelLogs,
  subscribeTunnelStats,
  syncCloseToTray,
  testProxyLatency,
} from './utils/tauriBridge';
import { WindowHeader } from './components/WindowHeader';
import { SidebarNav } from './components/SidebarNav';
import { DashboardView } from './components/DashboardView';
import { ProxiesView } from './components/ProxiesView';
import { SplitTunnelView } from './components/SplitTunnelView';
import { DiagnosticsView } from './components/DiagnosticsView';
import { SettingsView } from './components/SettingsView';

const INITIAL_PROXIES: ProxyConfig[] = [
  {
    id: 'local-socks5-auth',
    name: 'NL Amsterdam SOCKS5 Core',
    protocol: 'socks5',
    host: '127.0.0.1',
    port: 10808,
    username: 'tunnel_admin',
    password: 'secure_socks_password',
    lastCheckStatus: 'idle',
    lastLatencyMs: null,
  },
  {
    id: 'local-http-connect',
    name: 'DE Frankfurt HTTP CONNECT',
    protocol: 'http',
    host: '127.0.0.1',
    port: 10809,
    username: 'corp_proxy',
    password: 'http_password',
    lastCheckStatus: 'idle',
    lastLatencyMs: null,
  },
];

const INITIAL_SETTINGS: TunnelSettings = {
  mode: 'tun',
  dnsProvider: 'cloudflare',
  customDns: '',
  mtu: 1400,
  ipv6Block: true,
  quicBlock: true,
  killSwitch: true,
  closeToTray: true,
  splitTunnelMode: 'blacklist',
  splitTunnelApps: ['steam.exe', 'Torrent.exe'],
  githubRepo: OFFICIAL_GITHUB_REPO,
};

function createInitialTrafficHistory(): TrafficPoint[] {
  return Array.from({ length: 20 }, (_, i) => ({
    timestamp: String(i),
    uploadSpeed: 0,
    downloadSpeed: 0,
  }));
}

export default function App() {
  const [language, setLanguage] = useState<Language>('ru');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');

  const [proxies, setProxies] = useState<ProxyConfig[]>(() => {
    try {
      const saved = localStorage.getItem('proxytunnel_proxies');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return INITIAL_PROXIES;
  });

  const [selectedProxyId, setSelectedProxyId] = useState<string>(() => {
    return localStorage.getItem('proxytunnel_selected_proxy') || INITIAL_PROXIES[0].id;
  });

  const [settings, setSettings] = useState<TunnelSettings>(() => {
    try {
      const saved = localStorage.getItem('proxytunnel_settings');
      if (saved) {
        const parsed = { ...INITIAL_SETTINGS, ...JSON.parse(saved) };
        if (Array.isArray(parsed.splitTunnelApps)) {
          parsed.splitTunnelApps = parsed.splitTunnelApps.filter(
            (app: string) =>
              !['dwnetfilter.exe', 'dwservice.exe', 'spidergate.exe'].includes(
                app.trim().toLowerCase()
              )
          );
        }
        return parsed;
      }
    } catch {
      // ignore
    }
    return INITIAL_SETTINGS;
  });

  const [isAdmin, setIsAdmin] = useState<boolean>(true);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [stats, setStats] = useState<TunnelStats>({
    uploadSpeed: 0,
    downloadSpeed: 0,
    totalUploaded: 0,
    totalDownloaded: 0,
  });

  const [trafficHistory, setTrafficHistory] = useState<TrafficPoint[]>(
    createInitialTrafficHistory
  );

  const [externalIp, setExternalIp] = useState<ExternalIpInfo>({
    ip: '—',
    country: '',
    city: '',
    isp: '',
  });
  const [isRefreshingIp, setIsRefreshingIp] = useState<boolean>(false);

  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'init-1',
      time: new Date().toLocaleTimeString('ru-RU', { hour12: false }),
      level: 'info',
      message: `Ядро ProxyTunnel v${APP_VERSION} инициализировано (sing-box v1.12.12 + Wintun 0.14.1)`,
    },
  ]);

  const appendLog = (level: 'info' | 'warn' | 'error', message: string) => {
    const time = new Date().toLocaleTimeString('ru-RU', { hour12: false });
    setLogs((prev) => [
      ...prev.slice(-149),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        time,
        level,
        message,
      },
    ]);
  };

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('proxytunnel_proxies', JSON.stringify(proxies));
  }, [proxies]);

  useEffect(() => {
    localStorage.setItem('proxytunnel_selected_proxy', selectedProxyId);
  }, [selectedProxyId]);

  useEffect(() => {
    localStorage.setItem('proxytunnel_settings', JSON.stringify(settings));
    syncCloseToTray(settings.closeToTray);
  }, [settings]);

  const refreshExternalIp = async () => {
    setIsRefreshingIp(true);
    try {
      const info = await fetchExternalIp();
      setExternalIp(info);
    } finally {
      setIsRefreshingIp(false);
    }
  };

  const runProxySocketTest = async (target: ProxyConfig) => {
    setProxies((prev) =>
      prev.map((p) =>
        p.id === target.id
          ? { ...p, lastCheckStatus: 'checking', lastError: null }
          : p
      )
    );

    const res = await testProxyLatency(target);

    setProxies((prev) =>
      prev.map((p) =>
        p.id === target.id
          ? {
              ...p,
              lastCheckStatus: res.success ? 'online' : 'error',
              lastLatencyMs: res.latencyMs,
              lastError: res.error,
              authVerified: res.authVerified,
            }
          : p
      )
    );

    if (res.success) {
      appendLog(
        'info',
        `Проверка узла ${target.name} (${target.protocol.toUpperCase()} ${target.host}:${target.port}): ${res.latencyMs} мс`
      );
    } else {
      appendLog('warn', `Ошибка проверки ${target.name}: ${res.error}`);
    }
  };

  const handleTestProxyById = async (id: string) => {
    const target = proxies.find((p) => p.id === id);
    if (!target) return;
    await runProxySocketTest(target);
  };

  const handleTestAllProxies = async () => {
    for (const p of proxies) {
      await handleTestProxyById(p.id);
    }
  };

  useEffect(() => {
    checkAdminPrivileges().then(setIsAdmin);
    syncCloseToTray(settings.closeToTray);
    refreshExternalIp();

    const initialSelected = proxies.find((p) => p.id === selectedProxyId);
    if (
      initialSelected &&
      (!isTauriRuntime() || initialSelected.host !== '127.0.0.1')
    ) {
      runProxySocketTest(initialSelected);
    }

    let unsubLogs: (() => void) | null = null;
    let unsubStats: (() => void) | null = null;
    let unsubTray: (() => void) | null = null;

    subscribeTunnelLogs((entry) => {
      appendLog(entry.level, entry.message);
    }).then((fn) => {
      unsubLogs = fn;
    });

    subscribeTunnelStats((newStats) => {
      setStats(newStats);
      setTrafficHistory((prev) => [
        ...prev.slice(1),
        {
          timestamp: new Date().toLocaleTimeString('ru-RU', { hour12: false }),
          uploadSpeed: newStats.uploadSpeed,
          downloadSpeed: newStats.downloadSpeed,
        },
      ]);
    }).then((fn) => {
      unsubStats = fn;
    });

    subscribeTrayStopped(() => {
      setIsConnected(false);
      setTrafficHistory(createInitialTrafficHistory());
      appendLog('info', 'Туннель остановлен из системного трея Windows');
      refreshExternalIp();
    }).then((fn) => {
      unsubTray = fn;
    });

    return () => {
      if (unsubLogs) unsubLogs();
      if (unsubStats) unsubStats();
      if (unsubTray) unsubTray();
    };
  }, []);

  const handleToggleAdminPreview = () => {
    const next = !isAdmin;
    setWebAdminPreviewState(next);
    setIsAdmin(next);
    if (!next) {
      appendLog(
        'warn',
        'Проверка net session: права администратора отсутствуют (для TUN-режима потребуется повышение прав UAC)'
      );
    } else {
      setErrorBanner(null);
      appendLog('info', 'Проверка net session: права администратора активны');
    }
  };

  const handleRestartAsAdmin = async () => {
    await restartAsAdmin();
    const elevated = await checkAdminPrivileges();
    setIsAdmin(elevated);
    setErrorBanner(null);
  };

  const handleConnectToggle = async () => {
    const activeProxy =
      proxies.find((p) => p.id === selectedProxyId) || proxies[0];
    if (!activeProxy) return;

    setErrorBanner(null);

    if (isConnected) {
      setIsConnecting(true);
      try {
        await stopTunnel();
        setIsConnected(false);
        setTrafficHistory(createInitialTrafficHistory());
        await refreshExternalIp();
      } finally {
        setIsConnecting(false);
      }
      return;
    }

    setIsConnecting(true);
    try {
      const msg = await startTunnel(activeProxy, settings);
      setIsConnected(true);
      appendLog('info', msg);
      await refreshExternalIp();
    } catch (err: any) {
      const raw = String(err?.message || err || 'Ошибка запуска туннеля');
      const cleaned = raw.replace(/^ADMIN_REQUIRED:/, '');
      setErrorBanner(cleaned);
      appendLog('error', cleaned);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSaveProxy = (savedProxy: ProxyConfig) => {
    setProxies((prev) => {
      const exists = prev.some((p) => p.id === savedProxy.id);
      if (exists) {
        return prev.map((p) => (p.id === savedProxy.id ? savedProxy : p));
      }
      return [...prev, savedProxy];
    });
    setSelectedProxyId(savedProxy.id);
    setTimeout(() => runProxySocketTest(savedProxy), 50);
  };

  const handleDeleteProxy = (id: string) => {
    setProxies((prev) => {
      const filtered = prev.filter((p) => p.id !== id);
      if (selectedProxyId === id && filtered.length > 0) {
        setSelectedProxyId(filtered[0].id);
      }
      return filtered;
    });
  };

  const handleUpdateSettings = (partial: Partial<TunnelSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  };

  const handleChangeMode = (mode: TunnelMode) => {
    setErrorBanner(null);
    handleUpdateSettings({ mode });
  };

  const handleImportBundle = (bundle: {
    settings?: Partial<TunnelSettings>;
    proxies?: ProxyConfig[];
  }) => {
    if (bundle.settings) {
      setSettings((prev) => ({ ...prev, ...bundle.settings }));
    }
    if (Array.isArray(bundle.proxies) && bundle.proxies.length > 0) {
      setProxies(bundle.proxies);
      setSelectedProxyId(bundle.proxies[0].id);
    }
    appendLog('info', 'Конфигурация успешно импортирована из JSON');
  };

  const activeProxy =
    proxies.find((p) => p.id === selectedProxyId) || proxies[0] || null;

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      <WindowHeader
        language={language}
        onToggleLanguage={() => setLanguage((l) => (l === 'ru' ? 'en' : 'ru'))}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        isConnected={isConnected}
        isConnecting={isConnecting}
        activeMode={settings.mode}
        closeToTray={settings.closeToTray}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <SidebarNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          language={language}
          isAdmin={isAdmin}
          proxyCount={proxies.length}
          splitAppCount={settings.splitTunnelApps.length}
        />

        <main className="flex-1 min-w-0 h-full overflow-hidden">
          {activeTab === 'dashboard' && (
            <DashboardView
              language={language}
              isConnected={isConnected}
              isConnecting={isConnecting}
              isAdmin={isAdmin}
              onToggleAdminPreview={handleToggleAdminPreview}
              onRestartAsAdmin={handleRestartAsAdmin}
              onConnectToggle={handleConnectToggle}
              proxies={proxies}
              selectedProxyId={selectedProxyId}
              onSelectProxy={setSelectedProxyId}
              onPingActiveProxy={() => handleTestProxyById(selectedProxyId)}
              settings={settings}
              onChangeMode={handleChangeMode}
              stats={stats}
              trafficHistory={trafficHistory}
              externalIp={externalIp}
              isRefreshingIp={isRefreshingIp}
              onRefreshIp={refreshExternalIp}
              logs={logs}
              onClearLogs={() => setLogs([])}
              errorBanner={errorBanner}
            />
          )}

          {activeTab === 'proxies' && (
            <ProxiesView
              language={language}
              proxies={proxies}
              selectedProxyId={selectedProxyId}
              onSelectProxy={setSelectedProxyId}
              onSaveProxy={handleSaveProxy}
              onDeleteProxy={handleDeleteProxy}
              onTestSingleProxy={handleTestProxyById}
              onTestAllProxies={handleTestAllProxies}
            />
          )}

          {activeTab === 'split_tunnel' && (
            <SplitTunnelView
              language={language}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {activeTab === 'diagnostics' && (
            <DiagnosticsView
              language={language}
              activeProxy={activeProxy}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              language={language}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              proxies={proxies}
              onImportBundle={handleImportBundle}
            />
          )}
        </main>
      </div>
    </div>
  );
}
