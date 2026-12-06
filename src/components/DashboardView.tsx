import React, { useState } from 'react';
import {
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  FileCode,
  ArrowDown,
  ArrowUp,
  Download,
} from 'lucide-react';
import {
  APP_VERSION,
  ExternalIpInfo,
  Language,
  LogEntry,
  ProxyConfig,
  TrafficPoint,
  TunnelMode,
  TunnelSettings,
  TunnelStats,
} from '../types';
import { getTranslation } from '../i18n';
import {
  buildSingboxConfigJson,
  formatBytes,
  formatLogsForExport,
  formatSpeed,
} from '../utils/singboxConfig';
import { isTauriRuntime, saveTextFile } from '../utils/tauriBridge';
import { Tooltip } from './Tooltip';

interface DashboardViewProps {
  language: Language;
  isConnected: boolean;
  isConnecting: boolean;
  isAdmin: boolean;
  onToggleAdminPreview: () => void;
  onRestartAsAdmin: () => void;
  onConnectToggle: () => void;
  proxies: ProxyConfig[];
  selectedProxyId: string;
  onSelectProxy: (id: string) => void;
  onPingActiveProxy: () => void;
  settings: TunnelSettings;
  onChangeMode: (mode: TunnelMode) => void;
  stats: TunnelStats;
  trafficHistory: TrafficPoint[];
  externalIp: ExternalIpInfo;
  isRefreshingIp: boolean;
  onRefreshIp: () => void;
  logs: LogEntry[];
  onClearLogs: () => void;
  errorBanner: string | null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  language,
  isConnected,
  isConnecting,
  isAdmin,
  onToggleAdminPreview,
  onRestartAsAdmin,
  onConnectToggle,
  proxies,
  selectedProxyId,
  onSelectProxy,
  onPingActiveProxy,
  settings,
  onChangeMode,
  stats,
  trafficHistory,
  externalIp,
  isRefreshingIp,
  onRefreshIp,
  logs,
  onClearLogs,
  errorBanner,
}) => {
  const t = getTranslation(language);
  const [showConfigPreview, setShowConfigPreview] = useState(false);
  const [logExportFeedback, setLogExportFeedback] = useState<string | null>(null);

  const activeProxy =
    proxies.find((p) => p.id === selectedProxyId) || proxies[0] || null;

  const dnsLabel =
    settings.dnsProvider === 'cloudflare'
      ? 'https://1.1.1.1 (Cloudflare)'
      : settings.dnsProvider === 'google'
      ? 'https://8.8.8.8 (Google)'
      : settings.dnsProvider === 'quad9'
      ? 'https://9.9.9.9 (Quad9)'
      : settings.customDns || '1.1.1.1';

  // Compute SVG polyline points for Tufte-style clean 1px chart
  const chartWidth = 560;
  const chartHeight = 110;
  const maxVal = Math.max(
    1024 * 64,
    ...trafficHistory.map((p) => Math.max(p.downloadSpeed, p.uploadSpeed))
  );

  const buildPolyline = (key: 'downloadSpeed' | 'uploadSpeed') => {
    if (trafficHistory.length === 0) return '';
    return trafficHistory
      .map((pt, idx) => {
        const x =
          trafficHistory.length === 1
            ? chartWidth
            : (idx / (trafficHistory.length - 1)) * (chartWidth - 90);
        const y =
          chartHeight -
          12 -
          Math.min(1, pt[key] / maxVal) * (chartHeight - 24);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const downPoints = buildPolyline('downloadSpeed');
  const upPoints = buildPolyline('uploadSpeed');

  const lastPoint =
    trafficHistory[trafficHistory.length - 1] || {
      downloadSpeed: 0,
      uploadSpeed: 0,
    };
  const lastDownY =
    chartHeight -
    12 -
    Math.min(1, lastPoint.downloadSpeed / maxVal) * (chartHeight - 24);
  const lastUpY =
    chartHeight -
    12 -
    Math.min(1, lastPoint.uploadSpeed / maxVal) * (chartHeight - 24);

  const configJsonString = activeProxy
    ? JSON.stringify(buildSingboxConfigJson(activeProxy, settings), null, 2)
    : '{}';

  const handleExportLogs = async () => {
    const now = new Date();
    const stamp = now
      .toISOString()
      .replace(/T/, '_')
      .replace(/:/g, '-')
      .slice(0, 19);
    const filename = `proxytunnel-v${APP_VERSION}-log-${stamp}.log`;
    const proxyLabel = activeProxy
      ? `${activeProxy.name} (${activeProxy.protocol.toUpperCase()} ${activeProxy.host}:${activeProxy.port})`
      : 'None';
    const content = formatLogsForExport(logs, {
      appVersion: APP_VERSION,
      mode: settings.mode,
      dns: dnsLabel,
      proxyLabel,
      exportedAt: now.toISOString(),
    });
    try {
      const result = await saveTextFile(filename, content, 'Log Files', ['log', 'txt']);
      if (result.saved) {
        setLogExportFeedback(t.dashboard.logsExported);
        setTimeout(() => setLogExportFeedback(null), 2500);
      }
    } catch {
      // ignore cancelled or failed save
    }
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {t.dashboard.title}
        </h1>

        <div className="flex items-center gap-3">
          {!isTauriRuntime() && (
            <button
              type="button"
              onClick={onToggleAdminPreview}
              className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out whitespace-nowrap"
            >
              {isAdmin ? t.status.simulateNoAdmin : t.status.adminActive}
            </button>
          )}

          {!isAdmin && (
            <button
              type="button"
              onClick={onRestartAsAdmin}
              className="px-3 py-1.5 text-xs font-medium rounded bg-amber-600 text-white hover:bg-amber-700 transition-colors duration-150 ease-out whitespace-nowrap flex items-center gap-1.5"
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{t.status.restartAsAdmin}</span>
            </button>
          )}
        </div>
      </div>

      {errorBanner && (
        <div
          role="alert"
          className="p-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 flex items-center justify-between gap-4 text-sm text-red-800 dark:text-red-300"
        >
          <span>{errorBanner}</span>
          {!isAdmin && settings.mode === 'tun' && (
            <button
              type="button"
              onClick={onRestartAsAdmin}
              className="px-3 py-1.5 text-xs font-medium rounded bg-red-700 text-white hover:bg-red-800 transition-colors duration-150 ease-out whitespace-nowrap shrink-0"
            >
              {t.status.restartAsAdmin}
            </button>
          )}
        </div>
      )}

      {/* Primary Connection Bar + Mode Switch + Active Proxy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Primary Connection Action & Active Proxy Selector */}
        <section className="lg:col-span-5 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <label
                htmlFor="active-proxy-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                {t.dashboard.activeServer}
              </label>
              {activeProxy && (
                <Tooltip text={t.tooltips.pingActiveProxy} position="top" align="right">
                  <button
                    type="button"
                    onClick={onPingActiveProxy}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    {t.dashboard.pingNow}
                  </button>
                </Tooltip>
              )}
            </div>

            <select
              id="active-proxy-select"
              value={selectedProxyId}
              onChange={(e) => onSelectProxy(e.target.value)}
              disabled={isConnected || isConnecting}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
            >
              {proxies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.protocol.toUpperCase()} · {p.host}:{p.port})
                </option>
              ))}
            </select>

            {activeProxy && (
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                <span>{activeProxy.protocol.toUpperCase()}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeProxy.host}:{activeProxy.port}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    typeof activeProxy.lastLatencyMs === 'number'
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : 'text-slate-500'
                  }
                >
                  {typeof activeProxy.lastLatencyMs === 'number'
                    ? `${activeProxy.lastLatencyMs} ${language === 'ru' ? 'мс' : 'ms'}`
                    : '—'}
                </span>
              </div>
            )}
          </div>

          <Tooltip text={t.tooltips.connectBtn} position="top" align="center" className="w-full">
            <button
              type="button"
              onClick={onConnectToggle}
              disabled={isConnecting || !activeProxy}
              className={`w-full py-3.5 px-5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors duration-150 ease-out whitespace-nowrap ${
                isConnected
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              } disabled:opacity-50`}
            >
              <Power className="w-4 h-4 shrink-0" />
              <span>
                {isConnecting
                  ? t.status.connecting
                  : isConnected
                  ? t.dashboard.disconnectBtn
                  : t.dashboard.connectBtn}
              </span>
            </button>
          </Tooltip>
        </section>

        {/* Right: Tunneling Mode Selector (TUN Layer 3 vs System Proxy) */}
        <section className="lg:col-span-7 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.modeLabel}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              {isAdmin ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>UAC OK</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>{t.status.adminMissing}</span>
                </>
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <Tooltip text={t.tooltips.tunMode} position="bottom" align="left" className="w-full h-full">
              <button
                type="button"
                onClick={() => onChangeMode('tun')}
                disabled={isConnected || isConnecting}
                className={`w-full h-full p-4 rounded-lg border text-left transition-colors duration-150 ease-out flex flex-col justify-between gap-2 ${
                  settings.mode === 'tun'
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                } disabled:opacity-60`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {t.dashboard.tunMode}
                  </span>
                  <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                    sing-box + Wintun
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t.dashboard.tunDesc}
                </p>
              </button>
            </Tooltip>

            <Tooltip text={t.tooltips.sysProxyMode} position="bottom" align="right" className="w-full h-full">
              <button
                type="button"
                onClick={() => onChangeMode('system_proxy')}
                disabled={isConnected || isConnecting}
                className={`w-full h-full p-4 rounded-lg border text-left transition-colors duration-150 ease-out flex flex-col justify-between gap-2 ${
                  settings.mode === 'system_proxy'
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                } disabled:opacity-60`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.dashboard.sysProxyMode}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    127.0.0.1:10800
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t.dashboard.sysProxyDesc}
                </p>
              </button>
            </Tooltip>
          </div>
        </section>
      </div>

      {/* Real-time Telemetry Strip & Tufte Throughput Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <ArrowDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{t.dashboard.downloadSpeed}</span>
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatSpeed(stats.downloadSpeed, language)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {t.dashboard.totalDownloaded}: {formatBytes(stats.totalDownloaded, language)}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <ArrowUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>{t.dashboard.uploadSpeed}</span>
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatSpeed(stats.uploadSpeed, language)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {t.dashboard.totalUploaded}: {formatBytes(stats.totalUploaded, language)}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{t.dashboard.externalIp}</span>
                <Tooltip text={t.tooltips.refreshIp} position="top" align="right">
                  <button
                    type="button"
                    onClick={onRefreshIp}
                    aria-label={t.dashboard.refreshIp}
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshingIp ? 'animate-spin' : ''}`} />
                  </button>
                </Tooltip>
              </div>
              <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {externalIp.ip}
              </div>
              <div className="text-slate-500 dark:text-slate-400 truncate">
                {[externalIp.city, externalIp.country].filter(Boolean).join(', ') || '—'}
              </div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {t.dashboard.adapterInterface}
              </div>
              <div className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                {settings.mode === 'tun' ? 'ProxyTunnel (MTU ' + settings.mtu + ')' : 'WinINet / 127.0.0.1:10800'}
              </div>
              <div className="text-slate-500 dark:text-slate-400 truncate font-mono">
                DNS: {dnsLabel}
              </div>
            </div>
          </div>
        </section>

        {/* Right: Minimalist Tufte Chart (U12-U16 compliant: metric title, 1px hairline grid, direct endpoint labels) */}
        <section className="lg:col-span-7 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.trafficChartTitle}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              max {formatSpeed(maxVal, language)}
            </span>
          </div>

          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-28 overflow-visible"
              role="img"
              aria-label={t.dashboard.trafficChartTitle}
            >
              {/* 1px neutral grid lines (U15) */}
              <line
                x1="0"
                y1={12}
                x2={chartWidth - 90}
                y2={12}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />
              <line
                x1="0"
                y1={chartHeight / 2}
                x2={chartWidth - 90}
                y2={chartHeight / 2}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />
              <line
                x1="0"
                y1={chartHeight - 12}
                x2={chartWidth - 90}
                y2={chartHeight - 12}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />

              {/* Download series */}
              {downPoints && (
                <polyline
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="1.75"
                  points={downPoints}
                />
              )}

              {/* Upload series */}
              {upPoints && (
                <polyline
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="1.75"
                  points={upPoints}
                />
              )}

              {/* Direct endpoint labels instead of separate legend box (U16) */}
              <text
                x={chartWidth - 82}
                y={Math.max(14, Math.min(chartHeight - 16, lastDownY))}
                className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono"
              >
                ↓ {formatSpeed(lastPoint.downloadSpeed, language)}
              </text>
              <text
                x={chartWidth - 82}
                y={Math.max(26, Math.min(chartHeight - 4, lastUpY + 10))}
                className="fill-blue-600 dark:fill-blue-400 text-[10px] font-mono"
              >
                ↑ {formatSpeed(lastPoint.uploadSpeed, language)}
              </text>
            </svg>
          </div>
        </section>
      </div>

      {/* Live Kernel Event Log & sing-box v1.12+ Config Inspector */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-slate-500 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.logsTitle}
            </h2>
            {logExportFeedback && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                {logExportFeedback}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Tooltip text={t.tooltips.previewConfig} position="top" align="right">
              <button
                type="button"
                onClick={() => setShowConfigPreview((prev) => !prev)}
                className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>
                  {showConfigPreview
                    ? t.dashboard.hideConfig
                    : t.dashboard.previewConfig}
                </span>
              </button>
            </Tooltip>

            <Tooltip text={t.tooltips.exportLogs} position="top" align="right">
              <button
                type="button"
                onClick={handleExportLogs}
                className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.dashboard.exportLogs}</span>
              </button>
            </Tooltip>

            <Tooltip text={t.tooltips.clearLogs} position="top" align="right">
              <button
                type="button"
                onClick={onClearLogs}
                className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out whitespace-nowrap"
              >
                {t.dashboard.clearLogs}
              </button>
            </Tooltip>
          </div>
        </div>

        {showConfigPreview ? (
          <pre className="p-4 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 overflow-x-auto max-h-56 leading-relaxed rounded-b-lg">
            {configJsonString}
          </pre>
        ) : (
          <div
            data-testid="event-log-panel"
            className="p-4 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-mono text-xs space-y-1.5 max-h-48 overflow-y-auto rounded-b-lg"
          >
            {logs.length === 0 ? (
              <div className="text-slate-500">—</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="flex items-start gap-3 leading-relaxed">
                  <span className="text-slate-500 tabular-nums shrink-0">
                    {entry.time}
                  </span>
                  <span
                    className={
                      entry.level === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : entry.level === 'warn'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-800 dark:text-slate-200'
                    }
                  >
                    {entry.message}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
};
