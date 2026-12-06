import React, { useState } from 'react';
import {
  Plus,
  Activity,
  Check,
  Edit2,
  Trash2,
  Lock,
  Unlock,
} from 'lucide-react';
import { Language, ProxyConfig, ProxyProtocol } from '../types';
import { getTranslation } from '../i18n';
import { validateProxyForm } from '../utils/singboxConfig';
import { Tooltip } from './Tooltip';

interface ProxiesViewProps {
  language: Language;
  proxies: ProxyConfig[];
  selectedProxyId: string;
  onSelectProxy: (id: string) => void;
  onSaveProxy: (proxy: ProxyConfig) => void;
  onDeleteProxy: (id: string) => void;
  onTestSingleProxy: (id: string) => void;
  onTestAllProxies: () => void;
}

export const ProxiesView: React.FC<ProxiesViewProps> = ({
  language,
  proxies,
  selectedProxyId,
  onSelectProxy,
  onSaveProxy,
  onDeleteProxy,
  onTestSingleProxy,
  onTestAllProxies,
}) => {
  const t = getTranslation(language);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<ProxyProtocol>('socks5');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('1080');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const openAddForm = () => {
    setEditingId(null);
    setName('');
    setProtocol('socks5');
    setHost('127.0.0.1');
    setPort('10808');
    setUsername('');
    setPassword('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (proxy: ProxyConfig) => {
    setEditingId(proxy.id);
    setName(proxy.name);
    setProtocol(proxy.protocol);
    setHost(proxy.host);
    setPort(String(proxy.port));
    setUsername(proxy.username || '');
    setPassword(proxy.password || '');
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateProxyForm({ name, host, port });
    if (!check.valid) {
      setFormError(language === 'ru' ? check.errorRu || '' : check.errorEn || '');
      return;
    }

    const newProxy: ProxyConfig = {
      id: editingId || `proxy-${Date.now()}`,
      name: name.trim(),
      protocol,
      host: host.trim(),
      port: Number(port),
      username: username.trim() || undefined,
      password: password || undefined,
      lastCheckStatus: 'idle',
      lastLatencyMs: null,
      lastError: null,
    };

    onSaveProxy(newProxy);
    setIsFormOpen(false);
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {t.proxies.title}
        </h1>

        <div className="flex items-center gap-3">
          <Tooltip text={t.tooltips.testAllProxies} position="bottom" align="right">
            <button
              type="button"
              onClick={onTestAllProxies}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{t.proxies.testAll}</span>
            </button>
          </Tooltip>

          <Tooltip text={t.tooltips.addProxy} position="bottom" align="right">
            <button
              type="button"
              onClick={openAddForm}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.proxies.addServer}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="proxy-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.proxies.nameLabel}
              </label>
              <input
                id="proxy-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="NL Amsterdam #1"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="proxy-protocol"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.proxies.protocolLabel}
              </label>
              <select
                id="proxy-protocol"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as ProxyProtocol)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="socks5">SOCKS5</option>
                <option value="http">HTTP / HTTPS (CONNECT)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="proxy-host"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.proxies.hostLabel}
              </label>
              <input
                id="proxy-host"
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="127.0.0.1"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="proxy-port"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.proxies.portLabel}
              </label>
              <input
                id="proxy-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="1080"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="proxy-username"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.proxies.usernameLabel}
              </label>
              <input
                id="proxy-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="proxy_user"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="proxy-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t.proxies.passwordLabel}
              </label>
              <input
                id="proxy-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {formError && (
            <div className="text-xs text-red-600 dark:text-red-400 font-medium">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out"
            >
              {t.proxies.cancelBtn}
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors duration-150 ease-out"
            >
              {t.proxies.saveBtn}
            </button>
          </div>
        </form>
      )}

      {proxies.length === 0 ? (
        <div className="p-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm text-slate-500">
          {t.proxies.emptyList}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {proxies.map((proxy) => {
            const isSelected = proxy.id === selectedProxyId;
            const hasAuth = Boolean(proxy.username && proxy.username.trim().length > 0);

            return (
              <div
                key={proxy.id}
                className={`p-5 rounded-lg border transition-colors duration-150 ease-out flex flex-col justify-between gap-4 ${
                  isSelected
                    ? 'border-blue-600 bg-white dark:bg-slate-900 dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {proxy.name}
                    </h2>

                    <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {proxy.lastCheckStatus === 'checking'
                        ? '...'
                        : typeof proxy.lastLatencyMs === 'number'
                        ? `${proxy.lastLatencyMs} ${language === 'ru' ? 'мс' : 'ms'}`
                        : '—'}
                    </span>
                  </div>

                  {/* Unboxed metadata with · separators (Zero-Pill Discipline) */}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span className="text-slate-700 dark:text-slate-300 font-medium">
                      {proxy.protocol.toUpperCase()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {proxy.host}:{proxy.port}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-sans">
                      {hasAuth ? (
                        <>
                          <Lock className="w-3 h-3" />
                          <span>{proxy.username}</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3" />
                          <span>{t.proxies.noAuth}</span>
                        </>
                      )}
                    </span>
                  </div>

                  {proxy.lastError && (
                    <div className="text-xs text-red-600 dark:text-red-400 pt-1">
                      {proxy.lastError}
                    </div>
                  )}

                  {proxy.authVerified && !proxy.lastError && (
                    <div className="text-xs text-emerald-600 dark:text-emerald-400 pt-1">
                      {t.proxies.authVerified}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectProxy(proxy.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap ${
                      isSelected
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                    <span>
                      {isSelected ? t.proxies.activeTag : t.proxies.selectBtn}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <Tooltip text={t.tooltips.testProxySocket} position="top" align="right">
                      <button
                        type="button"
                        onClick={() => onTestSingleProxy(proxy.id)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out whitespace-nowrap"
                      >
                        {t.proxies.testBtn}
                      </button>
                    </Tooltip>

                    <Tooltip text={t.tooltips.editProxy} position="top" align="right">
                      <button
                        type="button"
                        onClick={() => openEditForm(proxy)}
                        aria-label={`${t.proxies.editBtn} ${proxy.name}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </Tooltip>

                    <Tooltip text={t.tooltips.deleteProxy} position="top" align="right">
                      <button
                        type="button"
                        onClick={() => onDeleteProxy(proxy.id)}
                        aria-label={`${t.proxies.deleteBtn} ${proxy.name}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
