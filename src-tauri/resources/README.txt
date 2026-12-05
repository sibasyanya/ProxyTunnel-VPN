ProxyTunnel Resources Directory
===============================

In production builds (and GitHub Actions release workflow), this directory contains:
1. sing-box.exe (v1.12.12 windows-amd64) — Layer 3 TUN core engine
2. wintun.dll (v0.14.1 amd64) — Wintun virtual network adapter driver for Windows 10/11

This README.txt file ensures the resources/* glob in tauri.conf.json succeeds during local development builds even before binary assets are downloaded.
