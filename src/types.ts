export type TunnelMode = 'tun' | 'system_proxy';
export type ProxyProtocol = 'socks5' | 'http';
export type DnsProvider = 'cloudflare' | 'google' | 'quad9' | 'custom';
export type SplitTunnelMode = 'blacklist' | 'whitelist';
export type Language = 'ru' | 'en';
export type ThemeMode = 'dark' | 'light';
export type NavTab = 'dashboard' | 'proxies' | 'split_tunnel' | 'diagnostics' | 'settings';

export const APP_VERSION = '1.3.0';
export const OFFICIAL_GITHUB_REPO = 'sibasyanya/ProxyTunnel-VPN';

export interface ProxyConfig {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
  lastLatencyMs?: number | null;
  lastCheckStatus?: 'idle' | 'checking' | 'online' | 'error';
  lastError?: string | null;
  authVerified?: boolean;
}

export interface TunnelSettings {
  mode: TunnelMode;
  dnsProvider: DnsProvider;
  customDns: string;
  mtu: number;
  ipv6Block: boolean;
  quicBlock: boolean;
  killSwitch: boolean;
  closeToTray: boolean;
  splitTunnelMode: SplitTunnelMode;
  splitTunnelApps: string[];
  githubRepo: string;
}

export interface TunnelStats {
  uploadSpeed: number;
  downloadSpeed: number;
  totalUploaded: number;
  totalDownloaded: number;
}

export interface TrafficPoint {
  timestamp: string;
  uploadSpeed: number;
  downloadSpeed: number;
}

export interface LogEntry {
  id: string;
  time: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface ExternalIpInfo {
  ip: string;
  country: string;
  city: string;
  isp: string;
}

export interface ProcessItem {
  pid: number;
  name: string;
  exePath: string;
}

export interface DiagnosticsReport {
  singboxPresent: boolean;
  singboxPath: string;
  wintunPresent: boolean;
  wintunPath: string;
  isAdmin: boolean;
  activeMode: string;
  configPath: string;
}

export interface LatencyResult {
  success: boolean;
  latencyMs: number | null;
  error: string | null;
  authVerified: boolean;
}

export interface GithubReleaseInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseNotes: string;
  downloadUrl: string;
  assetName: string;
  publishedAt: string;
}
