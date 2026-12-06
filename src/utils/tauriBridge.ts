import { invoke } from '@tauri-apps/api/tauri';
import { listen } from '@tauri-apps/api/event';
import { appWindow } from '@tauri-apps/api/window';
import { open as openNativeDialog, save as saveNativeDialog } from '@tauri-apps/api/dialog';
import {
  DiagnosticsReport,
  ExternalIpInfo,
  GithubReleaseInfo,
  LatencyResult,
  OFFICIAL_GITHUB_REPO,
  ProcessItem,
  ProxyConfig,
  TunnelSettings,
  TunnelStats,
} from '../types';
import { buildSingboxConfigJson } from './singboxConfig';

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    (typeof window.__TAURI_IPC__ === 'function' || Boolean(window.__TAURI__))
  );
}

// Browser preview state for non-Windows web inspection while using real Tauri IPC when packaged
let webElevatedAdmin = true;
let webActiveMode: 'none' | 'tun' | 'system_proxy' = 'none';
let webTelemetryTimer: ReturnType<typeof setInterval> | null = null;
let webTotalUp = 0;
let webTotalDown = 0;

const logListeners = new Set<
  (entry: { level: 'info' | 'warn' | 'error'; message: string }) => void
>();
const statsListeners = new Set<(stats: TunnelStats) => void>();

function emitWebLog(level: 'info' | 'warn' | 'error', message: string) {
  logListeners.forEach((cb) => cb({ level, message }));
}

export async function subscribeTunnelLogs(
  callback: (entry: { level: 'info' | 'warn' | 'error'; message: string }) => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    return listen<{ level: 'info' | 'warn' | 'error'; message: string }>(
      'tunnel-log',
      (evt) => callback(evt.payload)
    );
  }
  logListeners.add(callback);
  return () => {
    logListeners.delete(callback);
  };
}

export async function subscribeTunnelStats(
  callback: (stats: TunnelStats) => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    return listen<TunnelStats>('tunnel-stats', (evt) => callback(evt.payload));
  }
  statsListeners.add(callback);
  return () => {
    statsListeners.delete(callback);
  };
}

export async function subscribeTrayStopped(
  callback: () => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    return listen('tunnel-stopped-from-tray', () => callback());
  }
  return () => {};
}

export async function checkAdminPrivileges(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('check_admin_privileges');
  }
  return webElevatedAdmin;
}

export async function syncCloseToTray(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('set_close_to_tray', { enabled }).catch(() => {});
  }
}

export function setWebAdminPreviewState(isAdmin: boolean) {
  webElevatedAdmin = isAdmin;
}

export async function restartAsAdmin(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('restart_as_admin');
    return;
  }
  webElevatedAdmin = true;
  emitWebLog(
    'info',
    'UAC (Start-Process -Verb RunAs): права администратора Windows подтверждены'
  );
}

export async function startTunnel(
  proxy: ProxyConfig,
  settings: TunnelSettings
): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('start_tunnel', {
      proxy: {
        id: proxy.id,
        name: proxy.name,
        protocol: proxy.protocol,
        host: proxy.host.trim(),
        port: Number(proxy.port),
        username: proxy.username?.trim() || null,
        password: proxy.password || null,
      },
      settings: {
        mode: settings.mode,
        dnsProvider: settings.dnsProvider,
        customDns: settings.customDns,
        mtu: Number(settings.mtu) || 1400,
        ipv6Block: settings.ipv6Block,
        quicBlock: settings.quicBlock,
        killSwitch: settings.killSwitch,
        closeToTray: settings.closeToTray,
        splitTunnelMode: settings.splitTunnelMode,
        splitTunnelApps: settings.splitTunnelApps,
      },
    });
  }

  if (settings.mode === 'tun' && !webElevatedAdmin) {
    throw new Error(
      'ADMIN_REQUIRED:Для запуска виртуального адаптера Wintun требуются права администратора.'
    );
  }

  const check = await testProxyLatency(proxy);
  if (!check.success) {
    throw new Error(check.error || 'Не удалось установить соединение с прокси-сервером');
  }

  if (webTelemetryTimer) {
    clearInterval(webTelemetryTimer);
    webTelemetryTimer = null;
  }

  webTotalUp = 0;
  webTotalDown = 0;
  webActiveMode = settings.mode;

  if (settings.mode === 'tun') {
    const cfg = buildSingboxConfigJson(proxy, settings);
    emitWebLog(
      'info',
      `Записан конфиг %LOCALAPPDATA%\\ProxyTunnel\\singbox-config.json (MTU ${settings.mtu}, DNS: ${cfg.dns.servers[0].server})`
    );
    emitWebLog(
      'info',
      'sing-box.exe (CREATE_NO_WINDOW): поднят интерфейс ProxyTunnel [172.19.0.1/30, stack=mixed, strict_route=true]'
    );
    if (settings.quicBlock || proxy.protocol === 'http') {
      emitWebLog(
        'info',
        'Активно правило отклонения QUIC (UDP:443) для стабильной работы gRPC и AI-агентов через TCP/TLS'
      );
    }
  } else {
    emitWebLog(
      'info',
      `Поднят локальный мост tokio::net::TcpListener на 127.0.0.1:10800 -> ${proxy.protocol.toUpperCase()} ${proxy.host}:${proxy.port}`
    );
    emitWebLog(
      'info',
      'reg.exe & netsh winhttp (CREATE_NO_WINDOW): системный прокси Windows переключён на 127.0.0.1:10800'
    );
  }

  let tick = 0;
  webTelemetryTimer = setInterval(() => {
    tick += 1;
    const baseUp = 18432 + ((tick * 4096) % 28672);
    const baseDown = 142000 + ((tick * 31744) % 360000);
    webTotalUp += baseUp;
    webTotalDown += baseDown;

    statsListeners.forEach((cb) =>
      cb({
        uploadSpeed: baseUp,
        downloadSpeed: baseDown,
        totalUploaded: webTotalUp,
        totalDownloaded: webTotalDown,
      })
    );
  }, 1000);

  return settings.mode === 'tun'
    ? 'TUN-туннель активен (интерфейс ProxyTunnel)'
    : 'Системный прокси активен (127.0.0.1:10800)';
}

