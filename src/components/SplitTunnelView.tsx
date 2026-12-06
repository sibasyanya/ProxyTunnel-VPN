import React, { useRef, useState } from 'react';
import { Plus, Trash2, Cpu, FolderOpen, X } from 'lucide-react';
import {
  Language,
  ProcessItem,
  SplitTunnelMode,
  TunnelSettings,
} from '../types';
import { getTranslation } from '../i18n';
import {
  isTauriRuntime,
  listRunningProcesses,
  pickExeFileNative,
} from '../utils/tauriBridge';
import { Tooltip } from './Tooltip';

interface SplitTunnelViewProps {
  language: Language;
  settings: TunnelSettings;
  onUpdateSettings: (partial: Partial<TunnelSettings>) => void;
}

export const SplitTunnelView: React.FC<SplitTunnelViewProps> = ({
  language,
  settings,
  onUpdateSettings,
}) => {
  const t = getTranslation(language);

  const [exeInput, setExeInput] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [runningProcesses, setRunningProcesses] = useState<ProcessItem[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const addAppToSplitList = (rawName: string) => {
    const clean = rawName.trim().split(/[\\/]/).pop() || '';
    if (!clean) return;
    const normalized = clean.toLowerCase().endsWith('.exe') ? clean : `${clean}.exe`;

    if (
      !settings.splitTunnelApps.some(
        (existing) => existing.toLowerCase() === normalized.toLowerCase()
      )
    ) {
      onUpdateSettings({
        splitTunnelApps: [...settings.splitTunnelApps, normalized],
      });
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exeInput.trim()) return;
    addAppToSplitList(exeInput);
    setExeInput('');
  };

  const handleRemoveApp = (name: string) => {
    onUpdateSettings({
      splitTunnelApps: settings.splitTunnelApps.filter((a) => a !== name),
    });
  };

  const handleOpenProcessPicker = async () => {
    const list = await listRunningProcesses();
    setRunningProcesses(list);
    setSearchFilter('');
    setIsModalOpen(true);
  };

  const handleBrowseExe = async () => {
    if (isTauriRuntime()) {
      const selectedPath = await pickExeFileNative();
      if (selectedPath) {
        addAppToSplitList(selectedPath);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file?.name) {
      addAppToSplitList(file.name);
    }
    e.target.value = '';
  };

  const filteredProcesses = runningProcesses.filter((proc) =>
    proc.name.toLowerCase().includes(searchFilter.toLowerCase())
  );

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
        {t.split.title}
      </h1>

      {/* Mode Selection: Blacklist vs Whitelist */}
      <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t.split.modeLabel}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Tooltip text={t.tooltips.blacklistMode} position="bottom" align="left" className="w-full">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ splitTunnelMode: 'blacklist' as SplitTunnelMode })
              }
              className={`w-full p-4 rounded-lg border text-left transition-colors duration-150 ease-out space-y-1.5 ${
                settings.splitTunnelMode === 'blacklist'
                  ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.split.blacklistMode}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.split.blacklistDesc}
              </p>
            </button>
          </Tooltip>

          <Tooltip text={t.tooltips.whitelistMode} position="bottom" align="right" className="w-full">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ splitTunnelMode: 'whitelist' as SplitTunnelMode })
              }
              className={`w-full p-4 rounded-lg border text-left transition-colors duration-150 ease-out space-y-1.5 ${
                settings.splitTunnelMode === 'whitelist'
                  ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.split.whitelistMode}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.split.whitelistDesc}
              </p>
            </button>
          </Tooltip>
        </div>
      </section>

      {/* Add Process Controls */}
      <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <form onSubmit={handleManualSubmit} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-60">
            <label
              htmlFor="split-exe-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {t.split.inputLabel}
            </label>
            <input
              id="split-exe-input"
              type="text"
              value={exeInput}
              onChange={(e) => setExeInput(e.target.value)}
              placeholder="Cursor.exe"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap h-9.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.split.addBtn}</span>
          </button>

          <Tooltip text={t.tooltips.pickRunning} position="top" align="center">
            <button
              type="button"
              onClick={handleOpenProcessPicker}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap h-9.5"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>{t.split.pickRunning}</span>
            </button>
          </Tooltip>

          <Tooltip text={t.tooltips.browseExe} position="top" align="right">
            <button
              type="button"
              onClick={handleBrowseExe}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap h-9.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{t.split.browseFile}</span>
            </button>
          </Tooltip>

          <input
            ref={fileInputRef}
            type="file"
            accept=".exe"
            onChange={handleFilePicked}
            className="hidden"
          />
        </form>

        {/* Active Process List */}
        {settings.splitTunnelApps.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 border-t border-slate-200 dark:border-slate-800">
            {t.split.emptyApps}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {settings.splitTunnelApps.map((appName) => (
              <div
                key={appName}
                className="py-2.5 px-2 flex items-center justify-between text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {appName}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {settings.splitTunnelMode === 'blacklist'
                      ? 'outbound: direct'
                      : 'outbound: proxy'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveApp(appName)}
                  aria-label={`${t.split.removeApp} ${appName}`}
                  className="p-1.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 transition-colors duration-150 ease-out"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Running Windows Processes Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.split.runningModalTitle}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.split.runningModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label={t.split.closeModal}
                className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800">
              <label htmlFor="process-search" className="sr-only">
                {t.split.runningSearchLabel}
              </label>
              <input
                id="process-search"
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder={t.split.runningSearchLabel}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {filteredProcesses.map((proc) => {
                const alreadyAdded = settings.splitTunnelApps.some(
                  (a) => a.toLowerCase() === proc.name.toLowerCase()
                );
                return (
                  <div
                    key={proc.pid}
                    className="px-5 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-mono font-medium text-slate-900 dark:text-slate-100">
                        {proc.name}{' '}
                        <span className="text-xs text-slate-500">PID {proc.pid}</span>
                      </div>
                      <div className="text-xs text-slate-500 truncate font-mono">
                        {proc.exePath}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => addAppToSplitList(proc.name)}
                      className="px-3 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {alreadyAdded ? '✓' : t.split.addBtn}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
