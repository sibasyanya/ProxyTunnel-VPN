// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, CustomMenuItem, Manager, RunEvent, SystemTray, SystemTrayEvent, SystemTrayMenu,
    SystemTrayMenuItem, WindowEvent,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const OFFICIAL_GITHUB_REPO: &str = "sibasyanya/ProxyTunnel-VPN";
const LOCAL_BRIDGE_ADDR: &str = "127.0.0.1:10800";
const CLASH_API_ADDR: &str = "127.0.0.1:19090";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfig {
    pub id: String,
    pub name: String,
    pub protocol: String, // "socks5" | "http"
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelSettings {
    pub mode: String, // "tun" | "system_proxy"
    pub dns_provider: String, // "cloudflare" | "google" | "quad9" | "custom"
    pub custom_dns: String,
    pub mtu: u16,
    pub ipv6_block: bool,
    pub quic_block: bool,
    pub kill_switch: bool,
    pub close_to_tray: bool,
    pub split_tunnel_mode: String, // "blacklist" | "whitelist"
    pub split_tunnel_apps: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStats {
    pub upload_speed: u64,
    pub download_speed: u64,
    pub total_uploaded: u64,
    pub total_downloaded: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsReport {
    pub singbox_present: bool,
    pub singbox_path: String,
    pub wintun_present: bool,
    pub wintun_path: String,
    pub is_admin: bool,
    pub active_mode: String,
    pub config_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LatencyResult {
    pub success: bool,
    pub latency_ms: Option<u64>,
    pub error: Option<String>,
    pub auth_verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessItem {
    pub pid: u32,
    pub name: String,
    pub exe_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReleaseInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_notes: String,
    pub download_url: String,
    pub asset_name: String,
    pub published_at: String,
}

pub struct AppState {
    pub is_running: Arc<AtomicBool>,
    pub active_mode: Mutex<String>,
    pub active_proxy: Mutex<Option<ProxyConfig>>,
    pub close_to_tray: Arc<AtomicBool>,
    pub singbox_child: Mutex<Option<Child>>,
    pub bridge_stop_tx: Mutex<Option<tokio::sync::watch::Sender<bool>>>,
    pub total_uploaded: Arc<AtomicU64>,
    pub total_downloaded: Arc<AtomicU64>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            is_running: Arc::new(AtomicBool::new(false)),
            active_mode: Mutex::new("none".to_string()),
            active_proxy: Mutex::new(None),
            close_to_tray: Arc::new(AtomicBool::new(true)),
            singbox_child: Mutex::new(None),
            bridge_stop_tx: Mutex::new(None),
            total_uploaded: Arc::new(AtomicU64::new(0)),
            total_downloaded: Arc::new(AtomicU64::new(0)),
        }
    }
}

fn strip_ansi_codes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for ch in chars.by_ref() {
                    if ch.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn emit_log(app: &AppHandle, level: &str, message: &str) {
    let clean = strip_ansi_codes(message);
    let inferred_level = if clean.contains("ERROR") || clean.contains("FATAL") {
        "error"
    } else if clean.contains("WARN") {
        "warn"
    } else {
        level
    };
    let _ = app.emit_all(
        "tunnel-log",
        json!({
            "level": inferred_level,
            "message": clean,
        }),
    );
}

fn get_appdata_dir() -> PathBuf {
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        let path = PathBuf::from(local_app_data).join("ProxyTunnel");
        let _ = fs::create_dir_all(&path);
        path
    } else {
        let path = env::temp_dir().join("ProxyTunnel");
        let _ = fs::create_dir_all(&path);
        path
    }
}

fn strip_unc_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path
    }
}

fn resolve_resource_file(app: &AppHandle, filename: &str) -> PathBuf {
    if let Some(res_dir) = app.path_resolver().resource_dir() {
        let clean_res_dir = strip_unc_prefix(res_dir);
        let candidate = clean_res_dir.join("resources").join(filename);
        if candidate.exists() {
            return candidate;
        }
        let direct = clean_res_dir.join(filename);
        if direct.exists() {
            return direct;
        }
    }
    PathBuf::from("resources").join(filename)
}

#[tauri::command]
fn check_admin_privileges() -> bool {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("net")
            .arg("session")
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        matches!(output, Ok(status) if status.success())
    }
    #[cfg(not(target_os = "windows"))]
    {
        true
    }
}

#[tauri::command]
fn set_close_to_tray(app: AppHandle, enabled: bool) {
    let state = app.state::<AppState>();
    state.close_to_tray.store(enabled, Ordering::SeqCst);
}