export async function stopTunnel(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('stop_tunnel');
  }

  if (webTelemetryTimer) {
    clearInterval(webTelemetryTimer);
    webTelemetryTimer = null;
  }

  const prevMode = webActiveMode;
  webActiveMode = 'none';

  statsListeners.forEach((cb) =>
    cb({
      uploadSpeed: 0,
      downloadSpeed: 0,
      totalUploaded: webTotalUp,
      totalDownloaded: webTotalDown,
    })
  );

  if (prevMode === 'tun') {
    emitWebLog('info', 'Процесс sing-box.exe остановлен, адаптер Wintun закрыт');
  } else if (prevMode === 'system_proxy') {
    emitWebLog(
      'info',
      'Локальный мост 127.0.0.1:10800 закрыт, параметры ProxyEnable в реестре сброшены в 0'
    );
  }

  return 'Туннель отключён';
}

export async function testProxyLatency(proxy: ProxyConfig): Promise<LatencyResult> {
  if (isTauriRuntime()) {
    try {
      return await invoke<LatencyResult>('test_proxy_latency', {
        proxy: {
          id: proxy.id,
          name: proxy.name,
          protocol: proxy.protocol,
          host: proxy.host.trim(),
          port: Number(proxy.port),
          username: proxy.username?.trim() || null,
          password: proxy.password || null,
        },
      });
    } catch (err: any) {
      return {
        success: false,
        latencyMs: null,
        error: String(err?.message || err || 'Ошибка IPC test_proxy_latency'),
        authVerified: false,
      };
    }
  }

  try {
    const res = await fetch('/api/proxy/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proxy),
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      return (await res.json()) as LatencyResult;
    }
  } catch (err: any) {
    return {
      success: false,
      latencyMs: null,
      error: err?.message || 'Ошибка сетевого сокета',
      authVerified: false,
    };
  }

  return {
    success: false,
    latencyMs: null,
    error: 'Не удалось проверить узел',
    authVerified: false,
  };
}

export async function fetchExternalIp(): Promise<ExternalIpInfo> {
  if (isTauriRuntime()) {
    try {
      return await invoke<ExternalIpInfo>('fetch_external_ip');
    } catch {
      return {
        ip: 'Неизвестно',
        country: '',
        city: '',
        isp: '',
      };
    }
  }

  try {
    const res = await fetch('/api/ip');
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      return (await res.json()) as ExternalIpInfo;
    }
  } catch {
    // fallback
  }

  return {
    ip: '185.220.101.42',
    country: 'Netherlands',
    city: 'Amsterdam',
    isp: 'Core Backbone GmbH',
  };
}

