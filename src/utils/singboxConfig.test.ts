import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSingboxConfigJson,
  formatBytes,
  formatSpeed,
  validateProxyForm,
} from './singboxConfig';
import { ProxyConfig, TunnelSettings } from '../types';

const sampleProxySocks: ProxyConfig = {
  id: 'p1',
  name: 'NL Amsterdam Core',
  protocol: 'socks5',
  host: '185.220.101.42',
  port: 1080,
  username: 'tunnel_user',
  password: 'secret_password',
};

const sampleSettings: TunnelSettings = {
  mode: 'tun',
  dnsProvider: 'cloudflare',
  customDns: '',
  mtu: 1400,
  ipv6Block: true,
  quicBlock: true,
  killSwitch: true,
  closeToTray: true,
  splitTunnelMode: 'blacklist',
  splitTunnelApps: ['discord.exe', 'steam.exe'],
  githubRepo: 'proxytunnel/proxytunnel-windows',
};

test('sing-box v1.12+ DNS uses type + server without deprecated address field', () => {
  const cfg = buildSingboxConfigJson(sampleProxySocks, sampleSettings);

  assert.equal(cfg.dns.servers.length, 2);
  const remoteDns = cfg.dns.servers[0];
  assert.equal(remoteDns.tag, 'dns-remote');
  assert.equal(remoteDns.type, 'https');
  assert.equal(remoteDns.server, '1.1.1.1');
  assert.equal(remoteDns.detour, 'proxy');
  assert.equal('address' in remoteDns, false);

  const directDns = cfg.dns.servers[1];
  assert.equal(directDns.tag, 'dns-direct');
  assert.equal(directDns.type, 'local');
  assert.equal(cfg.route.default_domain_resolver, 'dns-direct');
});

test('sing-box v1.12+ IPv6 block adds ipv4_only strategy and ::/0 reject rule', () => {
  const cfg = buildSingboxConfigJson(sampleProxySocks, sampleSettings);
  assert.equal(cfg.dns.strategy, 'ipv4_only');

  const ipv6Rule = cfg.route.rules.find(
    (r) => Array.isArray(r.ip_cidr) && r.ip_cidr.includes('::/0')
  );
  assert.ok(ipv6Rule);
  assert.equal(ipv6Rule.action, 'reject');
});

test('HTTP proxy forces QUIC reject and non-DNS UDP reject', () => {
  const httpProxy: ProxyConfig = {
    ...sampleProxySocks,
    protocol: 'http',
    port: 8080,
  };
  const settingsWithQuicOff: TunnelSettings = {
    ...sampleSettings,
    quicBlock: false,
  };

  const cfg = buildSingboxConfigJson(httpProxy, settingsWithQuicOff);
  const quicRule = cfg.route.rules.find((r) => r.protocol === 'quic');
  assert.ok(quicRule);
  assert.equal(quicRule.action, 'reject');

  const udpRejectRule = cfg.route.rules.find(
    (r) => r.network === 'udp' && r.port === undefined && r.action === 'reject'
  );
  assert.ok(udpRejectRule);
});

test('Split tunneling blacklist vs whitelist generates correct process_name rules', () => {
  const blacklistCfg = buildSingboxConfigJson(sampleProxySocks, sampleSettings);
  assert.equal(blacklistCfg.route.final, 'proxy');
  const blRule = blacklistCfg.route.rules.find(
    (r) =>
      Array.isArray(r.process_name) &&
      r.process_name.includes('discord.exe')
  );
  assert.ok(blRule);
  assert.equal(blRule.outbound, 'direct');

  const whitelistSettings: TunnelSettings = {
    ...sampleSettings,
    splitTunnelMode: 'whitelist',
    splitTunnelApps: ['antigravity.exe', 'cursor.exe'],
  };
  const whitelistCfg = buildSingboxConfigJson(sampleProxySocks, whitelistSettings);
  assert.equal(whitelistCfg.route.final, 'direct');
  const wlRule = whitelistCfg.route.rules.find(
    (r) =>
      Array.isArray(r.process_name) &&
      r.process_name.includes('antigravity.exe')
  );
  assert.ok(wlRule);
  assert.equal(wlRule.outbound, 'proxy');
});

test('formatBytes and formatSpeed format values with space before Russian units', () => {
  assert.equal(formatBytes(512, 'ru'), '512 Б');
  assert.equal(formatBytes(2048, 'ru'), '2.0 КБ');
  assert.equal(formatSpeed(1048576, 'ru'), '1.00 МБ/с');
  assert.equal(formatSpeed(1048576, 'en'), '1.00 MB/s');
});

test('validateProxyForm catches invalid hosts and ports', () => {
  assert.equal(validateProxyForm({ name: '', host: '127.0.0.1', port: 1080 }).valid, false);
  assert.equal(validateProxyForm({ name: 'Local', host: 'bad host', port: 1080 }).valid, false);
  assert.equal(validateProxyForm({ name: 'Local', host: '127.0.0.1', port: 70000 }).valid, false);
  assert.equal(validateProxyForm({ name: 'Local', host: '127.0.0.1', port: 1080 }).valid, true);
});
