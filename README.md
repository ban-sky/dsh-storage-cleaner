# dsh-storage-cleaner

在 DSH Web 的「设置 → 存储清理」中清理可重新生成的缓存、开发工具缓存和过期的临时文件，释放磁盘空间。支持 **Windows、macOS 和 Linux**。

## 功能

- 统计磁盘占用和 20 个清理类别的大小，按「DSH 缓存 / 开发工具缓存 / 临时文件与旧日志 / 谨慎清理」分组展示。
- 根据操作系统、XDG 目录和常见工具的环境变量解析各平台默认缓存位置。
- 安全类别默认勾选；`playwright`、`chrome-profile`、`dsh-trash` 标记为谨慎项，永不默认勾选。
- 清理前弹出确认框，列出将删除的类别、路径和预计释放空间；清理后自动重新统计。
- 使用固定白名单路径，拒绝符号链接和越界路径；临时文件与旧日志只删除 7 天前的内容。
- 支持中文和英文界面。不会触碰会话记录、附件、凭据、项目文件或 profile 的 `node_modules`。

## 清理范围

`$DSH_HOME` 未设置时默认为 `~/.dsh`。下表列出各平台常见默认路径；环境变量列给出优先覆盖项。

| 分组 | 类别 | 默认路径（Linux / macOS / Windows） | 覆盖项 |
| --- | --- | --- | --- |
| DSH 缓存 | 请求图片缓存 | `$DSH_HOME/cache` | `DSH_HOME` |
| DSH 缓存 | 会话投影缓存 | `$DSH_HOME/storages/session_projcache` | `DSH_HOME` |
| 开发工具缓存 | pnpm 全局包存储 | Linux `~/.local/share/pnpm/store`；macOS `~/Library/pnpm/store`；Windows `%LOCALAPPDATA%\pnpm\store` | `PNPM_HOME`、`XDG_DATA_HOME` |
| 开发工具缓存 | pnpm 元数据缓存 | Linux `~/.cache/pnpm`；macOS `~/Library/Caches/pnpm`；Windows `%LOCALAPPDATA%\pnpm-cache` | `XDG_CACHE_HOME` |
| 开发工具缓存 | npx 临时安装 | Linux/macOS `<npm-cache>/_npx`；Windows `%LOCALAPPDATA%\npm-cache\_npx` | `npm_config_cache` |
| 开发工具缓存 | npm 下载缓存 | Linux/macOS `<npm-cache>/_cacache`；Windows `%LOCALAPPDATA%\npm-cache\_cacache` | `npm_config_cache`、`NPM_CONFIG_CACHE` |
| 开发工具缓存 | uv 缓存 | Linux `~/.cache/uv`；macOS `~/Library/Caches/uv`；Windows `%LOCALAPPDATA%\uv\cache` | `UV_CACHE_DIR`、`XDG_CACHE_HOME` |
| 开发工具缓存 | Dart / Flutter 包缓存 | Linux/macOS `~/.pub-cache/hosted`；Windows `%LOCALAPPDATA%\Pub\Cache\hosted` | `PUB_CACHE` |
| 开发工具缓存 | NuGet 包缓存 | 所有平台 `~/.nuget/packages` | `NUGET_PACKAGES` |
| 开发工具缓存 | NuGet HTTP 缓存 | Linux/macOS `~/.local/share/NuGet/v3-cache`；Windows `%LOCALAPPDATA%\NuGet\v3-cache` | `NUGET_HTTP_CACHE_PATH` |
| 开发工具缓存 | Zig 缓存 | Linux `~/.cache/zig`；macOS `~/Library/Caches/zig`；Windows `%LOCALAPPDATA%\zig` | `ZIG_GLOBAL_CACHE_DIR`、`XDG_CACHE_HOME` |
| 开发工具缓存 | Node 编译缓存 | Linux `~/.cache/node-gyp`；macOS `~/Library/Caches/node-gyp`；Windows `%LOCALAPPDATA%\node-gyp\Cache` | npm devdir 配置、`XDG_CACHE_HOME` |
| 开发工具缓存 | Dart 分析服务缓存 | 所有平台 `~/.dartServer` | — |
| 开发工具缓存 | 无头 Chrome 缓存 | Linux `~/.cache/google-chrome-for-testing-headless`；macOS `~/Library/Caches/google-chrome-for-testing-headless`；Windows `%LOCALAPPDATA%\google-chrome-for-testing-headless` | `XDG_CACHE_HOME` |
| 临时文件与旧日志 | DSH 临时文件 | `$DSH_HOME/tmp`（仅 7 天前） | `DSH_HOME` |
| 临时文件与旧日志 | DSH 旧日志 | `$DSH_HOME/logs` 及 profile 的 `.plugin-manager/logs`（仅 7 天前） | `DSH_HOME` |
| 临时文件与旧日志 | billion-context 旧日志 | `$XDG_STATE_HOME/billion-context/bili.log.archive` 或 `~/.local/state/billion-context/bili.log.archive` | `XDG_STATE_HOME` |
| 谨慎清理 | Playwright 浏览器 | Linux `~/.cache/ms-playwright`；macOS `~/Library/Caches/ms-playwright`；Windows `%LOCALAPPDATA%\ms-playwright` | `PLAYWRIGHT_BROWSERS_PATH`、`XDG_CACHE_HOME` |
| 谨慎清理 | 无头 Chrome 配置 | Linux `~/.config/google-chrome-for-testing-headless`；macOS `~/Library/Application Support/google-chrome-for-testing-headless`；Windows `%APPDATA%\google-chrome-for-testing-headless` | `XDG_CONFIG_HOME` |
| 谨慎清理 | 已删除会话的备份 | `$DSH_HOME/dsh-delete-session-trash` | `DSH_HOME` |

补充说明：

- Windows 下 `%LOCALAPPDATA%` 默认为 `%USERPROFILE%\AppData\Local`，`%APPDATA%` 默认为 `%USERPROFILE%\AppData\Roaming`。
- 支持 `~/` 开头的环境变量路径；相对路径按当前进程工作目录解析。
- 若 `PLAYWRIGHT_BROWSERS_PATH` 设为 `0`，`playwright` 类别不会扫描或删除任何目录。
- `dsh-logs` 的 profile 旧日志按 `.plugin-manager/logs` 逐 profile 发现，不包含 profile 的 `node_modules`。

## 安全说明

- 删除是永久的，但缓存会在需要时重新生成。
- 任何目标都必须位于用户主目录或 `DSH_HOME` 之下；如果环境变量把路径指向别处，扫描或清理会拒绝该目标。被拒绝的目录不会删除。
- `pnpm-store` 若被项目以符号链接引用，清理后可能需要重新安装依赖；硬链接或重叠路径也可能让实际释放空间小于显示值。
- `playwright`、`chrome-profile`、`dsh-trash` 包含不能自动重建的数据，请确认后再清理。
- 扫描与清理只操作上表中的固定类别，不接受任意路径参数。

## 开发

```bash
node --check index.js
node --check client.js
npm test
```

`npm test` 覆盖平台路径解析（Linux / macOS / Windows 的模拟环境）和 Host 路由的安全行为，不依赖额外 npm 包。

插件由 Host 部分（`index.js`，提供 `/api/storage-cleaner/scan` 与 `/api/storage-cleaner/clear` 路由）和 Client 部分（`client.js`，通过 `__ModuleLoader__` 注册设置页）组成。

安装与卸载见 [INSTALL.zh-CN.md](./INSTALL.zh-CN.md)。
