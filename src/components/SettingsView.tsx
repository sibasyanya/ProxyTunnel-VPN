import React, { useRef, useState } from 'react';
import {
  Download,
  Upload,
  RefreshCw,
  ArrowDownToLine,
} from 'lucide-react';
import {
  APP_VERSION,
  DnsProvider,
  GithubReleaseInfo,
  Language,
  OFFICIAL_GITHUB_REPO,
  ProxyConfig,
  TunnelSettings,
} from '../types';
import { getTranslation } from '../i18n';
import {
  checkGithubUpdates,
  downloadAndInstallUpdate,
  saveTextFile,
} from '../utils/tauriBridge';
import { InfoTooltip, Tooltip } from './Tooltip';

interface SettingsViewProps {
  language: Language;
  settings: TunnelSettings;
  onUpdateSettings: (partial: Partial<TunnelSettings>) => void;
  proxies: ProxyConfig[];
  onImportBundle: (data: {
    settings?: Partial<TunnelSettings>;
    proxies?: ProxyConfig[];
  }) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  language,
  settings,
  onUpdateSettings,
  proxies,
  onImportBundle,
}) => {
  const t = getTranslation(language);

  const [releaseInfo, setReleaseInfo] = useState<GithubReleaseInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportJson = async () => {
    const payload = {
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      settings,
      proxies,
    };
    await saveTextFile(
      `proxytunnel-config-v${APP_VERSION}.json`,
      JSON.stringify(payload, null, 2),
      'JSON Files',
      ['json']
    );
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      onImportBundle({
        settings: parsed.settings,
        proxies: parsed.proxies,
      });
    } catch {
      setUpdateError(
        language === 'ru'
          ? 'Некорректный формат файла JSON'
          : 'Invalid JSON configuration file'
      );
    }
    e.target.value = '';
  };

  const handleCheckUpdates = async () => {
    setIsCheckingUpdate(true);
    setUpdateError(null);
    setInstallMessage(null);
    setReleaseInfo(null);
    try {
      const info = await checkGithubUpdates(OFFICIAL_GITHUB_REPO);
      setReleaseInfo(info);
    } catch (err: any) {
      setUpdateError(err?.message || 'Ошибка при проверке релизов GitHub');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!releaseInfo) return;
    try {
      const target = await downloadAndInstallUpdate(
        releaseInfo.downloadUrl,
        releaseInfo.assetName
      );
      setInstallMessage(
        language === 'ru'
          ? `Установщик ${target} запущен`
          : `Installer ${target} launched`
      );
    } catch (err: any) {
      setUpdateError(err?.message || 'Ошибка запуска обновления');
    }
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {t.settings.title}
        </h1>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {t.settings.versionLabel}: v{APP_VERSION}
        </span>
      </div>

      {/* DNS, MTU & Leak Protection */}
      <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <label
                htmlFor="dns-provider-select"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {t.settings.dnsProviderLabel}
              </label>
              <InfoTooltip text={t.tooltips.dnsProvider} position="bottom" align="left" />
            </div>
            <select
              id="dns-provider-select"
              value={settings.dnsProvider}
              onChange={(e) =>
                onUpdateSettings({ dnsProvider: e.target.value as DnsProvider })
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="cloudflare">Cloudflare (https://1.1.1.1)</option>
              <option value="google">Google (https://8.8.8.8)</option>
              <option value="quad9">Quad9 (https://9.9.9.9)</option>
              <option value="custom">Custom UDP DNS</option>
            </select>
          </div>

          {settings.dnsProvider === 'custom' && (
            <div>
              <label
                htmlFor="custom-dns-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.settings.customDnsLabel}
              </label>
              <input
                id="custom-dns-input"
                type="text"
                value={settings.customDns}
                onChange={(e) => onUpdateSettings({ customDns: e.target.value })}
                placeholder="94.140.14.14"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <label
                htmlFor="mtu-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {t.settings.mtuLabel}
              </label>
              <InfoTooltip text={t.tooltips.mtu} position="bottom" align="left" />
            </div>
            <input
              id="mtu-input"
              type="number"
              min={1280}
              max={1500}
              step={10}
              value={settings.mtu}
              onChange={(e) =>
                onUpdateSettings({
                  mtu: Math.max(1280, Math.min(1500, Number(e.target.value) || 1400)),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-3 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.ipv6Block}
                onChange={(e) => onUpdateSettings({ ipv6Block: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>{t.settings.ipv6BlockLabel}</span>
            </label>
            <InfoTooltip text={t.tooltips.ipv6Block} position="top" align="left" />
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-3 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.quicBlock}
                onChange={(e) => onUpdateSettings({ quicBlock: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>{t.settings.quicBlockLabel}</span>
            </label>
            <InfoTooltip text={t.tooltips.quicBlock} position="top" align="left" />
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-3 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.killSwitch}
                onChange={(e) => onUpdateSettings({ killSwitch: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>{t.settings.killSwitchLabel}</span>
            </label>
            <InfoTooltip text={t.tooltips.killSwitch} position="top" align="left" />
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-3 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.closeToTray}
                onChange={(e) => onUpdateSettings({ closeToTray: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>{t.settings.closeToTrayLabel}</span>
            </label>
            <InfoTooltip text={t.tooltips.closeToTray} position="top" align="left" />
          </div>
        </div>
      </section>

      {/* JSON Backup Export & Import */}
      <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t.settings.backupTitle}
        </h2>

        <div className="flex items-center gap-3">
          <Tooltip text={t.tooltips.exportJson} position="top" align="right">
            <button
              type="button"
              onClick={handleExportJson}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.settings.exportJson}</span>
            </button>
          </Tooltip>

          <Tooltip text={t.tooltips.importJson} position="top" align="right">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t.settings.importJson}</span>
            </button>
          </Tooltip>

          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            onChange={handleImportJson}
            className="hidden"
          />
        </div>
      </section>

      {/* Application Auto-Updater (Single Button, Official Repository) */}
      <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.settings.updatesTitle}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              v{APP_VERSION}
            </span>
          </div>

          <Tooltip text={t.tooltips.checkUpdates} position="top" align="right">
            <button
              type="button"
              onClick={handleCheckUpdates}
              disabled={isCheckingUpdate}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
              <span>
                {isCheckingUpdate ? t.settings.checkingUpdates : t.settings.checkUpdatesBtn}
              </span>
            </button>
          </Tooltip>
        </div>

        {updateError && (
          <div role="alert" className="text-xs text-red-600 dark:text-red-400">
            {updateError}
          </div>
        )}

        {installMessage && (
          <div className="text-xs text-emerald-600 dark:text-emerald-400">
            {installMessage}
          </div>
        )}

        {releaseInfo && (
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2 text-xs">
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {releaseInfo.hasUpdate ? t.settings.updateAvailable : t.settings.upToDate}: v
                {releaseInfo.latestVersion}
              </span>
              <span className="text-slate-500">{releaseInfo.assetName}</span>
            </div>

            {releaseInfo.releaseNotes && (
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {releaseInfo.releaseNotes}
              </p>
            )}

            {releaseInfo.hasUpdate && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleInstallUpdate}
                  className="px-3.5 py-1.5 text-xs font-medium rounded bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  <span>{t.settings.installUpdateBtn}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
