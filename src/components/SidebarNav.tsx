import React from 'react';
import {
  Activity,
  Server,
  GitBranch,
  Stethoscope,
  Settings,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import { Language, NavTab, APP_VERSION } from '../types';
import { getTranslation } from '../i18n';

interface SidebarNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  language: Language;
  isAdmin: boolean;
  proxyCount: number;
  splitAppCount: number;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeTab,
  onSelectTab,
  language,
  isAdmin,
  proxyCount,
  splitAppCount,
}) => {
  const t = getTranslation(language);

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: t.nav.dashboard, icon: Activity },
    { id: 'proxies', label: t.nav.proxies, icon: Server, count: proxyCount },
    { id: 'split_tunnel', label: t.nav.splitTunnel, icon: GitBranch, count: splitAppCount },
    { id: 'diagnostics', label: t.nav.diagnostics, icon: Stethoscope },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  return (
    <aside className="w-60 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between shrink-0 select-none">
      <nav aria-label="Main Navigation" className="p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 ease-out whitespace-nowrap ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive
                      ? 'text-blue-100'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2">
          {isAdmin ? (
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          <span className="leading-snug">
            {isAdmin ? t.status.adminActive : t.status.adminMissing}
          </span>
        </div>
        <div className="flex items-center justify-between pt-1 text-slate-500 dark:text-slate-500 font-mono tabular-nums">
          <span>ProxyTunnel</span>
          <span>v{APP_VERSION}</span>
        </div>
      </div>
    </aside>
  );
};