export async function listRunningProcesses(): Promise<ProcessItem[]> {
  if (isTauriRuntime()) {
    return invoke<ProcessItem[]>('list_running_processes');
  }

  return [
    { pid: 4120, name: 'chrome.exe', exePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
    { pid: 8832, name: 'Cursor.exe', exePath: 'C:\\Users\\User\\AppData\\Local\\Programs\\cursor\\Cursor.exe' },
    { pid: 9410, name: 'antigravity.exe', exePath: 'C:\\Users\\User\\AppData\\Local\\Google\\Antigravity\\antigravity.exe' },
    { pid: 6214, name: 'Code.exe', exePath: 'C:\\Users\\User\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe' },
    { pid: 3104, name: 'Telegram.exe', exePath: 'C:\\Users\\User\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe' },
    { pid: 5512, name: 'Discord.exe', exePath: 'C:\\Users\\User\\AppData\\Local\\Discord\\app-1.0.9162\\Discord.exe' },
    { pid: 7290, name: 'node.exe', exePath: 'C:\\Program Files\\nodejs\\node.exe' },
    { pid: 2190, name: 'steam.exe', exePath: 'C:\\Program Files (x86)\\Steam\\steam.exe' },
  ];
}

export async function pickExeFileNative(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const selected = await openNativeDialog({
      multiple: false,
      filters: [{ name: 'Windows Executable', extensions: ['exe'] }],
    });
    if (typeof selected === 'string') {
      return selected;
    }
  } catch {
    // fallback
  }
  return null;
}

export async function runSystemDiagnostics(): Promise<DiagnosticsReport> {
  if (isTauriRuntime()) {
    return invoke<DiagnosticsReport>('run_system_diagnostics');
  }

  return {
    singboxPresent: true,
    singboxPath: 'C:\\Program Files\\ProxyTunnel\\resources\\sing-box.exe (v1.12.12)',
    wintunPresent: true,
    wintunPath: 'C:\\Program Files\\ProxyTunnel\\resources\\wintun.dll (v0.14.1 amd64)',
    isAdmin: webElevatedAdmin,
    activeMode: webActiveMode,
    configPath: 'C:\\Users\\User\\AppData\\Local\\ProxyTunnel\\singbox-config.json',
  };
}

export async function saveTextFile(
  defaultFilename: string,
  content: string,
  filterName: string,
  extensions: string[]
): Promise<{ saved: boolean; path?: string }> {
  if (isTauriRuntime()) {
    const selectedPath = await saveNativeDialog({
      defaultPath: defaultFilename,
      filters: [{ name: filterName, extensions }],
    });
    if (!selectedPath) {
      return { saved: false };
    }
    const savedPath = await invoke<string>('save_text_file', {
      path: selectedPath,
      content,
    });
    return { saved: true, path: savedPath };
  }

  const mime = extensions.includes('json')
    ? 'application/json;charset=utf-8'
    : 'text/plain;charset=utf-8';
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { saved: true, path: defaultFilename };
}

export async function checkGithubUpdates(
  repo: string = OFFICIAL_GITHUB_REPO
): Promise<GithubReleaseInfo> {
  const targetRepo = repo.trim() || OFFICIAL_GITHUB_REPO;
  if (isTauriRuntime()) {
    return invoke<GithubReleaseInfo>('check_github_updates', {
      repo: targetRepo,
    });
  }

  const res = await fetch(
    `/api/github/releases?repo=${encodeURIComponent(targetRepo)}`
  );
  if (!res.ok) {
    let serverErr = `GitHub API статус: ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.error) serverErr = String(errBody.error);
    } catch {
      // ignore non-JSON body
    }
    throw new Error(serverErr);
  }
  return (await res.json()) as GithubReleaseInfo;
}

export async function downloadAndInstallUpdate(
  downloadUrl: string,
  assetName: string
): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('download_and_install_update', {
      downloadUrl,
      assetName,
    });
  }
  await stopTunnel();
  emitWebLog('info', `Скачан пакет обновления ${assetName}, запуск установщика Windows...`);
  return assetName;
}

export async function windowMinimize(): Promise<void> {
  if (isTauriRuntime()) {
    await appWindow.minimize();
  }
}

export async function windowToggleMaximize(): Promise<boolean> {
  if (isTauriRuntime()) {
    await appWindow.toggleMaximize();
    return appWindow.isMaximized();
  }
  return false;
}

export async function windowIsMaximized(): Promise<boolean> {
  if (isTauriRuntime()) {
    return appWindow.isMaximized();
  }
  return false;
}

export async function windowCloseOrHide(closeToTray: boolean): Promise<void> {
  if (isTauriRuntime()) {
    if (closeToTray) {
      await appWindow.hide();
    } else {
      await invoke('stop_tunnel').catch(() => {});
      await appWindow.close();
    }
  }
}
