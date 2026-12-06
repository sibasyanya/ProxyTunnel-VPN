import { ProxyConfig, TunnelSettings } from '../types';

export interface SingBoxConfig {
  log: {
    level: string;
    timestamp: boolean;
  };
  experimental: {
    clash_api: {
      external_controller: string;
    };
  };
  dns: {
    servers: Array<Record<string, unknown>>;
    final: string;
    strategy?: string;
  };
  inbounds: Array<Record<string, unknown>>;
  outbounds: Array<Record<string, unknown>>;
  route: {
    auto_detect_interface: boolean;
    default_domain_resolver: string;
    rules: Array<Record<string, unknown>>;
    final: string;
  };
}

/**
 * Generates sing-box v1.12+ compliant configuration JSON (matching Rust build_singbox_config).
 * Never uses the deprecated DNS `address` field; strictly uses `type` + `server`.
 */
export function buildSingboxConfigJson(
  proxy: ProxyConfig,
  settings: TunnelSettings
): SingBoxConfig {
  let dnsType = 'https';
  let dnsServer = '1.1.1.1';

  if (settings.dnsProvider === 'google') {
    dnsType = 'https';
    dnsServer = '8.8.8.8';
  } else if (settings.dnsProvider === 'quad9') {
    dnsType = 'https';
    dnsServer = '9.9.9.9';
  } else if (settings.dnsProvider === 'custom') {
    const trimmed = settings.customDns.trim();
    if (trimmed.length > 0) {
      dnsType = 'udp';
      dnsServer = trimmed;
    }
  }

  const dns: SingBoxConfig['dns'] = {
    servers: [
      {
        tag: 'dns-remote',
        type: dnsType,
        server: dnsServer,
        detour: 'proxy',
      },
      {
        tag: 'dns-direct',
        type: 'local',
      },
    ],
    final: 'dns-remote',
  };

  if (settings.ipv6Block) {
    dns.strategy = 'ipv4_only';
  }

  const proxyOutbound: Record<string, unknown> = {
    tag: 'proxy',
    type: proxy.protocol === 'http' ? 'http' : 'socks',
    server: proxy.host.trim(),
    server_port: Number(proxy.port),
  };

  if (proxy.protocol === 'socks5') {
    proxyOutbound.version = '5';
  }

  if (proxy.username && proxy.username.trim().length > 0) {
    proxyOutbound.username = proxy.username.trim();
    proxyOutbound.password = proxy.password || '';
  }

  const rules: Array<Record<string, unknown>> = [
    { action: 'sniff' },
    { protocol: 'dns', action: 'hijack-dns' },
    { port: 53, action: 'hijack-dns' },
    { ip_is_private: true, outbound: 'direct' },
  ];

  const cleanHost = proxy.host.trim();
  const isIpv4Host = /^[0-9.]+$/.test(cleanHost);
  if (cleanHost.length > 0) {
    if (isIpv4Host) {
      rules.push({
        ip_cidr: [`${cleanHost}/32`],
        outbound: 'direct',
      });
    } else {
      rules.push({
        domain: [cleanHost],
        outbound: 'direct',
      });
    }
  }

  rules.push({
    process_name: ['proxytunnel.exe', 'ProxyTunnel.exe', 'sing-box.exe'],
    outbound: 'direct',
  });

  if (settings.ipv6Block) {
    rules.push({
      ip_cidr: ['::/0'],
      action: 'reject',
    });
  }

  const forceQuicBlock = settings.quicBlock || proxy.protocol === 'http';
  if (forceQuicBlock) {
    rules.push({
      protocol: 'quic',
      action: 'reject',
    });
    rules.push({
      network: 'udp',
      port: 443,
      action: 'reject',
    });
  }

  if (proxy.protocol === 'http') {
    rules.push({
      network: 'udp',
      action: 'reject',
    });
  }

  const cleanApps = settings.splitTunnelApps
    .map((app) => app.trim())
    .filter(
      (app) =>
        app.length > 0 &&
        !['dwnetfilter.exe', 'dwservice.exe', 'spidergate.exe'].includes(
          app.toLowerCase()
        )
    );

  let finalOutbound = 'proxy';
  if (settings.splitTunnelMode === 'whitelist') {
    if (cleanApps.length > 0) {
      rules.push({
        process_name: cleanApps,
        outbound: 'proxy',
      });
    }
    finalOutbound = 'direct';
  } else {
    if (cleanApps.length > 0) {
      rules.push({
        process_name: cleanApps,
        outbound: 'direct',
      });
    }
    finalOutbound = 'proxy';
  }

  const tunInbound: Record<string, unknown> = {
    type: 'tun',
    tag: 'tun-in',
    interface_name: 'ProxyTunnel',
    address: ['172.19.0.1/30'],
    mtu: Number(settings.mtu) || 1400,
    auto_route: true,
    strict_route: settings.killSwitch,
    stack: 'mixed',
  };

  if (isIpv4Host && cleanHost.length > 0) {
    tunInbound.route_exclude_address = [`${cleanHost}/32`];
  }

  return {
    log: {
      level: 'info',
      timestamp: true,
    },
    experimental: {
      clash_api: {
        external_controller: '127.0.0.1:19090',
      },
    },
    dns,
    inbounds: [tunInbound],
    outbounds: [
      proxyOutbound,
      {
        tag: 'direct',
        type: 'direct',
      },
    ],
    route: {
      auto_detect_interface: true,
      default_domain_resolver: 'dns-direct',
      rules,
      final: finalOutbound,
    },
  };
}