#[tauri::command]
fn restart_as_admin(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let exe_path = env::current_exe().map_err(|e| e.to_string())?;
        let exe_str = exe_path.to_string_lossy().to_string();

        stop_all_engines(&app);

        Command::new("powershell")
            .args([
                "-NoProfile",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &format!(
                    "Start-Process -FilePath '{}' -Verb RunAs",
                    exe_str.replace('\'', "''")
                ),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось запросить повышение прав UAC: {}", e))?;

        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Ok(())
    }
}

/// Generates sing-box v1.12+ compliant configuration without deprecated DNS `address` field.
pub fn build_singbox_config(proxy: &ProxyConfig, settings: &TunnelSettings) -> Value {
    let (dns_type, dns_server) = match settings.dns_provider.as_str() {
        "google" => ("https", "8.8.8.8"),
        "quad9" => ("https", "9.9.9.9"),
        "custom" => {
            let trimmed = settings.custom_dns.trim();
            if trimmed.is_empty() {
                ("https", "1.1.1.1")
            } else {
                ("udp", trimmed)
            }
        }
        _ => ("https", "1.1.1.1"),
    };

    let mut dns_obj = json!({
        "servers": [
            {
                "tag": "dns-remote",
                "type": dns_type,
                "server": dns_server,
                "detour": "proxy"
            },
            {
                "tag": "dns-direct",
                "type": "local"
            }
        ],
        "final": "dns-remote"
    });

    if settings.ipv6_block {
        dns_obj["strategy"] = json!("ipv4_only");
    }

    let mut proxy_outbound = json!({
        "tag": "proxy",
        "type": if proxy.protocol == "http" { "http" } else { "socks" },
        "server": proxy.host,
        "server_port": proxy.port
    });

    if proxy.protocol != "http" {
        proxy_outbound["version"] = json!("5");
    }

    if let Some(user) = &proxy.username {
        if !user.trim().is_empty() {
            proxy_outbound["username"] = json!(user.trim());
            proxy_outbound["password"] = json!(proxy.password.clone().unwrap_or_default());
        }
    }

    let mut rules: Vec<Value> = vec![
        json!({ "action": "sniff" }),
        json!({ "protocol": "dns", "action": "hijack-dns" }),
        json!({ "port": 53, "action": "hijack-dns" }),
        json!({ "ip_is_private": true, "outbound": "direct" }),
    ];

    // Prevent routing loop when antivirus network filters (like Dr.Web dwnetfilter.exe)
    // intercept sing-box's own connection to the proxy server IP/domain
    let clean_host = proxy.host.trim();
    if !clean_host.is_empty() {
        if clean_host.chars().all(|c| c.is_ascii_digit() || c == '.') {
            rules.push(json!({
                "ip_cidr": [format!("{}/32", clean_host)],
                "outbound": "direct"
            }));
        } else {
            rules.push(json!({
                "domain": [clean_host],
                "outbound": "direct"
            }));
        }
    }

    rules.push(json!({
        "process_name": [
            "proxytunnel.exe",
            "ProxyTunnel.exe",
            "sing-box.exe"
        ],
        "outbound": "direct"
    }));

    if settings.ipv6_block {
        rules.push(json!({
            "ip_cidr": ["::/0"],
            "action": "reject"
        }));
    }

    let force_quic_block = settings.quic_block || proxy.protocol == "http";
    if force_quic_block {
        rules.push(json!({
            "protocol": "quic",
            "action": "reject"
        }));
        rules.push(json!({
            "network": "udp",
            "port": 443,
            "action": "reject"
        }));
    }

    if proxy.protocol == "http" {
        rules.push(json!({
            "network": "udp",
            "action": "reject"
        }));
    }

    let clean_apps: Vec<String> = settings
        .split_tunnel_apps
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| {
            let lower = s.to_lowercase();
            !s.is_empty()
                && lower != "dwnetfilter.exe"
                && lower != "dwservice.exe"
                && lower != "spidergate.exe"
        })
        .collect();

    let final_outbound = if settings.split_tunnel_mode == "whitelist" {
        if !clean_apps.is_empty() {
            rules.push(json!({
                "process_name": clean_apps,
                "outbound": "proxy"
            }));
        }
        "direct"
    } else {
        if !clean_apps.is_empty() {
            rules.push(json!({
                "process_name": clean_apps,
                "outbound": "direct"
            }));
        }
        "proxy"
    };

    let mut tun_inbound = json!({
        "type": "tun",
        "tag": "tun-in",
        "interface_name": "ProxyTunnel",
        "address": ["172.19.0.1/30"],
        "mtu": settings.mtu,
        "auto_route": true,
        "strict_route": settings.kill_switch,
        "stack": "mixed"
    });

    if clean_host.chars().all(|c| c.is_ascii_digit() || c == '.') && !clean_host.is_empty() {
        tun_inbound["route_exclude_address"] = json!([format!("{}/32", clean_host)]);
    }

    json!({
        "log": {
            "level": "info",
            "timestamp": true,
            "disabled": false
        },
        "experimental": {
            "clash_api": {
                "external_controller": CLASH_API_ADDR
            }
        },
        "dns": dns_obj,
        "inbounds": [
            tun_inbound
        ],
        "outbounds": [
            proxy_outbound,
            {
                "tag": "direct",
                "type": "direct"
            }
        ],
        "route": {
            "auto_detect_interface": true,
            "default_domain_resolver": "dns-direct",
            "rules": rules,
            "final": final_outbound
        }
    })
}

