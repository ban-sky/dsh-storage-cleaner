# Changelog

## v0.2.0-rc.1 — 2026-12-26

### 新增

- 支持 Windows、macOS 和 Linux：按平台与工具约定解析缓存目录。
- 支持常用环境变量覆盖：`DSH_HOME`、`XDG_*`、`PNPM_HOME`、`npm_config_cache`、`UV_CACHE_DIR`、`PUB_CACHE`、`NUGET_PACKAGES`、`NUGET_HTTP_CACHE_PATH`、`ZIG_GLOBAL_CACHE_DIR`、npm devdir、`PLAYWRIGHT_BROWSERS_PATH`。
- Playwright 路径设为 `0` 时跳过该类别。
- 新增跨平台路径解析测试和自包含 Host 安全测试，`npm test` 可直接运行。
- 增加 MIT LICENSE、CHANGELOG 和 GitHub 仓库信息。

### 修复与调整

- node-gyp 默认缓存路径由 `~/.cache/node` 修正为各平台 env-paths 默认路径（如 `~/.cache/node-gyp`、`~/Library/Caches/node-gyp`、`%LOCALAPPDATA%\node-gyp\Cache`）。
- NuGet HTTP 类别收窄为清理 `v3-cache`，不再清理整个 NuGet 目录。
- `clear` 接口收到非法 JSON 时返回 400，而不是 500。
- 文档补充三平台默认路径和覆盖规则。

### 安装

从 Releases 下载 `dsh-storage-cleaner-0.2.0-rc.1.tgz` 并解压，然后执行：

```bash
dsh plugin --profile <profile> add /path/to/dsh-storage-cleaner
```