export function formatBytes(bytes: number, lang: 'ru' | 'en' = 'ru'): string {
  const safe = Math.max(0, Number(bytes) || 0);
  const units = lang === 'ru' ? ['Б', 'КБ', 'МБ', 'ГБ'] : ['B', 'KB', 'MB', 'GB'];
  if (safe < 1024) {
    return `${Math.round(safe)} ${units[0]}`;
  }
  let idx = 0;
  let val = safe;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 1 ? 1 : 2)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number, lang: 'ru' | 'en' = 'ru'): string {
  const suffix = lang === 'ru' ? '/с' : '/s';
  return `${formatBytes(bytesPerSec, lang)}${suffix}`;
}

export function validateProxyForm(input: {
  name: string;
  host: string;
  port: string | number;
}): { valid: boolean; errorRu?: string; errorEn?: string } {
  if (!input.name || input.name.trim().length === 0) {
    return {
      valid: false,
      errorRu: 'Укажите название сервера',
      errorEn: 'Enter server name',
    };
  }
  const host = input.host ? input.host.trim() : '';
  if (!host || /\s/.test(host)) {
    return {
      valid: false,
      errorRu: 'Укажите корректный IP-адрес или домен',
      errorEn: 'Enter a valid IP address or hostname',
    };
  }
  const portNum = Number(input.port);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return {
      valid: false,
      errorRu: 'Порт должен быть числом от 1 до 65535',
      errorEn: 'Port must be an integer between 1 and 65535',
    };
  }
  return { valid: true };
}

export function formatLogsForExport(
  logs: Array<{ time: string; level: string; message: string }>,
  meta: {
    appVersion: string;
    mode: string;
    dns: string;
    proxyLabel: string;
    exportedAt?: string;
  }
): string {
  const exportedAt = meta.exportedAt || new Date().toISOString();
  const header = [
    `ProxyTunnel v${meta.appVersion} Event Log`,
    `Exported: ${exportedAt}`,
    `Mode: ${meta.mode}`,
    `DNS: ${meta.dns}`,
    `Server: ${meta.proxyLabel}`,
    '------------------------------------------------------------',
  ];

  const lines =
    logs.length === 0
      ? ['(Журнал пуст)']
      : logs.map(
          (entry) =>
            `[${entry.time}] [${entry.level.toUpperCase()}] ${entry.message}`
        );

  return [...header, ...lines].join('\n') + '\n';
}

export function compareSemver(latest: string, current: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0);

  const a = parse(latest);
  const b = parse(current);
  for (let i = 0; i < 3; i++) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

export function normalizeGithubRepo(
  input: string,
  fallback = 'sibasyanya/ProxyTunnel-VPN'
): string {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return fallback;
}