#[cfg(target_os = "windows")]
fn configure_windows_system_proxy(enable: bool, server: &str) -> Result<(), String> {
    let reg_key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings";

    if enable {
        let commands: Vec<Vec<&str>> = vec![
            vec!["add", reg_key, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "1", "/f"],
            vec!["add", reg_key, "/v", "ProxyServer", "/t", "REG_SZ", "/d", server, "/f"],
            vec![
                "add",
                reg_key,
                "/v",
                "ProxyOverride",
                "/t",
                "REG_SZ",
                "/d",
                "localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.20.*;172.21.*;172.22.*;172.23.*;172.24.*;172.25.*;172.26.*;172.27.*;172.28.*;172.29.*;172.30.*;172.31.*;192.168.*;<local>",
                "/f",
            ],
            vec!["add", reg_key, "/v", "AutoDetect", "/t", "REG_DWORD", "/d", "0", "/f"],
        ];

        for args in commands {
            Command::new("reg")
                .args(&args)
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("Ошибка записи реестра reg.exe: {}", e))?;
        }

        let _ = Command::new("netsh")
            .args([
                "winhttp",
                "set",
                "proxy",
                server,
                "bypass-list=\"localhost;127.*;<local>\"",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    } else {
        let _ = Command::new("reg")
            .args(["add", reg_key, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "0", "/f"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();

        let _ = Command::new("netsh")
            .args(["winhttp", "reset", "proxy"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn configure_windows_system_proxy(_enable: bool, _server: &str) -> Result<(), String> {
    Ok(())
}

async fn connect_upstream(
    proxy: &ProxyConfig,
    target_host: &str,
    target_port: u16,
) -> Result<TcpStream, String> {
    let proxy_addr = format!("{}:{}", proxy.host, proxy.port);
    let mut stream = tokio::time::timeout(Duration::from_secs(8), TcpStream::connect(&proxy_addr))
        .await
        .map_err(|_| format!("Таймаут подключения к прокси {}", proxy_addr))?
        .map_err(|e| format!("Ошибка TCP-соединения с {}: {}", proxy_addr, e))?;

    if proxy.protocol == "http" {
        let mut req = format!(
            "CONNECT {}:{} HTTP/1.1\r\nHost: {}:{}\r\nProxy-Connection: Keep-Alive\r\n",
            target_host, target_port, target_host, target_port
        );
        if let Some(user) = &proxy.username {
            if !user.is_empty() {
                let pass = proxy.password.clone().unwrap_or_default();
                let encoded = BASE64.encode(format!("{}:{}", user, pass));
                req.push_str(&format!("Proxy-Authorization: Basic {}\r\n", encoded));
            }
        }
        req.push_str("\r\n");

        stream
            .write_all(req.as_bytes())
            .await
            .map_err(|e| e.to_string())?;

        let mut buf = [0u8; 1024];
        let n = stream.read(&mut buf).await.map_err(|e| e.to_string())?;
        let resp = String::from_utf8_lossy(&buf[..n]);
        if !resp.starts_with("HTTP/1.1 200") && !resp.starts_with("HTTP/1.0 200") {
            let first_line = resp.lines().next().unwrap_or("Unknown HTTP response");
            return Err(format!("HTTP-прокси отклонил запрос: {}", first_line));
        }
        Ok(stream)
    } else {
        let has_auth = proxy
            .username
            .as_ref()
            .map(|u| !u.is_empty())
            .unwrap_or(false);
        if has_auth {
            stream
                .write_all(&[0x05, 0x02, 0x00, 0x02])
                .await
                .map_err(|e| e.to_string())?;
        } else {
            stream
                .write_all(&[0x05, 0x01, 0x00])
                .await
                .map_err(|e| e.to_string())?;
        }

        let mut greeting_resp = [0u8; 2];
        stream
            .read_exact(&mut greeting_resp)
            .await
            .map_err(|e| format!("Ошибка рукопожатия SOCKS5: {}", e))?;

        if greeting_resp[0] != 0x05 {
            return Err("Сервер не поддерживает протокол SOCKS5".to_string());
        }

        if greeting_resp[1] == 0x02 {
            let user = proxy.username.clone().unwrap_or_default();
            let pass = proxy.password.clone().unwrap_or_default();
            let mut auth_pkt = Vec::with_capacity(3 + user.len() + pass.len());
            auth_pkt.push(0x01);
            auth_pkt.push(user.len() as u8);
            auth_pkt.extend_from_slice(user.as_bytes());
            auth_pkt.push(pass.len() as u8);
            auth_pkt.extend_from_slice(pass.as_bytes());

            stream
                .write_all(&auth_pkt)
                .await
                .map_err(|e| e.to_string())?;

            let mut auth_resp = [0u8; 2];
            stream
                .read_exact(&mut auth_resp)
                .await
                .map_err(|e| e.to_string())?;
            if auth_resp[1] != 0x00 {
                return Err("Неверный логин или пароль SOCKS5".to_string());
            }
        } else if greeting_resp[1] == 0xFF {
            return Err("SOCKS5-сервер отклонил методы авторизации".to_string());
        }

        let host_bytes = target_host.as_bytes();
        let mut cmd = Vec::with_capacity(7 + host_bytes.len());
        cmd.extend_from_slice(&[0x05, 0x01, 0x00, 0x03, host_bytes.len() as u8]);
        cmd.extend_from_slice(host_bytes);
        cmd.push((target_port >> 8) as u8);
        cmd.push((target_port & 0xff) as u8);

        stream.write_all(&cmd).await.map_err(|e| e.to_string())?;

        let mut head = [0u8; 4];
        stream
            .read_exact(&mut head)
            .await
            .map_err(|e| e.to_string())?;
        if head[1] != 0x00 {
            return Err(format!("Ошибка SOCKS5 CONNECT (код 0x{:02x})", head[1]));
        }

        match head[3] {
            0x01 => {
                let mut skip = [0u8; 6];
                stream
                    .read_exact(&mut skip)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            0x03 => {
                let mut len = [0u8; 1];
                stream
                    .read_exact(&mut len)
                    .await
                    .map_err(|e| e.to_string())?;
                let mut skip = vec![0u8; (len[0] as usize) + 2];
                stream
                    .read_exact(&mut skip)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            0x04 => {
                let mut skip = [0u8; 18];
                stream
                    .read_exact(&mut skip)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            _ => {}
        }

        Ok(stream)
    }
}

async fn pump_bidirectional(
    mut client: TcpStream,
    mut upstream: TcpStream,
    up_counter: Arc<AtomicU64>,
    down_counter: Arc<AtomicU64>,
) {
    let (mut cr, mut cw) = client.split();
    let (mut ur, mut uw) = upstream.split();

    let client_to_up = async {
        let mut buf = [0u8; 16384];
        loop {
            match cr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    up_counter.fetch_add(n as u64, Ordering::Relaxed);
                    if uw.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                }
            }
        }
    };

    let up_to_client = async {
        let mut buf = [0u8; 16384];
        loop {
            match ur.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    down_counter.fetch_add(n as u64, Ordering::Relaxed);
                    if cw.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                }
            }
        }
    };

    tokio::select! {
        _ = client_to_up => {},
        _ = up_to_client => {},
    }
}

async fn handle_local_bridge_client(
    mut client: TcpStream,
    proxy: ProxyConfig,
    up_counter: Arc<AtomicU64>,
    down_counter: Arc<AtomicU64>,
) {
    let mut peek_buf = [0u8; 1];
    if client.peek(&mut peek_buf).await.is_err() {
        return;
    }

    if peek_buf[0] == 0x05 {
        let mut header = [0u8; 2];
        if client.read_exact(&mut header).await.is_err() {
            return;
        }
        let nmethods = header[1] as usize;
        let mut methods = vec![0u8; nmethods];
        if client.read_exact(&mut methods).await.is_err() {
            return;
        }
        if client.write_all(&[0x05, 0x00]).await.is_err() {
            return;
        }

        let mut req_head = [0u8; 4];
        if client.read_exact(&mut req_head).await.is_err() || req_head[1] != 0x01 {
            return;
        }

        let target_host = match req_head[3] {
            0x01 => {
                let mut ip = [0u8; 4];
                if client.read_exact(&mut ip).await.is_err() {
                    return;
                }
                format!("{}.{}.{}.{}", ip[0], ip[1], ip[2], ip[3])
            }
            0x03 => {
                let mut len = [0u8; 1];
                if client.read_exact(&mut len).await.is_err() {
                    return;
                }
                let mut domain = vec![0u8; len[0] as usize];
                if client.read_exact(&mut domain).await.is_err() {
                    return;
                }
                String::from_utf8_lossy(&domain).to_string()
            }
            _ => return,
        };

        let mut port_bytes = [0u8; 2];
        if client.read_exact(&mut port_bytes).await.is_err() {
            return;
        }
        let target_port = ((port_bytes[0] as u16) << 8) | (port_bytes[1] as u16);

        match connect_upstream(&proxy, &target_host, target_port).await {
            Ok(upstream) => {
                let _ = client
                    .write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                    .await;
                pump_bidirectional(client, upstream, up_counter, down_counter).await;
            }
            Err(_) => {
                let _ = client
                    .write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                    .await;
            }
        }
    } else {
        let mut buf = vec![0u8; 8192];
        let n = match client.read(&mut buf).await {
            Ok(n) if n > 0 => n,
            _ => return,
        };
        let req_str = String::from_utf8_lossy(&buf[..n]);
        let first_line = match req_str.lines().next() {
            Some(l) => l,
            None => return,
        };
        let parts: Vec<&str> = first_line.split_whitespace().collect();
        if parts.len() < 2 {
            return;
        }

        let method = parts[0];
        let target = parts[1];

        if method.eq_ignore_ascii_case("CONNECT") {
            let mut host_port = target.split(':');
            let host = host_port.next().unwrap_or("");
            let port: u16 = host_port.next().and_then(|p| p.parse().ok()).unwrap_or(443);

            if let Ok(upstream) = connect_upstream(&proxy, host, port).await {
                let _ = client
                    .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                    .await;
                pump_bidirectional(client, upstream, up_counter, down_counter).await;
            }
        } else {
            let without_scheme = target.strip_prefix("http://").unwrap_or(target);
            let host_and_port = without_scheme.split('/').next().unwrap_or("");
            let mut hp = host_and_port.split(':');
            let host = hp.next().unwrap_or("");
            let port: u16 = hp.next().and_then(|p| p.parse().ok()).unwrap_or(80);

            if let Ok(mut upstream) = connect_upstream(&proxy, host, port).await {
                up_counter.fetch_add(n as u64, Ordering::Relaxed);
                if upstream.write_all(&buf[..n]).await.is_ok() {
                    pump_bidirectional(client, upstream, up_counter, down_counter).await;
                }
            }
        }
    }
}

pub fn stop_all_engines(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.is_running.store(false, Ordering::SeqCst);

    if let Ok(mut tx_guard) = state.bridge_stop_tx.lock() {
        if let Some(tx) = tx_guard.take() {
            let _ = tx.send(true);
        }
    };

    if let Ok(mut child_guard) = state.singbox_child.lock() {
        if let Some(mut child) = child_guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    };

    let _ = configure_windows_system_proxy(false, LOCAL_BRIDGE_ADDR);

    if let Ok(mut mode_guard) = state.active_mode.lock() {
        *mode_guard = "none".to_string();
    };
    if let Ok(mut proxy_guard) = state.active_proxy.lock() {
        *proxy_guard = None;
    };
}

#[tauri::command]
async fn start_tunnel(
    app: AppHandle,
    proxy: ProxyConfig,
    settings: TunnelSettings,
) -> Result<String, String> {
    stop_all_engines(&app);

    let (is_running_flag, total_up, total_down) = {
        let state = app.state::<AppState>();
        state
            .close_to_tray
            .store(settings.close_to_tray, Ordering::SeqCst);
        state.total_uploaded.store(0, Ordering::SeqCst);
        state.total_downloaded.store(0, Ordering::SeqCst);
        (
            state.is_running.clone(),
            state.total_uploaded.clone(),
            state.total_downloaded.clone(),
        )
    };

    if settings.mode == "tun" {
        if !check_admin_privileges() {
            return Err("ADMIN_REQUIRED:Для запуска TUN-адаптера требуются права администратора Windows.".to_string());
        }

        let singbox_bin = resolve_resource_file(&app, "sing-box.exe");
        let wintun_dll = resolve_resource_file(&app, "wintun.dll");

        if !singbox_bin.exists() {
            return Err(format!(
                "Не найден исполняемый файл ядра: {}",
                singbox_bin.display()
            ));
        }
        if !wintun_dll.exists() {
            return Err(format!(
                "Не найден драйвер Wintun: {}",
                wintun_dll.display()
            ));
        }

        let app_dir = get_appdata_dir();
        let config_path = app_dir.join("singbox-config.json");
        let config_json = build_singbox_config(&proxy, &settings);
        let pretty_json =
            serde_json::to_string_pretty(&config_json).map_err(|e| e.to_string())?;
        fs::write(&config_path, pretty_json)
            .map_err(|e| format!("Не удалось записать singbox-config.json: {}", e))?;

        emit_log(
            &app,
            "info",
            &format!(
                "Сгенерирован конфиг sing-box v1.12+: {}",
                config_path.display()
            ),
        );

        let mut cmd = Command::new(&singbox_bin);
        cmd.args(["run", "-c", &config_path.to_string_lossy()])
            .env("NO_COLOR", "1")
            .current_dir(singbox_bin.parent().unwrap_or(&app_dir))
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Ошибка запуска sing-box.exe: {}", e))?;

        let startup_errors = Arc::new(Mutex::new(Vec::<String>::new()));

        if let Some(stdout) = child.stdout.take() {
            let app_clone = app.clone();
            let err_buf = startup_errors.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut buf) = err_buf.lock() {
                        if buf.len() < 20 {
                            buf.push(line.clone());
                        }
                    }
                    emit_log(&app_clone, "info", &line);
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let app_clone = app.clone();
            let err_buf = startup_errors.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut buf) = err_buf.lock() {
                        if buf.len() < 20 {
                            buf.push(line.clone());
                        }
                    }
                    emit_log(&app_clone, "info", &line);
                }
            });
        }

        // Wait briefly and verify sing-box.exe did not exit immediately with a config/Wintun error
        tokio::time::sleep(Duration::from_millis(800)).await;
        if let Ok(Some(exit_status)) = child.try_wait() {
            let details = startup_errors
                .lock()
                .map(|b| b.join(" | "))
                .unwrap_or_default();
            return Err(format!(
                "sing-box.exe завершился сразу после запуска (код {}): {}",
                exit_status,
                if details.is_empty() {
                    "проверьте журнал событий"
                } else {
                    &details
                }
            ));
        }

        {
            let state = app.state::<AppState>();
            if let Ok(mut guard) = state.singbox_child.lock() {
                *guard = Some(child);
            };
            if let Ok(mut mode_guard) = state.active_mode.lock() {
                *mode_guard = "tun".to_string();
            };
            if let Ok(mut proxy_guard) = state.active_proxy.lock() {
                *proxy_guard = Some(proxy.clone());
            };
            state.is_running.store(true, Ordering::SeqCst);
        }

        let app_for_stats = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(700)).await;
            let client = reqwest::Client::new();
            let url = format!("http://{}/traffic", CLASH_API_ADDR);

            while is_running_flag.load(Ordering::SeqCst) {
                if let Ok(resp) = client.get(&url).send().await {
                    let mut stream = resp.bytes_stream();
                    while is_running_flag.load(Ordering::SeqCst) {
                        match stream.next().await {
                            Some(Ok(chunk)) => {
                                if let Ok(v) = serde_json::from_slice::<Value>(&chunk) {
                                    let up = v["up"].as_u64().unwrap_or(0);
                                    let down = v["down"].as_u64().unwrap_or(0);
                                    let sum_up = total_up.fetch_add(up, Ordering::SeqCst) + up;
                                    let sum_down =
                                        total_down.fetch_add(down, Ordering::SeqCst) + down;

                                    let _ = app_for_stats.emit_all(
                                        "tunnel-stats",
                                        TunnelStats {
                                            upload_speed: up,
                                            download_speed: down,
                                            total_uploaded: sum_up,
                                            total_downloaded: sum_down,
                                        },
                                    );
                                }
                            }
                            _ => break,
                        }
                    }
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        });

        Ok("TUN-туннель запущен (интерфейс ProxyTunnel)".to_string())
    } else {
        let listener = TcpListener::bind(LOCAL_BRIDGE_ADDR)
            .await
            .map_err(|e| format!("Не удалось занять порт {}: {}", LOCAL_BRIDGE_ADDR, e))?;

        configure_windows_system_proxy(true, LOCAL_BRIDGE_ADDR)?;

        let (stop_tx, mut stop_rx) = tokio::sync::watch::channel(false);
        {
            let state = app.state::<AppState>();
            if let Ok(mut tx_guard) = state.bridge_stop_tx.lock() {
                *tx_guard = Some(stop_tx);
            };
            if let Ok(mut mode_guard) = state.active_mode.lock() {
                *mode_guard = "system_proxy".to_string();
            };
            if let Ok(mut proxy_guard) = state.active_proxy.lock() {
                *proxy_guard = Some(proxy.clone());
            };
            state.is_running.store(true, Ordering::SeqCst);
        }

        let up_counter = total_up.clone();
        let down_counter = total_down.clone();
        let proxy_clone = proxy.clone();

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = stop_rx.changed() => {
                        if *stop_rx.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        if let Ok((socket, _)) = accept_res {
                            let p = proxy_clone.clone();
                            let up = up_counter.clone();
                            let down = down_counter.clone();
                            tokio::spawn(async move {
                                handle_local_bridge_client(socket, p, up, down).await;
                            });
                        }
                    }
                }
            }
        });

        let app_for_stats = app.clone();
        tokio::spawn(async move {
            let mut prev_up = 0u64;
            let mut prev_down = 0u64;

            while is_running_flag.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let cur_up = total_up.load(Ordering::Relaxed);
                let cur_down = total_down.load(Ordering::Relaxed);

                let up_speed = cur_up.saturating_sub(prev_up);
                let down_speed = cur_down.saturating_sub(prev_down);

                prev_up = cur_up;
                prev_down = cur_down;

                let _ = app_for_stats.emit_all(
                    "tunnel-stats",
                    TunnelStats {
                        upload_speed: up_speed,
                        download_speed: down_speed,
                        total_uploaded: cur_up,
                        total_downloaded: cur_down,
                    },
                );
            }
        });

        emit_log(
            &app,
            "info",
            &format!(
                "Локальный мост запущен на {}, системный прокси Windows активирован",
                LOCAL_BRIDGE_ADDR
            ),
        );

        Ok(format!(
            "Системный прокси включён ({})",
            LOCAL_BRIDGE_ADDR
        ))
    }
}

