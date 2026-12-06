import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  Activity,
} from 'lucide-react';
import {
  DiagnosticsReport,
  Language,
  LatencyResult,
  ProxyConfig,
} from '../types';
import { getTranslation } from '../i18n';
import { runSystemDiagnostics, testProxyLatency } from '../utils/tauriBridge';
import { Tooltip } from './Tooltip';

interface DiagnosticsViewProps {
  language: Language;
  activeProxy: ProxyConfig | null;
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({
  language,
  activeProxy,
}) => {
  const t = getTranslation(language);

  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [socketTestResult, setSocketTestResult] = useState<LatencyResult | null>(null);
  const [isTestingSocket, setIsTestingSocket] = useState(false);

  const handleRunDiagnostics = async () => {
    setIsChecking(true);
    try {
      const res = await runSystemDiagnostics();
      setReport(res);
    } finally {
      setIsChecking(false);
    }
  };

  const handleTestActiveSocket = async () => {
    if (!activeProxy) return;
    setIsTestingSocket(true);
    try {
      const res = await testProxyLatency(activeProxy);
      setSocketTestResult(res);
    } finally {
      setIsTestingSocket(false);
    }
  };

  useEffect(() => {
    handleRunDiagnostics();
  }, []);

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {t.diagnostics.title}
        </h1>

        <div className="flex items-center gap-3">
          {activeProxy && (
            <Tooltip text={t.tooltips.testActiveSocket} position="bottom" align="right">
              <button
                type="button"
                onClick={handleTestActiveSocket}
                disabled={isTestingSocket}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{t.diagnostics.testActiveSocket}</span>
              </button>
            </Tooltip>
          )}

          <Tooltip text={t.tooltips.runDiagnostics} position="bottom" align="right">
            <button
              type="button"
              onClick={handleRunDiagnostics}
              disabled={isChecking}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors duration-150 ease-out inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{t.diagnostics.runCheck}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {/* System Components Check Table */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.diagnostics.singboxCore}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {report?.singboxPath || 'resources/sing-box.exe'}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium">
            {report?.singboxPresent ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400">
                  {t.diagnostics.present}
                </span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                <span className="text-red-700 dark:text-red-400">
                  {t.diagnostics.missing}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.diagnostics.wintunDriver}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {report?.wintunPath || 'resources/wintun.dll'}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium">
            {report?.wintunPresent ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400">
                  {t.diagnostics.present}
                </span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                <span className="text-red-700 dark:text-red-400">
                  {t.diagnostics.missing}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.diagnostics.adminPrivileges}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              net session (CREATE_NO_WINDOW)
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium">
            {report?.isAdmin ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400">OK</span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span className="text-amber-700 dark:text-amber-400">
                  {t.status.adminMissing}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.diagnostics.configLocation}
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {report?.configPath || '%LOCALAPPDATA%\\ProxyTunnel\\singbox-config.json'}
            </div>
          </div>
          <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
            sing-box v1.12+
          </span>
        </div>
      </section>

      {/* Active Socket Handshake Result */}
      {socketTestResult && activeProxy && (
        <section className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 text-sm">
          <div className="font-mono">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activeProxy.name}
            </span>{' '}
            <span className="text-slate-500">
              ({activeProxy.protocol.toUpperCase()} {activeProxy.host}:{activeProxy.port})
            </span>
          </div>

          <div className="font-mono text-xs tabular-nums">
            {socketTestResult.success ? (
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                OK · {socketTestResult.latencyMs} {language === 'ru' ? 'мс' : 'ms'}
              </span>
            ) : (
              <span className="text-red-600 dark:text-red-400 font-medium">
                {socketTestResult.error}
              </span>
            )}
          </div>
        </section>
      )}

      {/* Technical Architecture Guide */}
      <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t.diagnostics.guideTitle}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-1.5">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.diagnostics.guideTunTitle}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.diagnostics.guideTunText}
            </p>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.diagnostics.guideSysTitle}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.diagnostics.guideSysText}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
