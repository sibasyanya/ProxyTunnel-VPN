import React, { useEffect, useState } from 'react';
import { Minus, Square, Copy, X, Sun, Moon, Shield } from 'lucide-react';
import { Language, ThemeMode, TunnelMode } from '../types';
import { getTranslation } from '../i18n';
import {
  windowCloseOrHide,
  windowIsMaximized,
  windowMinimize,
  windowToggleMaximize,
} from '../utils/tauriBridge';
import { Tooltip } from './Tooltip';

interface WindowHeaderProps {
  language: Language;
  onToggleLanguage: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  isConnected: boolean;
  isConnecting: boolean;
  activeMode: TunnelMode;
  closeToTray: boolean;
}

export const WindowHeader: React.FC<WindowHeaderProps> = ({
  language,
  onToggleLanguage,
  theme,
  onToggleTheme,
  isConnected,
  isConnecting,
  activeMode,
  closeToTray,
}) => {
  const t = getTranslation(language);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    windowIsMaximized()
      .then(setIsMaximized)
      .catch(() => {});
  }, []);

  const handleToggleMaximize = async () => {
    const next = await windowToggleMaximize();
    setIsMaximized(next);
  };

  const statusText = isConnecting
    ? t.status.connecting
    : isConnected
    ? `${t.status.connected} · ${activeMode === 'tun' ? 'TUN (sing-box)' : '127.0.0.1:10800'}`
    : t.status.disconnected;

  return (
    <header className="h-12 px-4 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 select-none shrink-0">
      {/* Zone 1 + Zone 2: Draggable titlebar region (double-click toggles maximize) */}
      <div
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="flex-1 h-full flex items-center justify-between gap-8 min-w-0"
      >
        <div className="flex items-center gap-2 shrink-0 pointer-events-none">
          <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {t.appName}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0 pointer-events-none">
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full ${
              isConnecting
                ? 'bg-amber-500 animate-pulse'
                : isConnected
                ? 'bg-emerald-600 dark:bg-emerald-500'
                : 'bg-slate-400 dark:bg-slate-600'
            }`}
          />
          <span>{statusText}</span>
        </div>

        <div className="w-4 shrink-0 pointer-events-none" aria-hidden="true" />
      </div>

      {/* Zone 3: Language, Theme & Frameless Window Controls (outside drag region so clicks always register) */}
      <div className="flex items-center gap-2 shrink-0">
        <Tooltip text={t.tooltips.toggleLanguage} position="bottom" align="right">
          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label={language === 'ru' ? 'Switch language to English' : 'Переключить язык на русский'}
            className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out whitespace-nowrap shrink-0"
          >
            {language === 'ru' ? 'RU' : 'EN'}
          </button>
        </Tooltip>

        <Tooltip text={t.tooltips.toggleTheme} position="bottom" align="right">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </Tooltip>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={() => windowMinimize()}
          title={language === 'ru' ? 'Свернуть окно' : 'Minimize'}
          aria-label={language === 'ru' ? 'Свернуть окно' : 'Minimize window'}
          className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handleToggleMaximize}
          title={
            isMaximized
              ? language === 'ru'
                ? 'Восстановить размер'
                : 'Restore'
              : language === 'ru'
              ? 'Развернуть окно'
              : 'Maximize'
          }
          aria-label={language === 'ru' ? 'Развернуть окно' : 'Maximize window'}
          className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out"
        >
          {isMaximized ? (
            <Copy className="w-3.5 h-3.5" />
          ) : (
            <Square className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => windowCloseOrHide(closeToTray)}
          title={
            closeToTray
              ? language === 'ru'
                ? 'Свернуть в системный трей'
                : 'Minimize to system tray'
              : language === 'ru'
              ? 'Закрыть приложение'
              : 'Close application'
          }
          aria-label={language === 'ru' ? 'Закрыть окно' : 'Close window'}
          className="p-1.5 rounded text-slate-500 hover:text-white hover:bg-red-600 dark:text-slate-400 dark:hover:text-white dark:hover:bg-red-600 transition-colors duration-150 ease-out"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