#[tauri::command]
async fn stop_tunnel(app: AppHandle) -> Result<String, String> {
    stop_all_engines(&app);
    emit_log(
        &app,
        "info",
        "Туннель остановлен, сетевые параметры Windows восстановлены",
    );
    Ok("Отключено".to_string())
}

#[tauri::command]
async fn test_proxy_latency(proxy: ProxyConfig) -> Result<LatencyResult, String> {
    let start = Instant::now();
    let addr_str = format!("{}:{}", proxy.host.trim(), proxy.port);

    let connect_fut = TcpStream::connect(&addr_str);
    let mut stream = match tokio::time::timeout(Duration::from_secs(5), connect_fut).await {
        Ok(Ok(s)) => s,
        Ok(Err(e)) => {
            return Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some(format!("Отказ соединения: {}", e)),
                auth_verified: false,
            })
        }
        Err(_) => {
            return Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some("Таймаут подключения (5000 мс)".to_string()),
                auth_verified: false,
            })
        }
    };

    if proxy.protocol == "http" {
        let mut req = String::from(
            "CONNECT 1.1.1.1:443 HTTP/1.1\r\nHost: 1.1.1.1:443\r\nConnection: close\r\n",
        );
        let has_auth = proxy
            .username
            .as_ref()
            .map(|u| !u.trim().is_empty())
            .unwrap_or(false);
        if let Some(user) = &proxy.username {
            if !user.trim().is_empty() {
                let pass = proxy.password.clone().unwrap_or_default();
                let b64 = BASE64.encode(format!("{}:{}", user.trim(), pass));
                req.push_str(&format!("Proxy-Authorization: Basic {}\r\n", b64));
            }
        }
        req.push_str("\r\n");

        if let Err(e) = stream.write_all(req.as_bytes()).await {
            return Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some(format!("Ошибка отправки HTTP CONNECT: {}", e)),
                auth_verified: false,
            });
        }

        let mut buf = [0u8; 512];
        match tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await {
            Ok(Ok(n)) if n > 0 => {
                let resp = String::from_utf8_lossy(&buf[..n]);
                if resp.contains(" 200 ") {
                    Ok(LatencyResult {
                        success: true,
                        latency_ms: Some(start.elapsed().as_millis() as u64),
                        error: None,
                        auth_verified: has_auth,
                    })
                } else if resp.contains(" 407 ") {
                    Ok(LatencyResult {
                        success: false,
                        latency_ms: None,
                        error: Some(
                            "Ошибка 407: Требуется авторизация или неверный пароль".to_string(),
                        ),
                        auth_verified: false,
                    })
                } else {
                    let status_line = resp.lines().next().unwrap_or("Неизвестный ответ");
                    Ok(LatencyResult {
                        success: false,
                        latency_ms: None,
                        error: Some(format!("Ответ HTTP-прокси: {}", status_line)),
                        auth_verified: false,
                    })
                }
            }
            _ => Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some("Пустой ответ или таймаут чтения от HTTP-прокси".to_string()),
                auth_verified: false,
            }),
        }
    } else {
        let has_auth = proxy
            .username
            .as_ref()
            .map(|u| !u.trim().is_empty())
            .unwrap_or(false);

        let greeting: &[u8] = if has_auth {
            &[0x05, 0x02, 0x00, 0x02]
        } else {
            &[0x05, 0x01, 0x00]
        };

        if let Err(e) = stream.write_all(greeting).await {
            return Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some(format!("Ошибка записи SOCKS5: {}", e)),
                auth_verified: false,
            });
        }

        let mut resp = [0u8; 2];
        if tokio::time::timeout(Duration::from_secs(5), stream.read_exact(&mut resp))
            .await
            .is_err()
        {
            return Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some("Таймаут ответа SOCKS5".to_string()),
                auth_verified: false,
            });
        }

        if resp[0] != 0x05 {
            return Ok(LatencyResult {
                success: false,
                latency_ms: None,
                error: Some("Сервер не является SOCKS5-узлом".to_string()),
                auth_verified: false,
            });
        }

        if resp[1] == 0x02 {
            let user = proxy.username.unwrap_or_default();
            let pass = proxy.password.unwrap_or_default();
            if user.trim().is_empty() {
                return Ok(LatencyResult {
                    success: false,
                    latency_ms: None,
                    error: Some("Сервер требует логин и пароль SOCKS5".to_string()),
                    auth_verified: false,
                });
            }
            let mut auth_buf = Vec::new();
            auth_buf.push(0x01);
            auth_buf.push(user.len() as u8);
            auth_buf.extend_from_slice(user.as_bytes());
            auth_buf.push(pass.len() as u8);
            auth_buf.extend_from_slice(pass.as_bytes());

            let _ = stream.write_all(&auth_buf).await;
            let mut auth_resp = [0u8; 2];
            let auth_read =
                tokio::time::timeout(Duration::from_secs(5), stream.read_exact(&mut auth_resp))
                    .await;
            if !matches!(auth_read, Ok(Ok(_))) || auth_resp[1] != 0x00 {
                return Ok(LatencyResult {
                    success: false,
                    latency_ms: None,
                    error: Some("Неверный логин или пароль SOCKS5".to_string()),
                    auth_verified: false,
                });
            }

            return Ok(LatencyResult {
                success: true,
                latency_ms: Some(start.elapsed().as_millis() as u64),
                error: None,
                auth_verified: true,
            });
        } else if resp[1] == 0x00 {
            return Ok(LatencyResult {
                success: true,
                latency_ms: Some(start.elapsed().as_millis() as u64),
                error: None,
                auth_verified: false,
            });
        }

        Ok(LatencyResult {
            success: false,
            latency_ms: None,
            error: Some("SOCKS5 отклонил предложенные методы авторизации".to_string()),
            auth_verified: false,
        })
    }
}

async fn fetch_ip_over_proxy(proxy: &ProxyConfig) -> Result<Value, String> {
    let mut stream = connect_upstream(proxy, "ipwho.is", 80).await?;
    let req = format!(
        "GET / HTTP/1.1\r\nHost: ipwho.is\r\nUser-Agent: ProxyTunnel/{}\r\nAccept: application/json\r\nConnection: close\r\n\r\n",
        APP_VERSION
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| e.to_string())?;

    let mut raw = Vec::new();
    tokio::time::timeout(Duration::from_secs(5), stream.read_to_end(&mut raw))
        .await
        .map_err(|_| "timeout reading ipwho.is".to_string())?
        .map_err(|e| e.to_string())?;

    let text = String::from_utf8_lossy(&raw);
    if let Some(idx) = text.find('{') {
        if let Some(end_idx) = text.rfind('}') {
            if end_idx >= idx {
                if let Ok(json_val) = serde_json::from_str::<Value>(&text[idx..=end_idx]) {
                    if json_val["success"].as_bool().unwrap_or(false) {
                        return Ok(json!({
                            "ip": json_val["ip"].as_str().unwrap_or("Неизвестно"),
                            "country": json_val["country"].as_str().unwrap_or(""),
                            "city": json_val["city"].as_str().unwrap_or(""),
                            "isp": json_val["connection"]["isp"].as_str().unwrap_or("")
                        }));
                    }
                }
            }
        }
    }
    Err("Failed to parse proxy IP response".to_string())
}

#[tauri::command]
async fn fetch_external_ip(app: AppHandle) -> Result<Value, String> {
    let active_proxy_opt = {
        let state = app.state::<AppState>();
        let is_active = state.is_running.load(Ordering::SeqCst);
        if is_active {
            state.active_proxy.lock().ok().and_then(|g| g.clone())
        } else {
            None
        }
    };

    if let Some(proxy) = active_proxy_opt {
        if let Ok(val) = fetch_ip_over_proxy(&proxy).await {
            return Ok(val);
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| e.to_string())?;

    if let Ok(resp) = client.get("http://ipwho.is/").send().await {
        if let Ok(json_val) = resp.json::<Value>().await {
            if json_val["success"].as_bool().unwrap_or(false) {
                return Ok(json!({
                    "ip": json_val["ip"].as_str().unwrap_or("Неизвестно"),
                    "country": json_val["country"].as_str().unwrap_or(""),
                    "city": json_val["city"].as_str().unwrap_or(""),
                    "isp": json_val["connection"]["isp"].as_str().unwrap_or("")
                }));
            }
        }
    }

    let fallback = client
        .get("https://api.ipify.org?format=json")
        .send()
        .await
        .map_err(|e| format!("Не удалось определить внешний IP: {}", e))?
        .json::<Value>()
        .await
        .map_err(|e| e.to_string())?;

    Ok(json!({
        "ip": fallback["ip"].as_str().unwrap_or("Неизвестно"),
        "country": "",
        "city": "",
        "isp": ""
    }))
}

#[tauri::command]
fn list_running_processes() -> Vec<ProcessItem> {
    let mut sys = sysinfo::System::new_all();
    sys.refresh_processes();

    let mut seen = std::collections::HashSet::new();
    let mut list = Vec::new();

    for (pid, proc_info) in sys.processes() {
        let name = proc_info.name().to_string();
        if name.to_lowercase().ends_with(".exe") && seen.insert(name.to_lowercase()) {
            let exe_path = proc_info
                .exe()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default();
            list.push(ProcessItem {
                pid: pid.as_u32(),
                name,
                exe_path,
            });
        }
    }

    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

#[tauri::command]
fn run_system_diagnostics(app: AppHandle) -> DiagnosticsReport {
    let singbox_path = resolve_resource_file(&app, "sing-box.exe");
    let wintun_path = resolve_resource_file(&app, "wintun.dll");
    let config_path = get_appdata_dir().join("singbox-config.json");
    let active_mode = {
        let state = app.state::<AppState>();
        let res = state
            .active_mode
            .lock()
            .map(|m| m.clone())
            .unwrap_or_else(|_| "none".to_string());
        res
    };

    DiagnosticsReport {
        singbox_present: singbox_path.exists(),
        singbox_path: singbox_path.to_string_lossy().to_string(),
        wintun_present: wintun_path.exists(),
        wintun_path: wintun_path.to_string_lossy().to_string(),
        is_admin: check_admin_privileges(),
        active_mode,
        config_path: config_path.to_string_lossy().to_string(),
    }
}

fn normalize_github_repo(input: &str) -> String {
    let trimmed = input.trim().trim_end_matches('/');
    let without_proto = trimmed
        .strip_prefix("https://github.com/")
        .or_else(|| trimmed.strip_prefix("http://github.com/"))
        .or_else(|| trimmed.strip_prefix("github.com/"))
        .unwrap_or(trimmed);
    let cleaned = without_proto
        .trim_end_matches(".git")
        .trim_matches('/');
    let parts: Vec<&str> = cleaned.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() >= 2 {
        format!("{}/{}", parts[0], parts[1])
    } else {
        OFFICIAL_GITHUB_REPO.to_string()
    }
}

fn parse_semver(version: &str) -> (u64, u64, u64) {
    let clean = version
        .trim()
        .trim_start_matches('v')
        .split('-')
        .next()
        .unwrap_or("0.0.0");
    let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    let patch = parts.next().unwrap_or(0);
    (major, minor, patch)
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

#[tauri::command]
fn save_text_file(path: String, content: String) -> Result<String, String> {
    let clean_path = path.trim();
    if clean_path.is_empty() {
        return Err("Не указан путь для сохранения файла".to_string());
    }
    fs::write(clean_path, content)
        .map_err(|e| format!("Не удалось сохранить файл: {}", e))?;
    Ok(clean_path.to_string())
}

#[tauri::command]
async fn check_github_updates(repo: Option<String>) -> Result<GithubReleaseInfo, String> {
    let normalized_repo = match repo {
        Some(r) if !r.trim().is_empty() => normalize_github_repo(&r),
        _ => OFFICIAL_GITHUB_REPO.to_string(),
    };

    let client = reqwest::Client::builder()
        .user_agent(format!("ProxyTunnel-Windows-Client/{}", APP_VERSION))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;

    let latest_url = format!(
        "https://api.github.com/repos/{}/releases/latest",
        normalized_repo
    );

    let resp = client
        .get(&latest_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Не удалось связаться с GitHub: {}", e))?;

    let release_json: Value = if resp.status().is_success() {
        resp.json().await.map_err(|e| e.to_string())?
    } else if resp.status().as_u16() == 404 {
        let list_url = format!(
            "https://api.github.com/repos/{}/releases?per_page=1",
            normalized_repo
        );
        let list_resp = client
            .get(&list_url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .map_err(|e| format!("Не удалось связаться с GitHub: {}", e))?;

        if list_resp.status().is_success() {
            let arr: Value = list_resp.json().await.map_err(|e| e.to_string())?;
            if let Some(first) = arr.as_array().and_then(|a| a.first()) {
                first.clone()
            } else {
                return Err(format!(
                    "В репозитории {} пока нет опубликованных релизов",
                    normalized_repo
                ));
            }
        } else {
            return Err(format!(
                "Репозиторий {} недоступен (статус 404): сделайте репозиторий публичным в настройках GitHub и опубликуйте релиз",
                normalized_repo
            ));
        }
    } else if resp.status().as_u16() == 403 {
        return Err(
            "Превышен лимит запросов GitHub API (403). Повторите попытку через несколько минут."
                .to_string(),
        );
    } else {
        return Err(format!("GitHub API вернул статус {}", resp.status()));
    };

    let tag_name = release_json["tag_name"]
        .as_str()
        .unwrap_or(APP_VERSION)
        .trim_start_matches('v')
        .to_string();

    let mut download_url = String::new();
    let mut asset_name = String::new();

    if let Some(assets) = release_json["assets"].as_array() {
        // Prefer NSIS .exe setup installer, fall back to .msi
        for asset in assets {
            let name = asset["name"].as_str().unwrap_or("");
            if name.ends_with(".exe") {
                asset_name = name.to_string();
                download_url = asset["browser_download_url"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                break;
            }
        }
        if download_url.is_empty() {
            for asset in assets {
                let name = asset["name"].as_str().unwrap_or("");
                if name.ends_with(".msi") {
                    asset_name = name.to_string();
                    download_url = asset["browser_download_url"]
                        .as_str()
                        .unwrap_or("")
                        .to_string();
                    break;
                }
            }
        }
    }

    let has_update = is_newer_version(&tag_name, APP_VERSION);

    Ok(GithubReleaseInfo {
        current_version: APP_VERSION.to_string(),
        latest_version: tag_name,
        has_update,
        release_notes: release_json["body"].as_str().unwrap_or("").to_string(),
        download_url,
        asset_name,
        published_at: release_json["published_at"]
            .as_str()
            .unwrap_or("")
            .to_string(),
    })
}

#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<String, String> {
    if download_url.is_empty() {
        return Err("Ссылка на скачивание установщика пуста".to_string());
    }

    let client = reqwest::Client::builder()
        .user_agent(format!("ProxyTunnel-Windows-Client/{}", APP_VERSION))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Ошибка загрузки обновления: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Не удалось скачать установщик (статус {})",
            resp.status()
        ));
    }

    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    let target_path = env::temp_dir().join(&asset_name);
    fs::write(&target_path, &bytes)
        .map_err(|e| format!("Не удалось сохранить установщик: {}", e))?;

    stop_all_engines(&app);

    #[cfg(target_os = "windows")]
    {
        if asset_name.ends_with(".msi") {
            Command::new("msiexec")
                .args(["/i", &target_path.to_string_lossy()])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Ошибка запуска MSI: {}", e))?;
        } else {
            Command::new(&target_path)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Ошибка запуска установщика: {}", e))?;
        }
    }

    app.exit(0);
    Ok(target_path.to_string_lossy().to_string())
}

fn build_system_tray() -> SystemTray {
    let show = CustomMenuItem::new("show".to_string(), "Открыть ProxyTunnel");
    let disconnect = CustomMenuItem::new("disconnect".to_string(), "Отключить туннель");
    let quit = CustomMenuItem::new("quit".to_string(), "Выход");

    let tray_menu = SystemTrayMenu::new()
        .add_item(show)
        .add_item(disconnect)
        .add_native_item(SystemTrayMenuItem::Separator)
        .add_item(quit);

    SystemTray::new().with_menu(tray_menu)
}

fn main() {
    let app = tauri::Builder::default()
        .manage(AppState::default())
        .system_tray(build_system_tray())
        .on_system_tray_event(|app, event| match event {
            SystemTrayEvent::LeftClick { .. } => {
                if let Some(window) = app.get_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            SystemTrayEvent::MenuItemClick { id, .. } => match id.as_str() {
                "show" => {
                    if let Some(window) = app.get_window("main") {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
                "disconnect" => {
                    stop_all_engines(app);
                    let _ = app.emit_all("tunnel-stopped-from-tray", ());
                }
                "quit" => {
                    stop_all_engines(app);
                    app.exit(0);
                }
                _ => {}
            },
            _ => {}
        })
        .on_window_event(|event| {
            if let WindowEvent::CloseRequested { api, .. } = event.event() {
                let app = event.window().app_handle();
                let should_hide = {
                    let state = app.state::<AppState>();
                    state.close_to_tray.load(Ordering::SeqCst)
                };
                if should_hide {
                    let _ = event.window().hide();
                    api.prevent_close();
                } else {
                    stop_all_engines(&app);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            check_admin_privileges,
            set_close_to_tray,
            restart_as_admin,
            start_tunnel,
            stop_tunnel,
            test_proxy_latency,
            fetch_external_ip,
            list_running_processes,
            run_system_diagnostics,
            save_text_file,
            check_github_updates,
            download_and_install_update
        ])
        .build(tauri::generate_context!())
        .expect("error while building ProxyTunnel tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            stop_all_engines(app_handle);
        }
    });
}
